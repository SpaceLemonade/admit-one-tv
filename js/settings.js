/* Settings: what this TV remembers (localStorage, per device) and the Settings screen (the gear in the
 * top bar). Every choice applies at once. Look and wording follow the Roku channel's settings panel:
 * a 720 px panel on the right over the dimmed page, rows with a title and a muted second line.
 *   Settings.get / set       the stored choices
 *   Settings.hideWatched()   home rows leave watched titles out (js/home.js)
 *   Settings.bumper()        a short clip before a film from the start (js/player.js)
 *   Settings.preroll()       seconds to back up when resuming (js/player.js)
 *   Settings.styleSubs(el)   subtitle size and box, called by js/player.js on its subtitle layer
 * The Theme choice is the one thing written to the server: the shared DisplayPreferences "admitone"
 * record, the same keys the other Admit One apps use, and only when the person picks a theme here. */
var Settings = (function () {
  var KEY = 'admitone.settings';
  var DEFAULTS = { background: 'plain', hideWatched: false, bumper: true, subSize: 'medium', subBox: true, preroll: 0 };
  var BACKGROUNDS = [
    { id: 'plain', name: 'Plain' }, { id: 'midnight', name: 'Midnight' }, { id: 'ember', name: 'Ember' },
    { id: 'forest', name: 'Forest' }, { id: 'plum', name: 'Plum' }, { id: 'spotlight', name: 'Spotlight' }
  ];
  var SUB_SIZES = [{ id: 'small', name: 'Small' }, { id: 'medium', name: 'Medium' }, { id: 'large', name: 'Large' }];
  var PREROLLS = [{ id: 0, name: 'Off' }, { id: 5, name: '5 seconds' }, { id: 10, name: '10 seconds' }];
  var THEME_NAMES = [
    ['ember', 'Ember'], ['velvet', 'Velvet'], ['drive-in', 'Drive-In'], ['matinee', 'Matinee'],
    ['noir', 'Noir'], ['arcade', 'Arcade'], ['forest', 'Forest'], ['rental-night', 'Rental Night'],
    ['cyberpunk', 'Cyberpunk'], ['midnight-gold', 'Midnight Gold'], ['vhs-sunset', 'VHS Sunset'],
    ['scifi-ice', 'Sci-Fi Ice'], ['crimson-cinema', 'Crimson Cinema'], ['emerald-lounge', 'Emerald Lounge']
  ];
  var data = {};
  var k;
  for (k in DEFAULTS) data[k] = DEFAULTS[k];
  try {
    var saved = JSON.parse(Api.lsGet(KEY));
    if (saved) for (k in DEFAULTS) if (saved.hasOwnProperty(k) && typeof saved[k] === typeof DEFAULTS[k]) data[k] = saved[k];
  } catch (e) { /* nothing saved: the defaults */ }

  function get(name) { return data[name]; }
  function set(name, value) { data[name] = value; Api.lsSet(KEY, JSON.stringify(data)); }

  function nameOf(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return list[0].name;
  }

  /* ---- the background: one layer under every screen ---- */
  var bgEl = null, bgStyle = null;
  function applyBackground() {
    var id = data.background;
    var on = BACKGROUNDS.some(function (b) { return b.id === id && id !== 'plain'; });
    if (!bgEl) {
      bgEl = el('div');
      bgEl.id = 'bg';
      var app = document.getElementById('app');
      if (!app) return;
      app.insertBefore(bgEl, app.firstChild);
      bgStyle = el('style');
      document.head.appendChild(bgStyle);
    }
    if (on) {
      var u = 'url(images/' + id + '.png)';
      // the picture is named here, relative to the page; the layout lives in css/app.css
      bgStyle.textContent = 'body.bg-on #bg, body.bg-on .bar::before, body.bg-on .d-dim { background-image: ' + u + '; }';
    } else {
      bgStyle.textContent = '';
    }
    document.body.classList.toggle('bg-on', on);
  }

  /* ---- subtitles ---- */
  function styleSubs(node) {
    node.classList.remove('sz-small', 'sz-medium', 'sz-large', 'nobox');
    node.classList.add('sz-' + data.subSize);
    if (!data.subBox) node.classList.add('nobox');
  }

  /* ---- theme persistence via Jellyfin DisplayPreferences ---- */
  var THEME_CLIENT = 'admitone';   // shared DisplayPreferences record synced across Admit One apps
  function saveTheme(id) {
    var main = Theme.presets()[id][0], accent = Theme.presets()[id][1];
    var path = '/DisplayPreferences/admitone';
    return Api.get(path, { query: { client: THEME_CLIENT }, noRedirect: true }).catch(function () { return null; }).then(function (record) {
      if (!record || typeof record !== 'object') record = { Id: 'admitone', Client: THEME_CLIENT, SortBy: 'SortName', SortOrder: 'Ascending' };
      var prefs = record.CustomPrefs;
      if (!prefs || typeof prefs !== 'object') { prefs = {}; record.CustomPrefs = prefs; }
      var values = { theme: id, themeMain: main.toUpperCase(), themeAccent: accent.toUpperCase() };
      Object.keys(values).forEach(function (key) {
        // any other spelling of the key goes, so the record holds one of each
        Object.keys(prefs).forEach(function (existing) { if (existing.toLowerCase() === key.toLowerCase() && existing !== key) delete prefs[existing]; });
        prefs[key] = values[key];
      });
      return Api.post(path, { query: { client: THEME_CLIENT }, body: record });
    });
  }

  return {
    get: get,
    set: set,
    hideWatched: function () { return data.hideWatched === true; },
    bumper: function () { return data.bumper === true; },
    preroll: function () { return data.preroll | 0; },
    styleSubs: styleSubs,
    applyBackground: applyBackground,
    saveTheme: saveTheme,
    lists: { backgrounds: BACKGROUNDS, subSizes: SUB_SIZES, prerolls: PREROLLS, themes: THEME_NAMES },
    nameOf: nameOf
  };
})();

