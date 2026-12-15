/* ARCHITECTURE
 * Admit One TV (Samsung Tizen 4+, LG webOS, browser — strict ES5 for Chromium 56): plain scripts,
 * no build step, loaded in this order by index.html:
 *   js/api.js           Jellyfin XHR client, auth headers, image/stream URLs, localStorage session
 *   js/theme.js         14-theme palette generator (CSS custom properties) & DisplayPreferences sync
 *   js/ui.js            key codes, formatters (runtime, clock, stream quality), buttons, fields, Row
 *   js/platform.js      platform detection and safe wrappers for Tizen, webOS, and browser
 *   js/app.js           screen stack, single global keydown router, spinner, toast, menus, exit
 *   js/signin.js        server address, Quick Connect, public user list, and password sign-in
 *   js/topbar.js        shared top bar (marquee, section pills, user/settings buttons, clock) & routes
 *   js/seerr.js         Seerr / Radarr API client, media drive storage gauge, shared request modal
 *   js/explore.js       Seerr discovery shelves, TMDB search, SeerrRow, and post-watch screen
 *   js/home.js          hero spotlight carousel, cinema hub strip, and lazy-loaded home rows
 *   js/detail.js        film and series detail pages (quality chip, cast, seasons, 4K upgrade)
 *   js/player.js        AVPlay + HTML5 <video> engines, WebVTT/SRT subtitles, OSD, progress reporting
 *   js/library.js       PosterGrid and Movies/Shows library browser with sort/filter/letter jump
 *   js/collections.js   TMDB film series grouping, remote BoxSet name lookup, and local cache
 *   js/search.js        debounced Jellyfin search across films, shows, episodes, and people
 *   js/stubs.js         Collector's Ticket Stubs wall (6 paper stocks, stats badges) and UserMenu
 *   js/settings.js      device settings panel, background artwork layer, and server theme picker
 *   js/player-extras.js intro/recap/credits skip pill, next-episode card, chapters/episodes strips
 *   js/evening.js       Double Feature pairing logic and resumable evening state in localStorage
 *   js/channels.js      24/7 deterministic live genre channels (LiveGuide, ChannelSession, view)
 *   js/roulette.js      Spin Roulette reel, mood filters, Double Feature reel, and mode switching
 *   js/remote.js        persistent Jellyfin WebSocket remote-control receiver ("Play on...")
 *   css/app.css         all styling for the 1920x1080 canvas; colours via CSS custom properties
 *
 * A screen is registered as App.screens.<name> = function (params) { return screenObject }.
 * The object has an `el`, and may have onShow(), onKey(code, event) (return true when handled),
 * onResume() (it is on top again), onInputDone(input, cancelled) (TV keyboard closed), and destroy().
 * Each screen owns its focus state and renders its own focus look; screens stay alive underneath
 * while another is pushed, so Back returns to the exact card.
 */
