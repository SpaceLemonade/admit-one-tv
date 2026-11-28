/* Remote control: lets the owner's other apps ("Play on...") send a film or episode to this TV.
 * The app tells Jellyfin what it can do (capabilities), keeps the server's live WebSocket open, and
 * acts on the commands that arrive: Play (PlayNow), Playstate (pause, resume, seek, stop, next and
 * previous), and the general commands DisplayMessage (a toast) and DisplayContent (open a title page).
 *
 * The socket carries the token in its address (a browser can't set headers on a WebSocket), so the
 * address is never logged. Jellyfin 12 wants it as `ApiKey=`.
 * Wiring: loaded last, started by index.html after App.start(); it wraps Api.setUser / Api.clearUser
 * (as evening.js does) to start on sign-in and stop on sign-out or a 401. */
var Remote = (function () {
  var BACKOFF = [2000, 5000, 15000, 30000];
  var sock = null, running = false, tries = 0;
  var retryTimer = null, keepTimer = null;
  var gen = 0;   // bumped on every stop / new socket, so a late event from an old one is ignored

  function log(msg) { try { console.log('[remote] ' + msg); } catch (e) { /* no console */ } }

  function socketUrl() {
    var base = Api.state.server.replace(/\/+$/, '');
    var u = base.replace(/^http/i, 'ws');   // http -> ws, https -> wss
    return u + '/socket?ApiKey=' + encodeURIComponent(Api.state.token) + '&deviceId=' + encodeURIComponent(Api.deviceId());
  }

  function reportCapabilities() {
    return Api.post('/Sessions/Capabilities/Full', {
      noRedirect: true,
      body: {
        PlayableMediaTypes: ['Video'],
        SupportedCommands: ['Play', 'PlayState', 'DisplayContent', 'DisplayMessage'],
        SupportsMediaControl: true
      }
    }).catch(function () { /* the next connection tries again */ });
  }

  function clearTimers() {
    clearTimeout(retryTimer); retryTimer = null;
    clearInterval(keepTimer); keepTimer = null;
  }

  function closeSocket() {
    var s = sock;
    sock = null;
    gen++;
    if (s) {
      s.onopen = s.onmessage = s.onerror = s.onclose = null;
      try { s.close(); } catch (e) { /* already closed */ }
    }
  }

  function again() {
    if (!running || retryTimer) return;
    var wait = BACKOFF[Math.min(tries, BACKOFF.length - 1)];
    tries++;
    retryTimer = setTimeout(function () { retryTimer = null; connect(); }, wait);
  }

  function connect() {
    if (!running || !Api.signedIn()) return;
    clearTimeout(retryTimer); retryTimer = null;
    closeSocket();
    clearInterval(keepTimer); keepTimer = null;
    var my = gen;
    var s;
    try { s = new WebSocket(socketUrl()); } catch (e) { log('could not open the connection'); again(); return; }
    sock = s;
    s.onopen = function () {
      if (my !== gen) return;
      tries = 0;
      log('connected');
      reportCapabilities();
    };
    s.onmessage = function (e) { if (my === gen) onMessage(e.data); };
    s.onerror = function () { /* onclose follows */ };
    s.onclose = function () {
      if (my !== gen) return;
      log('connection closed');
      sock = null;
      clearInterval(keepTimer); keepTimer = null;
      again();
    };
  }

  function send(obj) {
    if (sock && sock.readyState === 1) { try { sock.send(JSON.stringify(obj)); } catch (e) { /* dropped: onclose handles it */ } }
  }

  function onMessage(raw) {
    var m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    var type = m.MessageType, data = m.Data;
    if (type === 'ForceKeepAlive') {
      // the server drops a silent connection after this many seconds: speak at half of it
      var secs = typeof data === 'number' && data > 0 ? data : 60;
      clearInterval(keepTimer);
      keepTimer = setInterval(function () { send({ MessageType: 'KeepAlive' }); }, Math.max(5, Math.min(60, Math.floor(secs / 2))) * 1000);
      send({ MessageType: 'KeepAlive' });
    } else if (type === 'Play') onPlay(data);
    else if (type === 'Playstate') onPlaystate(data);
    else if (type === 'GeneralCommand') onGeneral(data);
  }

  /* ---- commands ---- */
  function playerOnTop() {
    var t = App.top();
    return t && t.name === 'player' && t.screen.remote ? t.screen : null;
  }

  var ID = /^[0-9a-fA-F-]{8,40}$/;

  function onPlay(d) {
    if (!d || !Api.signedIn()) return;
    var cmd = d.PlayCommand;
    if (cmd !== undefined && cmd !== null && cmd !== 'PlayNow' && cmd !== 0) return;   // queueing isn't offered
    var ids = d.ItemIds;
    if (!Array.isArray(ids) || !ids.length || typeof ids[0] !== 'string' || !ID.test(ids[0])) return;
    var id = ids[0];
    var ticks = Math.max(0, Number(d.StartPositionTicks) || 0);
    Api.get('/Items/' + id, { query: { fields: 'RunTimeTicks' } }).then(function (it) {
      if (!it || !Api.signedIn()) return;
      var title = it.Type === 'Episode' ? (it.SeriesName || it.Name) : it.Name;
      App.toast('Playing ' + title + ' from another device', 4000);
      var p = playerOnTop();
      if (p) p.remote('Stop');          // a title already playing is stopped and reported first
      App.closeMenu();
      App.push('player', { itemId: it.Id, startTicks: ticks, title: title });
    }, function () { /* not something this account can see, or the server is away */ });
  }

  function onPlaystate(d) {
    if (!d || typeof d.Command !== 'string') return;
    var p = playerOnTop();
    if (!p) return;
    p.remote(d.Command, Number(d.SeekPositionTicks) || 0);
  }

  function onGeneral(d) {
    if (!d) return;
    var a = d.Arguments || {};
    if (d.Name === 'DisplayMessage') {
      var text = [a.Header, a.Text].filter(function (x) { return typeof x === 'string' && x; }).join(': ');
      if (text) App.toast(text, Math.max(2500, Math.min(10000, Number(a.TimeoutMs) || 4000)));
    } else if (d.Name === 'DisplayContent') {
      var id = a.ItemId;
      if (typeof id !== 'string' || !ID.test(id) || !Api.signedIn() || playerOnTop()) return;   // never over a film
      Api.get('/Items/' + id).then(function (it) {
        if (!it || playerOnTop()) return;
        App.closeMenu();
        App.push('detail', { id: it.Id, type: it.Type });
      }, function () { /* nothing to show */ });
    }
  }

  /* ---- life cycle ---- */
  function start() {
    if (!Api.signedIn()) return;
    running = true;
    tries = 0;
    connect();
  }

  function stop() {
    running = false;
    clearTimers();
    closeSocket();
  }

  /* back from the background or the network: reconnect now when the socket is gone */
  function wake() {
    if (!running || !Api.signedIn()) return;
    if (!sock || sock.readyState > 1) { tries = 0; connect(); }
    else if (sock.readyState === 1) reportCapabilities();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });
  window.addEventListener('online', wake);

  var setUser = Api.setUser;
  Api.setUser = function () { var r = setUser.apply(Api, arguments); stop(); start(); return r; };
  var clearUser = Api.clearUser;
  Api.clearUser = function () { stop(); return clearUser.apply(Api, arguments); };

  return { start: start, stop: stop };
})();
