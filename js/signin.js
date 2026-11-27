/* Sign-in: server address, then Quick Connect (first), or a password for one of the server's public
 * users. Phases: 'server' | 'qc' | 'users' | 'pw'. Each phase builds its own focusable list; Up/Down or
 * Left/Right move along it and Enter acts. Text boxes use the TV's own keyboard (App.focusInput). */
App.screens.signin = function (params) {
  var DEFAULT_SERVER = '';
  var screen = el('div', 'screen signin');
  var panel = el('div', 'panel');
  var stage = el('div', 'stage');
  var big = el('div', 'big');
  big.appendChild(UI.marquee());
  stage.appendChild(big);
  stage.appendChild(el('div', 'ver', 'Admit One for Samsung TV ' + Api.version()));
  var content = el('div', 'content');
  panel.appendChild(content);
  screen.appendChild(panel);
  screen.appendChild(stage);

  var me = { el: screen };
  var phase = '';
  var items = [];        // focusable things: { el, act, field }
  var fi = 0;
  var horizontal = false;
  var serverName = '';
  var qcTimer = null, qcGen = 0;
  var chosenUser = null; // { Id, Name } from the list, or null when typing a name
  var errEl = null, statusEl = null;
  var usersEl = null;
  var hasUsers = false;
  var qcFailed = false;

  function clearTimers() { clearTimeout(qcTimer); qcTimer = null; qcGen++; }

  function setPhase(name, build) {
    phase = name;
    clearTimers();
    content.innerHTML = '';
    items = []; fi = 0; errEl = null; statusEl = null; usersEl = null;
    build();
    paint();
  }

  function add(node, act, parent) {
    (parent || content).appendChild(node);
    items.push({ el: node, act: act });
    return node;
  }

  function label(cls, text, top) {
    var n = el('div', cls, text);
    if (top !== undefined) n.style.top = top + 'px';
    content.appendChild(n);
    return n;
  }

  function paint() {
    for (var i = 0; i < items.length; i++) items[i].el.classList.toggle('f', i === fi);
    if (usersEl) {
      var lift = Math.max(0, (fi - 5)) * 94;
      usersEl.style.transform = 'translate3d(0,' + (-lift) + 'px,0)';
    }
  }

  function setError(msg) { if (errEl) errEl.textContent = msg || ''; }

  function normaliseAddress(raw) {
    var s = (raw || '').replace(/^\s+|\s+$/g, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) {
      var local = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/|$)/.test(s) || /^localhost(:\d+)?(\/|$)/i.test(s) || /^[^\/]+\.local(:\d+)?(\/|$)/i.test(s);
      s = (local ? 'http://' : 'https://') + s;
    }
    return s.replace(/\/+$/, '');
  }

  /* ---- phase: server address ---- */
  function showServer(message) {
    setPhase('server', function () {
      label('h1', 'Your server');
      label('sub', 'Enter the address of your Jellyfin server.');
      var f = UI.field({ value: Api.state.server || DEFAULT_SERVER, placeholder: 'https://my-server.example' });
      f.style.position = 'absolute'; f.style.left = '96px'; f.style.top = '300px';
      add(f, 'address');
      errEl = label('err', message || '', 415);
      var b = UI.button({ text: 'Connect' });
      b.style.position = 'absolute'; b.style.left = '96px'; b.style.top = '480px';
      add(b, 'connect');
    });
  }

  function connect() {
    var url = normaliseAddress(items[0].el.input.value);
    if (!url) { setError('Type the address of your server first.'); return; }
    setError('Checking the address…');
    App.busy(true);
    Api.get('/System/Info/Public', { server: url, auth: false }).then(function (info) {
      App.busy(false);
      if (phase !== 'server') return;
      if (!info || !(info.ServerName || info.Id)) { setError("That doesn't look like a Jellyfin server. Check the address."); return; }
      serverName = info.ServerName || url;
      Api.setServer(url);
      startQuickConnect();
    }, function (err) {
      App.busy(false);
      if (phase !== 'server') return;
      if (err && (err.kind === 'network' || err.kind === 'timeout')) setError(Api.friendly(err));
      else setError("That doesn't look like a Jellyfin server. Check the address.");
    });
  }

  /* ---- phase: Quick Connect ---- */
  function showQuickConnect() {
    setPhase('qc', function () {
      label('h1', 'Please sign in');
      label('sub', 'Connecting to ' + serverName);
      label('step', "1. Open the Jellyfin app, or your server's web page, and sign in", 270);
      label('step', '2. Open the user menu and go to the Quick Connect page', 366);
      label('step', '3. Enter the following code:', 462);
      label('code', '…').id = 'qc-code';
      statusEl = label('status', 'Getting a code…');
      var row = el('div', 'opts');
      content.appendChild(row);
      add(UI.button({ text: 'Sign in with password' }), 'usepw', row);
      add(UI.button({ text: 'Change server' }), 'server', row);
      horizontal = true;
    });
    horizontal = true;
  }

  function startQuickConnect() {
    qcFailed = false;
    showQuickConnect();
    var gen = qcGen;
    var codeEl = screen.querySelector('#qc-code');
    Api.post('/QuickConnect/Initiate', { auth: false }).then(function (r) {
      if (gen !== qcGen) return;
      if (!r || !r.Code || !r.Secret) throw { kind: 'data' };
      codeEl.textContent = r.Code;
      statusEl.textContent = 'Waiting for you to enter the code…';
      poll(r.Secret, gen);
    }).catch(function (err) {
      if (gen !== qcGen) return;
      qcFailed = true;
      if (err && (err.kind === 'network' || err.kind === 'timeout')) {
        statusEl.textContent = Api.friendly(err);
      } else {
        // Quick Connect is switched off on this server: go straight to the password way
        showUsers("Quick Connect isn't switched on for this server.");
      }
    });
  }

  function poll(secret, gen) {
    qcTimer = setTimeout(function () {
      if (gen !== qcGen) return;
      Api.get('/QuickConnect/Connect', { query: { secret: secret }, auth: false }).then(function (r) {
        if (gen !== qcGen) return;
        if (r && r.Authenticated) {
          statusEl.textContent = 'Signing in…';
          return Api.post('/Users/AuthenticateWithQuickConnect', { auth: false, body: { Secret: secret } }).then(function (auth) {
            if (gen !== qcGen) return;
            finish(auth);
          });
        }
        poll(secret, gen);
      }).catch(function (err) {
        if (gen !== qcGen) return;
        if (err && err.status === 404) { startQuickConnect(); return; } // the code ran out: ask for a new one
        statusEl.textContent = Api.friendly(err);
        poll(secret, gen);
      });
    }, 3000);
  }

  /* ---- phase: pick a user ---- */
  function showUsers(message) {
    setPhase('users', function () {
      label('h1', 'Who is signing in?');
      label('sub', message || 'Pick your name, then type your password.');
      usersEl = el('div', 'users');
      content.appendChild(usersEl);
      var wait = el('div', 'status', 'Loading the list of users…');
      wait.style.top = '280px';
      content.appendChild(wait);
      horizontal = false;
      Api.get('/Users/Public', { auth: false }).then(function (list) {
        if (phase !== 'users') return;
        content.removeChild(wait);
        hasUsers = !!(list && list.length);
        items = [];
        (list || []).forEach(function (u) {
          var row = el('div', 'user');
          var av = el('div', 'av', (u.Name || '?').charAt(0).toUpperCase());
          if (u.PrimaryImageTag) {
            var im = el('img');
            im.onerror = function () { av.removeChild(im); };
            im.src = Api.state.server + '/Users/' + u.Id + '/Images/Primary?maxWidth=60&maxHeight=60&quality=85&tag=' + encodeURIComponent(u.PrimaryImageTag);
            av.appendChild(im);
          }
          row.appendChild(av);
          row.appendChild(document.createTextNode(u.Name));
          add(row, { user: u }, usersEl);
        });
        var other = el('div', 'user');
        other.appendChild(el('div', 'av', '+'));
        other.appendChild(document.createTextNode('Someone else'));
        add(other, 'other', usersEl);
        var bottom = el('div', 'opts');
        content.appendChild(bottom);
        if (!qcFailed) add(UI.button({ text: 'Use Quick Connect' }), 'qc', bottom);
        add(UI.button({ text: 'Change server' }), 'server', bottom);
        paint();
      }).catch(function (err) {
        if (phase !== 'users') return;
        content.removeChild(wait);
        showPassword(null, Api.friendly(err));
      });
    });
  }

  /* ---- phase: password ---- */
  function showPassword(user, message) {
    chosenUser = user;
    setPhase('pw', function () {
      label('h1', 'Please sign in');
      label('sub', 'Connecting to ' + serverName);
      var top = 280;
      if (user) {
        var who = label('step', 'Signing in as ' + user.Name, top);
        who.style.color = 'var(--white)';
      } else {
        var u = UI.field({ placeholder: 'Username' });
        u.style.position = 'absolute'; u.style.left = '96px'; u.style.top = top + 'px';
        add(u, 'username');
      }
      var p = UI.field({ password: true, placeholder: 'Password' });
      p.style.position = 'absolute'; p.style.left = '96px'; p.style.top = (user ? 360 : 410) + 'px';
      add(p, 'password');
      errEl = label('err', message || '', user ? 480 : 530);
      var b = UI.button({ text: 'Sign in' });
      b.style.position = 'absolute'; b.style.left = '96px'; b.style.top = (user ? 560 : 620) + 'px';
      add(b, 'signin');
      var back = UI.button({ text: 'Back' });
      back.className += ' line';
      back.style.position = 'absolute'; back.style.left = '96px'; back.style.top = '900px';
      add(back, 'back');
      horizontal = false;
    });
  }

  function submitPassword() {
    var pw = null, name = chosenUser ? chosenUser.Name : '';
    for (var i = 0; i < items.length; i++) {
      if (items[i].act === 'password') pw = items[i].el.input.value;
      if (items[i].act === 'username') name = items[i].el.input.value;
    }
    name = (name || '').replace(/^\s+|\s+$/g, '');
    if (!name) { setError('Type a username.'); return; }
    setError('Signing in…');
    App.busy(true);
    Api.post('/Users/AuthenticateByName', { auth: false, body: { Username: name, Pw: pw || '' } }).then(function (auth) {
      App.busy(false);
      finish(auth);
    }).catch(function (err) {
      App.busy(false);
      if (phase !== 'pw') return;
      if (err && (err.kind === 'auth' || err.status === 401 || err.status === 400)) setError("That name or password didn't work. Try again.");
      else setError(Api.friendly(err));
    });
  }

  function finish(auth) {
    if (!auth || !auth.AccessToken || !auth.User) { setError('The server did not sign you in. Try again.'); return; }
    Api.setUser(auth);
    App.reset('home');
    Theme.loadFromServer();
  }

  /* ---- keys ---- */
  function act(item) {
    var a = item.act;
    if (item.el.input) { App.focusInput(item.el.input); return; }
    if (a === 'connect') connect();
    else if (a === 'usepw') showUsers();
    else if (a === 'server') showServer();
    else if (a === 'qc') startQuickConnect();
    else if (a === 'other') showPassword(null);
    else if (a === 'signin') submitPassword();
    else if (a === 'back') { if (hasUsers) showUsers(); else startQuickConnect(); }
    else if (a && a.user) showPassword(a.user);
  }

  me.onKey = function (code) {
    if (code === Keys.BACK) {
      if (phase === 'pw') { if (hasUsers) showUsers(); else startQuickConnect(); return true; }
      if (phase === 'users') { qcFailed ? showServer() : startQuickConnect(); return true; }
      if (phase === 'qc') { showServer(); return true; }
      return false; // server phase: the app's exit hint
    }
    var prev = horizontal ? Keys.LEFT : Keys.UP, next = horizontal ? Keys.RIGHT : Keys.DOWN;
    if (code === prev && fi > 0) { fi--; paint(); }
    else if (code === next && fi < items.length - 1) { fi++; paint(); }
    else if (code === Keys.ENTER && items[fi]) act(items[fi]);
    return true;
  };

  /* the TV keyboard closed: move on to the next thing to do */
  me.onInputDone = function (input, cancelled) {
    if (cancelled) return;
    if (fi < items.length - 1) { fi++; paint(); }
  };

  me.destroy = function () { clearTimers(); };

  me.onShow = function () {
    if (params.mode === 'user' && Api.state.server) {
      App.busy(true);
      Api.get('/System/Info/Public', { server: Api.state.server, auth: false }).then(function (info) {
        App.busy(false);
        serverName = (info && info.ServerName) || Api.state.server;
        startQuickConnect();
      }).catch(function (err) {
        App.busy(false);
        showServer(Api.friendly(err));
      });
    } else {
      showServer();
    }
  };

  return me;
};
