/* Home: top bar, hero banner, then rows. Focus is one of three zones: the bar, the hero buttons, or a
 * card in a row. The page slides up with one transform so the focused row sits on a fixed line; the
 * hero scrolls away with it and returns when the focus climbs back to the first row. Rows far from
 * the viewport hold no cards (Row.setActive), and genre rows are fetched only when focus gets near. */
App.screens.home = function () {
  var ROW_START = 566;     // top of the first row (the hero fills the space above)
  var ROW_GAP = 40;
  var FIXED_LINE = 210;    // where the focused row's title sits once the page has scrolled
  var AHEAD = 3;           // genre rows are loaded this many rows before focus reaches them
  var PAGE = 20;           // genre rows page in twenty at a time
  var LIST_FIELDS = 'ProductionYear,OfficialRating,RunTimeTicks';
  var IMG = { imageTypeLimit: 1, enableImageTypes: 'Primary,Backdrop,Thumb' };
  var BAR = [
    { label: 'Home', act: 'home' }, { label: 'Collections', act: 'soon' }, { label: 'Movies', act: 'soon' },
    { label: 'Shows', act: 'soon' }, { label: 'Search', act: 'soon' },
    { icon: 'shuffle', act: 'soon', round: true }
  ];

  var screen = el('div', 'screen home');
  var page = el('div', 'page');
  var bar = el('div', 'bar');
  screen.appendChild(page);
  screen.appendChild(bar);
  var me = { el: screen };

  var recs = [];            // one per row: { id, title, kind, row, state, load, pick, volatile, hidden, top }
  var hero = null;          // { item, el parts }
  var focus = { zone: 'row', bar: 0, hero: 0, rec: null };
  var scrollY = 0;
  var clockTimer = null, clockEl = null;
  var pumping = 0, queue = [];
  var dead = false, ready = false;
  var barBtns = [], userBtn = null;

  /* ---- data ---- */
  function listQuery(extra) {
    var q = { fields: LIST_FIELDS };
    var k;
    for (k in IMG) q[k] = IMG[k];
    for (k in extra) q[k] = extra[k];
    return q;
  }
  function itemsOf(r) { return Array.isArray(r) ? r : (r && r.Items) || []; }

  function pickSeries(list) {
    var order = [], found = {}, need = [];
    list.forEach(function (it) {
      var sid = it.Type === 'Series' ? it.Id : it.SeriesId;
      if (!sid || sid in found) return;
      found[sid] = it.Type === 'Series' ? it : null;
      order.push(sid);
      if (!found[sid]) need.push(sid);
    });
    var done = need.length ? Api.items(listQuery({ ids: need.join(',') })) : Promise.resolve({ Items: [] });
    return done.then(function (r) {
      itemsOf(r).forEach(function (s) { found[s.Id] = s; });
      return order.map(function (id) { return found[id]; }).filter(Boolean);
    });
  }

  function byIds(ids, items) {
    var map = {};
    items.forEach(function (i) { map[i.Id] = i; });
    return ids.map(function (id) { return map[id]; }).filter(Boolean);
  }

  /* a genre's whole shuffled list of ids, drawn once; titles are fetched twenty at a time */
  function GenrePager(g) {
    this.g = g; this.ids = null; this.next = 0; this.shown = {}; this.busy = false; this.done = false;
  }
  GenrePager.prototype.query = function () {
    var q = { sortBy: 'Random', limit: 2000, enableUserData: false, enableImages: false, enableTotalRecordCount: false, fields: '' };
    if (this.g.collection) q.parentId = this.g.id;
    else { q.genres = this.g.name; q.recursive = true; q.includeItemTypes = 'Movie,Series'; }
    if (Settings.hideWatched()) q.isPlayed = false;
    return q;
  };
  GenrePager.prototype.page = function () {
    var self = this;
    var draw = this.ids ? Promise.resolve() : Api.items(this.query()).then(function (r) {
      self.ids = itemsOf(r).map(function (i) { return i.Id; });
    });
    return draw.then(function () {
      var take = function () {
        if (self.next >= self.ids.length) { self.done = true; return Promise.resolve([]); }
        var ids = self.ids.slice(self.next, self.next + PAGE).filter(function (id) { return !self.shown[id]; });
        self.next += PAGE;
        if (!ids.length) return take();
        return Api.items(listQuery({ ids: ids.join(',') })).then(function (r) {
          var got = byIds(ids, itemsOf(r)).filter(function (i) { return i.Type === 'Movie' || i.Type === 'Series'; });
          got.forEach(function (i) { self.shown[i.Id] = true; });
          return got.length ? got : take();
        });
      };
      return take();
    });
  };

  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  function loadGenres(views) {
    var lib = null;
    views.forEach(function (v) { if (v.CollectionType === 'boxsets' && norm(v.Name) === 'genres') lib = v; });
    if (lib) {
      return Api.items({ parentId: lib.Id, sortBy: 'SortName', limit: 200, fields: '', enableUserData: false }).then(function (r) {
        return itemsOf(r).map(function (c) { return { name: c.Name, id: c.Id, collection: true }; });
      });
    }
    return Api.get('/Genres', { query: { includeItemTypes: 'Movie,Series', sortBy: 'SortName', sortOrder: 'Ascending' } }).then(function (r) {
      return itemsOf(r).map(function (g) { return { name: g.Name, id: g.Id }; });
    });
  }

  /* ---- rows ---- */
  function addRec(def) {
    def.row = new Row({ kind: def.kind, title: def.title, items: def.items || null, onMore: def.pager ? function () { more(def); } : null });
    def.state = def.items ? 'done' : 'idle';
    def.hidden = false;
    recs.push(def);
    page.appendChild(def.row.el);
    return def;
  }

  function vis() { return recs.filter(function (r) { return !r.hidden; }); }

  function relayout() {
    var y = ROW_START;
    recs.forEach(function (r) {
      r.row.el.style.display = r.hidden ? 'none' : '';
      if (r.hidden) return;
      r.top = y;
      r.row.el.style.transform = 'translate3d(0,' + y + 'px,0)';
      y += r.row.height() + ROW_GAP;
    });
    scrollNow(true);
  }

  function setRowItems(rec, items) {
    rec.state = 'done';
    if (!items || !items.length) {
      rec.hidden = true;
      if (focus.zone === 'row' && focus.rec === rec) {
        var v = vis();
        focus.rec = v.length ? v[0] : null;
        if (!focus.rec) focus.zone = hero ? 'hero' : 'bar';
        paintFocus();
      }
    } else {
      rec.hidden = false;
      rec.row.setItems(items);
    }
    relayout();
  }

  function startLoad(rec) {
    if (rec.state !== 'idle') return;
    rec.state = 'queued';
    queue.push(rec);
    pump();
  }

  function pump() {
    while (pumping < 2 && queue.length) {
      (function (rec) {
        pumping++;
        var p = rec.pager ? rec.pager.page() : rec.load();
        p.then(function (items) {
          pumping--;
          if (dead) return;
          setRowItems(rec, items);
          pump();
        }, function () {
          pumping--;
          if (dead) return;
          rec.state = 'done';
          if (rec.row.items === null) setRowItems(rec, []);
          pump();
        });
      })(queue.shift());
    }
  }

  function more(rec) {
    var pg = rec.pager;
    if (!pg || pg.busy || pg.done || rec.state !== 'done') return;
    pg.busy = true;
    pg.page().then(function (items) {
      pg.busy = false;
      if (!dead && items.length) rec.row.append(items);
    }, function () { pg.busy = false; });
  }

  /* start the loads for rows at and just past the focused one */
  function ensureLoaded() {
    var v = vis();
    var at = Math.max(0, v.indexOf(focus.rec));
    for (var i = at; i < Math.min(v.length, at + AHEAD + 2); i++) startLoad(v[i]);
  }

  /* ---- scrolling ---- */
  function targetY() {
    if (focus.zone !== 'row' || !focus.rec) return 0;
    if (vis()[0] === focus.rec) return 0;
    return focus.rec.top - FIXED_LINE;
  }

  function scrollNow(force) {
    var y = targetY();
    if (y !== scrollY || force) {
      scrollY = y;
      page.style.transform = 'translate3d(0,' + (-y) + 'px,0)';
    }
    recs.forEach(function (r) {
      if (r.hidden) { r.row.setActive(false); return; }
      var h = r.row.height();
      r.row.setActive(r.top + h > scrollY - 500 && r.top < scrollY + 1080 + 500);
    });
  }

  /* ---- hero ---- */
  function buildHero() {
    var h = el('div', 'hero');
    var art = el('div', 'hero-art');
    var img = el('img');
    img.onload = function () { img.className = 'ld'; };
    art.appendChild(img);
    h.appendChild(art);
    h.appendChild(el('div', 'hero-fade-l'));
    h.appendChild(el('div', 'hero-fade-b'));
    h.appendChild(el('div', 'eyebrow', 'NEW TO YOUR LIBRARY'));
    var t = el('div', 'h-title'), m = el('div', 'h-meta'), o = el('div', 'h-ov');
    h.appendChild(t); h.appendChild(m); h.appendChild(o);
    var btns = el('div', 'h-btns');
    var play = UI.button({ text: 'Play', icon: 'play' });
    var info = UI.button({ text: 'More info' });
    btns.appendChild(play); btns.appendChild(info);
    h.appendChild(btns);
    h.style.display = 'none';
    page.insertBefore(h, page.firstChild);
    return { el: h, img: img, title: t, meta: m, ov: o, play: play, info: info, item: null };
  }

  function showHero(item) {
    hero.item = item;
    hero.title.textContent = item.Name.toUpperCase();
    hero.meta.textContent = Fmt.meta(item);
    hero.ov.textContent = item.Overview || '';
    hero.img.src = Api.img(item, 'backdrop', 1400, 788);
    setHeroPlayLabel();
    hero.el.style.display = '';
  }

  function resumeTicks(item) {
    return item && item.UserData && item.UserData.PlaybackPositionTicks > 0 ? item.UserData.PlaybackPositionTicks : 0;
  }

  function setHeroPlayLabel() {
    UI.setLabel(hero.play, resumeTicks(hero.item) ? 'Resume' : 'Play');
    UI.setIcon(hero.play, resumeTicks(hero.item) ? 'resume' : 'play');
  }

  function loadHero() {
    return Api.items({ includeItemTypes: 'Movie', limit: 24, fields: 'Overview,' + LIST_FIELDS }, '/Items/Latest').then(function (r) {
      if (dead) return;
      var pool = itemsOf(r).filter(function (i) { return i.BackdropImageTags && i.BackdropImageTags.length; });
      if (pool.length) showHero(pool[Math.floor(Math.random() * pool.length)]);
    }).catch(function () { /* no banner: the rows still work */ });
  }

  /* ---- top bar ---- */
  function buildBar() {
    var logo = el('div', 'logo');
    logo.appendChild(UI.marquee());
    bar.appendChild(logo);
    var pills = el('div', 'pills');
    BAR.forEach(function (b, i) {
      var btn = UI.button({ text: b.label, icon: b.icon, round: b.round });
      if (i === 0) btn.classList.add('cur');
      pills.appendChild(btn);
      barBtns.push({ el: btn, act: b.act, label: b.label });
    });
    bar.appendChild(pills);
    userBtn = UI.button({ icon: 'user', round: true });
    userBtn.classList.add('usr');
    bar.appendChild(userBtn);
    barBtns.push({ el: userBtn, act: 'user' });
    var gearBtn = UI.button({ icon: 'gear', round: true });
    gearBtn.classList.add('gearbtn');
    bar.appendChild(gearBtn);
    barBtns.push({ el: gearBtn, act: 'settings' });
    clockEl = el('div', 'clock');
    bar.appendChild(clockEl);
    tick();
    clockTimer = setInterval(tick, 20000);
  }

  function tick() {
    var d = new Date();
    var h = d.getHours() % 12 || 12, m = d.getMinutes();
    clockEl.textContent = h + ':' + (m < 10 ? '0' : '') + m;
  }

  /* ---- focus ---- */
  function paintFocus() {
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', focus.zone === 'bar' && i === focus.bar); });
    if (hero) {
      hero.play.classList.toggle('f', focus.zone === 'hero' && focus.hero === 0);
      hero.info.classList.toggle('f', focus.zone === 'hero' && focus.hero === 1);
    }
    recs.forEach(function (r) { r.row.setFocus(focus.zone === 'row' && focus.rec === r); });
    scrollNow();
    ensureLoaded();
  }

  function heroShown() { return !!(hero && hero.item); }

  function playItem(item, fromStart) {
    var ticks = fromStart ? 0 : resumeTicks(item);
    App.push('player', { itemId: item.Id, startTicks: ticks, title: item.Type === 'Episode' ? item.SeriesName : item.Name });
  }

  function openItem(item) {
    var type = item.Type === 'Episode' ? 'Episode' : item.Type;
    App.push('detail', { id: item.Id, type: type });
  }

  function userMenu() { UserMenu.open(); }

  function barAct(b) {
    if (b.act === 'user') userMenu();
    else if (b.act === 'settings') App.push('settings');
    else if (b.act === 'soon') App.toast('Coming soon', 1800);
    else if (b.act === 'home') { focus.zone = heroShown() ? 'hero' : 'row'; if (focus.zone === 'row') focus.rec = vis()[0] || null; paintFocus(); }
  }

  me.onKey = function (code) {
    var v, i, rec;
    if (code === Keys.BACK) { App.exitHint(); return true; }
    if (!ready) return true;
    if (focus.zone === 'bar') {
      if (code === Keys.LEFT && focus.bar > 0) { focus.bar--; paintFocus(); }
      else if (code === Keys.RIGHT && focus.bar < barBtns.length - 1) { focus.bar++; paintFocus(); }
      else if (code === Keys.DOWN) {
        if (heroShown()) focus.zone = 'hero';
        else if (vis().length) { focus.zone = 'row'; focus.rec = focus.rec || vis()[0]; }
        paintFocus();
      } else if (code === Keys.ENTER) barAct(barBtns[focus.bar]);
      return true;
    }
    if (focus.zone === 'hero') {
      if (code === Keys.LEFT) { focus.hero = 0; paintFocus(); }
      else if (code === Keys.RIGHT) { focus.hero = 1; paintFocus(); }
      else if (code === Keys.UP) { focus.zone = 'bar'; paintFocus(); }
      else if (code === Keys.DOWN) {
        v = vis();
        if (v.length) { focus.zone = 'row'; focus.rec = v[0]; paintFocus(); }
      } else if (code === Keys.ENTER) {
        if (focus.hero === 0) playItem(hero.item); else openItem(hero.item);
      }
      return true;
    }
    // a row
    rec = focus.rec;
    if (!rec) { focus.zone = 'bar'; paintFocus(); return true; }
    v = vis(); i = v.indexOf(rec);
    if (code === Keys.LEFT) rec.row.move(-1);
    else if (code === Keys.RIGHT) rec.row.move(1);
    else if (code === Keys.DOWN) { if (i < v.length - 1) { focus.rec = v[i + 1]; paintFocus(); } }
    else if (code === Keys.UP) {
      if (i > 0) focus.rec = v[i - 1];
      else focus.zone = heroShown() ? 'hero' : 'bar';
      paintFocus();
    } else if (code === Keys.ENTER) {
      var item = rec.row.selected();
      if (!item) return true;
      if (rec.id === 'resume' || rec.id === 'nextup') playItem(item);
      else openItem(item);
    }
    return true;
  };

  /* coming back from a title page or the player: refresh what playback changes */
  me.onResume = function () {
    recs.forEach(function (r) {
      if (!r.volatile || r.state === 'queued') return;
      r.load().then(function (items) { if (!dead) setRowItems(r, items); }, function () { /* keep what is shown */ });
    });
    if (hero && hero.item) {
      Api.get('/Items/' + hero.item.Id).then(function (it) {
        if (dead || !it) return;
        hero.item.UserData = it.UserData;
        setHeroPlayLabel();
      }, function () { /* keep the label */ });
    }
  };

  me.destroy = function () {
    dead = true;
    clearInterval(clockTimer);
    recs.forEach(function (r) { r.row.destroy(); });
  };

  me.onShow = function () {
    buildBar();
    hero = buildHero();
    App.busy(true);
    var views = Api.items({}, '/UserViews').then(function (r) { return itemsOf(r); });
    var ok = function (p) { return p.catch(function () { return []; }); };
    var loaders = {
      resume: function () { return Api.items(listQuery({ limit: 30, mediaTypes: 'Video' }), '/UserItems/Resume').then(itemsOf); },
      nextup: function () { return Api.items(listQuery({ limit: 30 }), '/Shows/NextUp').then(itemsOf); },
      mylist: function () {
        var q = { recursive: true, includeItemTypes: 'Movie,Series', isFavorite: true, sortBy: 'SortName', sortOrder: 'Ascending', limit: 60 };
        if (Settings.hideWatched()) q.isPlayed = false;
        return Api.items(listQuery(q)).then(itemsOf);
      }
    };
    var rows = Promise.all([ok(views), ok(loaders.resume()), ok(loaders.nextup()), ok(loaders.mylist()), ok(views.then(loadGenres))]).then(function (all) {
      if (dead) return;
      addRec({ id: 'resume', title: 'Continue watching', kind: 'wide', items: all[1], volatile: true, load: loaders.resume });
      addRec({ id: 'nextup', title: 'Next up', kind: 'wide', items: all[2], volatile: true, load: loaders.nextup });
      addRec({ id: 'mylist', title: 'My List', kind: 'poster', items: all[3], volatile: true, load: loaders.mylist });
      all[0].forEach(function (lib) {
        var shows = lib.CollectionType === 'tvshows';
        if (lib.CollectionType !== 'movies' && !shows) return;
        addRec({ id: 'recent-' + lib.Id, title: 'Recently added in ' + lib.Name, kind: 'poster',
          load: function () {
            var q = { parentId: lib.Id, limit: 30 };
            if (!shows) q.includeItemTypes = 'Movie';
            return Api.items(listQuery(q), '/Items/Latest').then(function (r) { return shows ? pickSeries(itemsOf(r)) : itemsOf(r); });
          } });
      });
      all[4].forEach(function (g) {
        addRec({ id: 'genre-' + g.id, title: g.name, kind: 'poster', pager: new GenrePager(g) });
      });
      recs.forEach(function (r) { if (r.state === 'done' && !r.row.count()) r.hidden = true; });
    });
    Promise.all([rows, loadHero()]).then(function () {
      App.busy(false);
      if (dead) return;
      focus.rec = vis()[0] || null;
      focus.zone = heroShown() ? 'hero' : (focus.rec ? 'row' : 'bar');
      ready = true;
      relayout();
      paintFocus();
    });
  };

  return me;
};
