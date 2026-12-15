/* Jellyfin API: one small wrapper around XMLHttpRequest (it can be aborted and times out cleanly on
 * the TV's old engine). Every call returns a Promise; failures reject with an ApiError that the screens
 * can show with Api.friendly(err). The session (server, user, token) is kept in localStorage only. */
var Api = (function () {
  var TIMEOUT = 12000;
  var SESSION_KEY = 'admitone.session';
  var DEVICE_KEY = 'admitone.deviceId';
  var VERSION = '0.1.0';
  var state = { server: '', userId: '', userName: '', token: '' };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } }

  // the real version comes from config.xml through Tizen; the constant is the fallback for a desktop browser
  try {
    if (typeof tizen !== 'undefined' && tizen.application) {
      var info = tizen.application.getAppInfo();
      if (info && info.version) VERSION = info.version;
    }
  } catch (e) { /* keep the fallback */ }

  function randomId() {
    var out = '';
    try {
      var a = new Uint8Array(16);
      (window.crypto || window.msCrypto).getRandomValues(a);
      for (var i = 0; i < a.length; i++) out += (a[i] < 16 ? '0' : '') + a[i].toString(16);
    } catch (e) {
      for (var j = 0; j < 32; j++) out += Math.floor(Math.random() * 16).toString(16);
    }
    return out;
  }

  function deviceId() {
    var id = lsGet(DEVICE_KEY);
    if (!id) { id = randomId(); lsSet(DEVICE_KEY, id); }
    return id;
  }

  function ApiError(kind, status, message) {
    this.kind = kind;       // 'network' | 'timeout' | 'auth' | 'http' | 'data'
    this.status = status || 0;
    this.message = message || kind;
  }

  function authHeader(withToken) {
    var h = 'MediaBrowser Client="Admit One", Device="Samsung TV", DeviceId="' + deviceId() +
      '", Version="' + VERSION + '"';
    if (withToken && state.token) h += ', Token="' + state.token + '"';
    return h;
  }

  function qs(query) {
    var parts = [];
    for (var k in query) {
      if (!query.hasOwnProperty(k)) continue;
      var v = query[k];
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) v = v.join(',');
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
    }
    return parts.join('&');
  }

  /* opts: query, body (object -> JSON), auth (default true), server (override), text (return the raw
   * text), noUser (do not add userId), timeout */
  function request(method, path, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var auth = opts.auth !== false;
      var query = {};
      var k;
      if (opts.query) for (k in opts.query) if (opts.query.hasOwnProperty(k)) query[k] = opts.query[k];
      if (auth && state.userId && !opts.noUser && query.userId === undefined) query.userId = state.userId;
      var q = qs(query);
      var url = (opts.server || state.server) + path + (q ? (path.indexOf('?') < 0 ? '?' : '&') + q : '');
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = opts.timeout || TIMEOUT;
      xhr.setRequestHeader('Authorization', authHeader(auth));
      xhr.setRequestHeader('Accept', opts.text ? '*/*' : 'application/json');
      var payload = null;
      if (opts.body !== undefined) {
        xhr.setRequestHeader('Content-Type', 'application/json');
        payload = JSON.stringify(opts.body);
      }
      xhr.onload = function () {
        var s = xhr.status;
        if (s >= 200 && s < 300) {
          if (opts.text) { resolve(xhr.responseText); return; }
          if (!xhr.responseText) { resolve(null); return; }
          try { resolve(JSON.parse(xhr.responseText)); }
          catch (e) { reject(new ApiError('data', s, 'bad answer')); }
        } else if (s === 401 && auth && state.token && !opts.noRedirect) {
          reject(new ApiError('auth', s, 'session ended'));
          if (Api.onUnauthorized) Api.onUnauthorized();
        } else {
          reject(new ApiError(s === 401 ? 'auth' : 'http', s, 'http ' + s));
        }
      };
      xhr.onerror = function () { reject(new ApiError('network', 0, 'network')); };
      xhr.ontimeout = function () { reject(new ApiError('timeout', 0, 'timeout')); };
      xhr.send(payload);
    });
  }

  /* an image URL that asks for the size it will be shown at */
  function imageUrl(id, type, w, h, tag) {
    var u = state.server + '/Items/' + id + '/Images/' + type + '?quality=85';
    if (w) u += '&maxWidth=' + w;
    if (h) u += '&maxHeight=' + h;
    if (tag) u += '&tag=' + encodeURIComponent(tag);
    return u;
  }

  /* The picture for an item, or '' when it has none. want: 'poster' | 'wide' | 'backdrop' | 'person' */
  function img(item, want, w, h) {
    if (!item) return '';
    var tags = item.ImageTags || {};
    var bd = item.BackdropImageTags || [];
    var isEp = item.Type === 'Episode';
    if (want === 'person') {
      return item.PrimaryImageTag ? imageUrl(item.Id, 'Primary', w, h, item.PrimaryImageTag) : '';
    }
    if (want === 'logo') {
      if (tags.Logo) return imageUrl(item.Id, 'Logo', w, h, tags.Logo);
      if (item.ParentLogoItemId && item.ParentLogoImageTag) return imageUrl(item.ParentLogoItemId, 'Logo', w, h, item.ParentLogoImageTag);
      return '';
    }
    if (want === 'poster') {
      if (tags.Primary) return imageUrl(item.Id, 'Primary', w, h, tags.Primary);
      if ((isEp || item.Type === 'Season') && item.SeriesPrimaryImageTag) return imageUrl(item.SeriesId, 'Primary', w, h, item.SeriesPrimaryImageTag);
      return '';
    }
    if (want === 'backdrop') {
      if (bd.length) return imageUrl(item.Id, 'Backdrop', w, h, bd[0]);
      if (item.ParentBackdropItemId && item.ParentBackdropImageTags && item.ParentBackdropImageTags.length) {
        return imageUrl(item.ParentBackdropItemId, 'Backdrop', w, h, item.ParentBackdropImageTags[0]);
      }
      return '';
    }
    // wide (16:9) art
    if (isEp) {
      if (tags.Primary) return imageUrl(item.Id, 'Primary', w, h, tags.Primary);
      if (item.ParentThumbItemId && item.ParentThumbImageTag) return imageUrl(item.ParentThumbItemId, 'Thumb', w, h, item.ParentThumbImageTag);
      return img(item, 'backdrop', w, h);
    }
    if (tags.Thumb) return imageUrl(item.Id, 'Thumb', w, h, tags.Thumb);
    if (bd.length) return imageUrl(item.Id, 'Backdrop', w, h, bd[0]);
    if (tags.Primary) return imageUrl(item.Id, 'Primary', w, h, tags.Primary);
    return '';
  }

  /* a URL that carries the token itself (streams, which a <video> or AVPlay fetch without headers) */
  function streamUrl(path, query) {
    var q = {};
    for (var k in query) if (query.hasOwnProperty(k)) q[k] = query[k];
    q.ApiKey = state.token;
    return state.server + path + '?' + qs(q);
  }

  function friendly(err) {
    if (!err) return 'Something went wrong.';
    switch (err.kind) {
      case 'network': return "Can't reach the server. Check the address and that it is switched on.";
      case 'timeout': return 'The server took too long to answer.';
      case 'auth': return 'Your sign-in ended. Please sign in again.';
      case 'data': return "The server's answer wasn't what was expected.";
      default:
        if (err.status === 404) return "The server doesn't have that.";
        if (err.status >= 500) return 'The server ran into a problem (' + err.status + ').';
        return err.status ? 'The server refused that (' + err.status + ').' : 'Something went wrong.';
    }
  }

  function load() {
    var raw = lsGet(SESSION_KEY);
    if (!raw) return false;
    try {
      var s = JSON.parse(raw);
      state.server = s.server || '';
      state.userId = s.userId || '';
      state.userName = s.userName || '';
      state.token = s.token || '';
    } catch (e) { return false; }
    return !!state.server;
  }

  function save() {
    lsSet(SESSION_KEY, JSON.stringify(state));
  }

  return {
    state: state,
    version: function () { return VERSION; },
    server: function () { return state.server; },
    userName: function () { return state.userName; },
    deviceId: deviceId,
    load: load,
    save: save,
    signedIn: function () { return !!(state.server && state.token && state.userId); },
    setServer: function (url) { state.server = url; save(); },
    setUser: function (auth) {
      state.token = auth.AccessToken;
      state.userId = auth.User.Id;
      state.userName = auth.User.Name;
      save();
    },
    /* sign out: forget the user and the token, keep the server */
    clearUser: function () { state.token = ''; state.userId = ''; state.userName = ''; save(); },
    get: function (path, opts) { return request('GET', path, opts); },
    post: function (path, opts) { return request('POST', path, opts); },
    del: function (path, opts) { return request('DELETE', path, opts); },
    items: function (query, path) { return request('GET', path || '/Items', { query: query }); },
    img: img,
    imageUrl: imageUrl,
    streamUrl: streamUrl,
    friendly: friendly,
    onUnauthorized: null,
    lsGet: lsGet, lsSet: lsSet, lsDel: lsDel
  };
})();