var App = (function () {
  var screens = {};
  var stack = [];       // [{ name, screen }]
  var overlay = null;   // an open menu, takes keys before any screen
  var busyCount = 0, busyTimer = null;
  var toastTimer = null;
  var exitAt = 0;
  var root, screensEl, overlaysEl, spinnerEl, toastEl;

  function exitApp() {
    if (typeof Platform !== 'undefined' && Platform.exit) { Platform.exit(); return; }
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { try { window.close(); } catch (e2) { /* desktop */ } }
  }

  function top() { return stack.length ? stack[stack.length - 1] : null; }

  function show(entry) {
    entry.screen.el.classList.remove('hid');
  }

  function push(name, params) {
    var prev = top();
    if (prev) prev.screen.el.classList.add('hid');
    var screen = screens[name](params || {});
    var entry = { name: name, screen: screen };
    stack.push(entry);
    screensEl.appendChild(screen.el);
    if (screen.onShow) screen.onShow();
    return screen;
  }

  function pop() {
    if (stack.length < 2) return;
    var gone = stack.pop();
    if (gone.screen.destroy) gone.screen.destroy();
    if (gone.screen.el.parentNode) gone.screen.el.parentNode.removeChild(gone.screen.el);
    var now = top();
    show(now);
    document.body.classList.remove('playing');
    if (now.screen.onResume) now.screen.onResume();
  }

  /* drop every screen and start a fresh one (sign in, sign out) */
  function reset(name, params) {
    closeMenu();
    while (stack.length) {
      var g = stack.pop();
      if (g.screen.destroy) g.screen.destroy();
      if (g.screen.el.parentNode) g.screen.el.parentNode.removeChild(g.screen.el);
    }
    document.body.classList.remove('playing');
    push(name, params);
  }

  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, ms || 2600);
  }

  /* a spinner that only appears if the wait lasts more than a moment */
  function busy(on) {
    if (on) {
      busyCount++;
      if (busyCount === 1) busyTimer = setTimeout(function () { spinnerEl.classList.add('on'); }, 250);
    } else {
      busyCount = Math.max(0, busyCount - 1);
      if (busyCount === 0) { clearTimeout(busyTimer); spinnerEl.classList.remove('on'); }
    }
  }

  /* run a promise behind the spinner */
  function wait(promise) {
    busy(true);
    var done = function () { busy(false); };
    promise.then(done, done);
    return promise;
  }

  function exitHint() {
    var now = Date.now();
    if (now - exitAt < 2000) { exitApp(); return; }
    exitAt = now;
    toast('Press Back again to exit', 2000);
  }

  /* ---- menus: a small list that takes the keys until it closes ----
   * opts: title, items [{ label, hint, on, run }], index */
  function menu(opts) {
    closeMenu();
    var scrim = el('div', 'scrim');
    var panel = el('div', 'menu');
    panel.appendChild(el('div', 'menu-title', opts.title || ''));
    var rows = [];
    var index = opts.index || 0;
    var radios = opts.items.some(function (it) { return it.on !== undefined; });
    opts.items.forEach(function (it) {
      var r = el('div', 'menu-item' + (radios ? '' : ' plain'));
      if (radios) r.appendChild(el('i', 'dot' + (it.on ? ' on' : '')));
      r.appendChild(el('span', '', it.label));
      if (it.hint) r.appendChild(el('em', '', it.hint));
      panel.appendChild(r);
      rows.push(r);
    });
    scrim.appendChild(panel);
    overlaysEl.appendChild(scrim);
    function paint() { rows.forEach(function (r, i) { r.classList.toggle('f', i === index); }); }
    paint();
    overlay = {
      el: scrim,
      onKey: function (code) {
        if (code === Keys.UP) { index = Math.max(0, index - 1); paint(); }
        else if (code === Keys.DOWN) { index = Math.min(rows.length - 1, index + 1); paint(); }
        else if (code === Keys.ENTER) {
          var it = opts.items[index];
          closeMenu();
          if (it.run) it.run();
        } else if (code === Keys.BACK) { closeMenu(); if (opts.onClose) opts.onClose(); }
        return true;
      }
    };
  }

  function closeMenu() {
    if (!overlay) return;
    if (overlay.el.parentNode) overlay.el.parentNode.removeChild(overlay.el);
    overlay = null;
  }

  /* ---- the keyboard: one listener for the whole app ---- */

  function normalise(code) {
    if (code === 8 || code === 27 || code === 461) return Keys.BACK;   // desktop browser & LG webOS Back
    if (code === 32) return Keys.PLAYPAUSE;
    return code;
  }

  function onKeyDown(e) {
    var code = e.keyCode;
    var active = document.activeElement;
    if (active && active.tagName === 'INPUT') {
      // the TV keyboard is open: let it work, and take the focus back when it closes
      if (code === Keys.IME_DONE || code === Keys.IME_CANCEL || code === Keys.ENTER || code === Keys.BACK || code === 27 || code === 461) {
        e.preventDefault();
        active.blur();
        var t = top();
        if (t && t.screen.onInputDone) t.screen.onInputDone(active, code === Keys.IME_CANCEL || code === Keys.BACK || code === 27 || code === 461);
      }
      return;
    }
    if (code === Keys.EXIT) { exitApp(); return; }
    code = normalise(code);
    if (code >= 37 && code <= 40 || code === Keys.ENTER || code === Keys.BACK || code === Keys.PLAYPAUSE) e.preventDefault();
    if (overlay) { overlay.onKey(code, e); return; }
    var entry = top();
    if (!entry) return;
    var handled = entry.screen.onKey ? entry.screen.onKey(code, e) : false;
    if (!handled && code === Keys.BACK) {
      if (stack.length > 1) pop(); else exitHint();
    }
  }

  /* Enter on a text field: give it the real focus, which opens the TV keyboard */
  function focusInput(input) {
    input.focus();
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not supported for this input */ }
  }

  function registerKeys() {
    if (typeof Platform !== 'undefined' && Platform.registerKeys) { Platform.registerKeys(); return; }
    if (typeof tizen === 'undefined' || !tizen.tvinputdevice) return;
    ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind'].forEach(function (k) {
      try { tizen.tvinputdevice.registerKey(k); } catch (e) { /* this key is not on the remote */ }
    });
  }

  function signOut() {
    var token = Api.state.token;
    if (token) Api.post('/Sessions/Logout', { noRedirect: true }).catch(function () { /* the token is dropped here anyway */ });
    Api.clearUser();
    reset('signin', { mode: 'user' });
  }

  function start() {
    root = document.getElementById('app');
    screensEl = document.getElementById('screens');
    overlaysEl = document.getElementById('overlays');
    spinnerEl = document.getElementById('spinner');
    toastEl = document.getElementById('toast');
    // a desktop browser window of another size: scale the 1920 x 1080 canvas to fit (never on the TV)
    if (window.innerWidth && window.innerWidth !== 1920) {
      root.style.transform = 'scale(' + (window.innerWidth / 1920) + ')';
    }
    registerKeys();
    document.addEventListener('keydown', onKeyDown);
    Theme.loadSaved();
    Api.onUnauthorized = function () {
      if (!Api.signedIn()) return;
      Api.clearUser();
      toast('Your sign-in ended. Please sign in again.', 4000);
      reset('signin', { mode: 'user' });
    };
    if (Api.load() && Api.signedIn()) {
      reset('home');
      Theme.loadFromServer();
    } else {
      reset('signin', { mode: Api.state.server ? 'user' : 'server' });
    }
  }

  return {
    screens: screens,
    platform: typeof Platform !== 'undefined' ? Platform : null,
    start: start,
    push: push,
    pop: pop,
    reset: reset,
    top: top,
    toast: toast,
    busy: busy,
    wait: wait,
    menu: menu,
    closeMenu: closeMenu,
    exitHint: exitHint,
    exit: exitApp,
    normaliseKey: normalise,
    focusInput: focusInput,
    signOut: signOut,
    formatQuality: Fmt.quality,
    hasOverlay: function () { return !!overlay; }
  };
})();