App.screens.settings = function () {
  var ROW = 127, ROW_BOOL = 160, ROW_OPTION = 95, ROW_ABOUT = 90;
  var VIEW_H = 850;
  var L = Settings.lists;

  var screen = el('div', 'screen settings');
  var me = { el: screen };
  screen.appendChild(el('div', 'se-dim'));
  var panel = el('div', 'se-panel');
  panel.appendChild(el('div', 'se-head'));
  var heading = el('div', 'se-title');
  panel.appendChild(heading);
  var clip = el('div', 'se-clip');
  var list = el('div', 'se-list');
  clip.appendChild(list);
  panel.appendChild(clip);
  screen.appendChild(panel);
  var sample = el('div', 'subs');
  sample.appendChild(el('span', '', 'A sample line of subtitles'));
  sample.style.display = 'none';
  screen.appendChild(sample);
  var themeView = el('div', 'se-theme');
  themeView.style.display = 'none';
  screen.appendChild(themeView);

  var levels = [{ id: 'top', title: 'Settings', focus: 0 }];
  var rows = [];          // [{ node, top, h, act }]
  var index = 0, scrollY = 0;
  var startHide = Settings.hideWatched();
  var startShowExplore = (typeof Seerr !== 'undefined' && Seerr.showExplore) ? Seerr.showExplore() : true;
  var dead = false;
  var theme = { index: 0, tiles: [], msg: null, busy: false, ring: null, grid: null, scrollY: 0 };

  /* ---- what each level lists ---- */
  function subSummary() {
    return Settings.nameOf(L.subSizes, Settings.get('subSize')) + (Settings.get('subBox') ? ' · with a box' : ' · no box');
  }

  function integrationsSummary() {
    if (typeof Seerr !== 'undefined' && Seerr.isConfigured && Seerr.isConfigured()) return 'Seerr · Connected';
    return 'Seerr · Not connected';
  }

  function openSeerrSetup() {
    var connected = typeof Seerr !== 'undefined' && Seerr.isConfigured && Seerr.isConfigured();
    while (App.top() && App.top().name !== 'home') App.pop();
    App.push('explore', { setup: connected });
  }

  function confirmDisconnectSeerr() {
    UserMenu.confirm(
      'Disconnect Seerr?',
      'This removes your saved Seerr API key and custom URL from your Jellyfin profile.',
      ['Cancel', 'Disconnect'],
      function (i) {
        if (i !== 1 || typeof Seerr === 'undefined' || !Seerr.disconnect) return;
        App.busy(true);
        Seerr.disconnect(function (err) {
          App.busy(false);
          if (dead) return;
          if (err) {
            App.toast("Couldn't disconnect Seerr right now.", 3000);
            return;
          }
          App.toast('Disconnected from Seerr.', 2600);
          redraw();
        });
      }
    );
  }

  function rowsFor(level) {
    var out = [];
    if (level.id === 'top') {
      out.push({ kind: 'menu', title: 'Theme', sub: themeName(Theme.currentId()), act: function () { openTheme(); } });
      out.push({ kind: 'menu', title: 'Background', sub: Settings.nameOf(L.backgrounds, Settings.get('background')), act: function () { push('background'); } });
      out.push({ kind: 'bool', title: 'Hide watched', sub: 'Leave watched films and shows out of My List and the genre rows.', checked: Settings.hideWatched(),
        act: function () { Settings.set('hideWatched', !Settings.hideWatched()); redraw(); } });
      out.push({ kind: 'bool', title: 'Bumper', sub: 'A short theatre clip before a film that starts from the beginning.', checked: Settings.bumper(),
        act: function () { Settings.set('bumper', !Settings.bumper()); redraw(); } });
      out.push({ kind: 'menu', title: 'Subtitles', sub: subSummary(), act: function () { push('subtitles'); } });
      out.push({ kind: 'menu', title: 'Resume pre-roll', sub: Settings.nameOf(L.prerolls, Settings.preroll()), act: function () { push('preroll'); } });
      out.push({ kind: 'menu', title: 'Integrations', sub: integrationsSummary(), act: function () { push('integrations'); } });
      out.push({ kind: 'about', title: 'About', act: showAbout });
    } else if (level.id === 'integrations') {
      var connected = typeof Seerr !== 'undefined' && Seerr.isConfigured && Seerr.isConfigured();
      var showExp = typeof Seerr !== 'undefined' && Seerr.showExplore ? Seerr.showExplore() : true;
      out.push({
        kind: 'menu',
        title: 'Seerr / Jellyseerr',
        sub: connected ? ('Connected · ' + Seerr.deriveUrl()) : 'Not connected',
        act: openSeerrSetup
      });
      out.push({
        kind: 'bool',
        title: 'Show Explore tab',
        sub: showExp ? 'On · Shown in the top bar for Seerr discovery.' : 'Off · Hidden from the top bar.',
        checked: showExp,
        act: function () {
          if (typeof Seerr === 'undefined' || !Seerr.setShowExplore) return;
          Seerr.setShowExplore(!Seerr.showExplore(), function (err) {
            if (err) App.toast("Couldn't save Explore setting to Jellyfin.", 2800);
          });
          redraw();
        }
      });
      if (connected) {
        out.push({
          kind: 'action',
          title: 'Disconnect Seerr',
          sub: 'Remove saved Seerr key and custom URL from your profile.',
          act: confirmDisconnectSeerr
        });
      }
    } else if (level.id === 'subtitles') {
      out.push({ kind: 'menu', title: 'Size', sub: Settings.nameOf(L.subSizes, Settings.get('subSize')), act: function () { push('subsize'); } });
      out.push({ kind: 'bool', title: 'Background box', sub: 'A dark box behind the words.', checked: Settings.get('subBox'),
        act: function () { Settings.set('subBox', !Settings.get('subBox')); Settings.styleSubs(sample); redraw(); } });
    } else {
      var spec = { background: [L.backgrounds, 'background'], subsize: [L.subSizes, 'subSize'], preroll: [L.prerolls, 'preroll'] }[level.id];
      spec[0].forEach(function (o) {
        out.push({ kind: 'option', title: o.name, checked: Settings.get(spec[1]) === o.id, act: function () {
          Settings.set(spec[1], o.id);
          if (level.id === 'background') Settings.applyBackground();
          if (level.id === 'subsize') Settings.styleSubs(sample);
          pop();
        } });
      });
    }
    return out;
  }

  function themeName(id) {
    for (var i = 0; i < L.themes.length; i++) if (L.themes[i][0] === id) return L.themes[i][1];
    return id === 'custom' ? 'Custom' : 'Ember';
  }

  var TITLES = { top: 'Settings', subtitles: 'Subtitles', background: 'Background', subsize: 'Size', preroll: 'Resume pre-roll', integrations: 'Integrations' };

  /* ---- drawing a level ---- */
  function draw() {
    var level = levels[levels.length - 1];
    heading.textContent = TITLES[level.id];
    list.innerHTML = '';
    rows = [];
    var y = 0;
    rowsFor(level).forEach(function (r) {
      var h = r.kind === 'option' ? ROW_OPTION : (r.kind === 'about' ? ROW_ABOUT : (r.kind === 'bool' ? ROW_BOOL : ROW));
      var node = el('div', 'se-row k-' + r.kind);
      node.style.height = h + 'px';
      node.style.transform = 'translate3d(0,' + y + 'px,0)';
      var t = el('div', 'se-t', r.title);
      node.appendChild(t);
      if (r.sub) node.appendChild(el('div', 'se-s', r.sub));
      if (r.kind === 'bool') { node.appendChild(el('i', 'se-box' + (r.checked ? ' on' : ''))); }
      if (r.kind === 'option') node.appendChild(el('i', 'se-radio' + (r.checked ? ' on' : '')));
      if (r.kind === 'menu') node.appendChild(el('i', 'se-chev'));
      if (!r.sub && r.kind !== 'about') node.classList.add('one');
      if (r.kind === 'option' && r.checked && level.focus === 0 && !level.set) { level.focus = rows.length; }
      list.appendChild(node);
      rows.push({ node: node, top: y, h: h, act: r.act });
      y += h;
    });
    level.set = true;
    if (level.focus > rows.length - 1) level.focus = 0;
    index = level.focus;
    scrollY = 0;
    sample.style.display = (level.id === 'subtitles' || level.id === 'subsize') ? '' : 'none';
    if (level.id === 'subtitles' || level.id === 'subsize') Settings.styleSubs(sample);
    focusRow(index);
  }

  function redraw() { levels[levels.length - 1].focus = index; draw(); }

  function focusRow(i) {
    rows[index].node.classList.remove('f');
    index = i;
    rows[i].node.classList.add('f');
    var r = rows[i];
    if (r.top < scrollY) scrollY = r.top;
    else if (r.top + r.h > scrollY + VIEW_H) scrollY = r.top + r.h - VIEW_H;
    list.style.transform = 'translate3d(0,' + (-scrollY) + 'px,0)';
  }

  function push(id) {
    levels[levels.length - 1].focus = index;
    levels.push({ id: id, focus: 0 });
    draw();
  }
  function pop() { levels.pop(); draw(); }

  function showAbout() {
    var server = (Api.state.server || '').replace(/^https?:\/\//, '');
    UserMenu.confirm('Admit One', 'Admit One for Samsung TV ' + Api.version() + '\nServer: ' + server + '\nUser: ' + (Api.state.userName || ''), ['OK'], function () {});
  }

  /* ---- the theme picker: tiles, five to a row ---- */
  var TH_COLS = 5, TH_STEP_X = 332, TH_STEP_Y = 224, TH_TILE_H = 190, TH_PAD_Y = 16, TH_VIEW_H = 690;

  function buildTheme() {
    themeView.innerHTML = '';
    theme.tiles = [];
    theme.index = 0;
    theme.scrollY = 0;
    themeView.appendChild(el('div', 'th-h', 'Theme'));
    themeView.appendChild(el('div', 'th-note', 'The colours of every page. Applies on every device signed in to this account.'));
    var clip = el('div', 'th-clip');
    var grid = el('div', 'th-grid');
    clip.appendChild(grid);
    themeView.appendChild(clip);
    theme.grid = grid;
    var current = Theme.currentId();
    L.themes.forEach(function (t, i) {
      var pal = Theme.paletteFor(Theme.presets()[t[0]][0], Theme.presets()[t[0]][1]);
      var tile = el('div', 'th-tile');
      var top = TH_PAD_Y + Math.floor(i / TH_COLS) * TH_STEP_Y;
      tile.style.left = (96 + (i % TH_COLS) * TH_STEP_X) + 'px';
      tile.style.top = top + 'px';
      tile.style.background = pal.ground;
      tile.style.borderColor = pal.line;
      for (var k = 0; k < 3; k++) {
        var sq = el('i', 'sq');
        sq.style.left = (20 + k * 52) + 'px';
        sq.style.background = pal.raised;
        tile.appendChild(sq);
      }
      var name = el('b', '', t[1]);
      name.style.color = pal.text;
      tile.appendChild(name);
      var pill = el('i', 'pill');
      pill.style.background = pal.accent;
      tile.appendChild(pill);
      var tick = el('i', 'tick');
      tick.style.background = pal.accent;
      tick.style.display = t[0] === current ? 'block' : 'none';
      tick.style.color = pal.onAccent;
      tile.appendChild(tick);
      tile.appendChild(el('div', 'ring'));
      grid.appendChild(tile);
      theme.tiles.push({ el: tile, id: t[0], tick: tick, top: top });
      if (t[0] === current) theme.index = i;
    });
    theme.msg = el('div', 'th-msg');
    themeView.appendChild(theme.msg);
    paintTheme();
  }

  function paintTheme() {
    theme.tiles.forEach(function (t, i) { t.el.classList.toggle('f', i === theme.index); });
    if (!theme.grid || !theme.tiles.length) return;
    var top = theme.tiles[theme.index].top;
    if (top - TH_PAD_Y < theme.scrollY) theme.scrollY = top - TH_PAD_Y;
    else if (top + TH_TILE_H + TH_PAD_Y > theme.scrollY + TH_VIEW_H) theme.scrollY = top + TH_TILE_H + TH_PAD_Y - TH_VIEW_H;
    var tr = 'translate3d(0,' + (-theme.scrollY) + 'px,0)';
    theme.grid.style.webkitTransform = tr;
    theme.grid.style.transform = tr;
  }

  function openTheme() {
    buildTheme();
    themeView.style.display = '';
    levels.push({ id: 'theme', focus: 0 });
  }

  function closeTheme() {
    themeView.style.display = 'none';
    levels.pop();
    draw();
  }

  function chooseTheme() {
    var t = theme.tiles[theme.index];
    if (theme.busy || t.id === Theme.currentId()) return;
    theme.busy = true;
    theme.msg.textContent = 'Saving…';
    Settings.saveTheme(t.id).then(function () {
      theme.busy = false;
      Theme.use(t.id);
      theme.tiles.forEach(function (x) { x.tick.style.display = x.id === t.id ? 'block' : 'none'; });
      theme.msg.textContent = '';
    }, function () {
      theme.busy = false;
      theme.msg.textContent = "Couldn't save the theme on the server.";
    });
  }

  /* ---- keys ---- */
  me.onKey = function (code) {
    var level = levels[levels.length - 1];
    if (level.id === 'theme') {
      var n = theme.tiles.length;
      if (code === Keys.LEFT && theme.index % TH_COLS > 0) theme.index--;
      else if (code === Keys.RIGHT && theme.index % TH_COLS < TH_COLS - 1 && theme.index < n - 1) theme.index++;
      else if (code === Keys.DOWN) {
        if (theme.index + TH_COLS < n) theme.index += TH_COLS;
        else if (Math.floor(theme.index / TH_COLS) < Math.floor((n - 1) / TH_COLS)) theme.index = n - 1;
      } else if (code === Keys.UP && theme.index >= TH_COLS) theme.index -= TH_COLS;
      else if (code === Keys.ENTER) chooseTheme();
      else if (code === Keys.BACK) { if (!theme.busy) closeTheme(); return true; }
      paintTheme();
      return true;
    }
    if (code === Keys.UP) { if (index > 0) focusRow(index - 1); }
    else if (code === Keys.DOWN) { if (index < rows.length - 1) focusRow(index + 1); }
    else if (code === Keys.ENTER) rows[index].act();
    else if (code === Keys.BACK) {
      if (levels.length > 1) { pop(); return true; }
      // "Hide watched" changed: the home rows start again with the new filter
      if (Settings.hideWatched() !== startHide) { App.reset('home'); return true; }
      var curShow = (typeof Seerr !== 'undefined' && Seerr.showExplore) ? Seerr.showExplore() : true;
      if (curShow !== startShowExplore) {
        App.pop();
        if (App.top() && App.top().name !== 'home') App.reset('home');
        return true;
      }
      return false;
    }
    return true;
  };

  me.onShow = function () {
    draw();
    if (typeof Seerr !== 'undefined' && Seerr.init) {
      var prevConn = Seerr.isConfigured ? Seerr.isConfigured() : false;
      var prevShow = Seerr.showExplore ? Seerr.showExplore() : true;
      Seerr.init().then(function () {
        if (dead) return;
        var nextConn = Seerr.isConfigured ? Seerr.isConfigured() : false;
        var nextShow = Seerr.showExplore ? Seerr.showExplore() : true;
        if ((nextConn !== prevConn || nextShow !== prevShow) && levels[levels.length - 1].id !== 'theme') {
          redraw();
        }
      });
    }
  };

  me.destroy = function () { dead = true; };

  return me;
};

Settings.applyBackground();
