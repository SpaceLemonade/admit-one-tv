/* Home: shared top bar (js/topbar.js), spotlight hero carousel, Cinema Hub strip, and media rows.
 * Focus sits in one of four zones: the bar, the hero buttons, the cinema strip, or a card in a row.
 * The page slides up with one transform so the focused row sits on a fixed line; rows far from the
 * viewport release their card DOM nodes (Row.setActive), and genre rows fetch on demand. */
App.screens.home = function () {
  var ROW_START = 700;     // top of the first row (hero + cinema strip fill the space above)
  var ROW_GAP = 40;
  var FIXED_LINE = 210;    // where the focused row's title sits once the page has scrolled
  var AHEAD = 3;           // genre rows are loaded this many rows before focus reaches them
  var PAGE = 20;           // genre rows page in twenty at a time
  var LIST_FIELDS = 'ProductionYear,OfficialRating,RunTimeTicks';
  var IMG = { imageTypeLimit: 1, enableImageTypes: 'Primary,Backdrop,Thumb,Logo' };
  var BAR = [
    { label: 'Home', act: 'home' }, { label: 'Collections', act: 'collections' }, { label: 'Movies', act: 'movies' },
    { label: 'Shows', act: 'shows' }, { label: 'Explore', act: 'explore' },
    { icon: 'search', act: 'search', round: true },
    { icon: 'shuffle', act: 'roulette', round: true }
  ];

  var screen = el('div', 'screen home');
  var page = el('div', 'page');
  var bar = el('div', 'bar');
  screen.appendChild(page);
  screen.appendChild(bar);
  var me = { el: screen };

  var recs = [];            // one per row: { id, title, kind, row, state, load, pick, volatile, hidden, top }
  var hero = null;          // { item, pool, idx, gen, el parts }
  var cineBtns = [];        // Tonight's Show cinema strip cards
  var focus = { zone: 'row', bar: 0, hero: 0, cine: 0, rec: null };
  var scrollY = 0;
  var clockTimer = null, heroTimer = null, previewTimer = null, previewActive = false;
  var pumping = 0, queue = [];
  var dead = false, ready = false;
  var barBtns = [];
  var barShowExplore = typeof Seerr !== 'undefined' && Seerr.showExplore ? Seerr.showExplore() : true;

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
      bar.classList.toggle('scrolled', scrollY > 0);
    }
    recs.forEach(function (r) {
      if (r.hidden) { r.row.setActive(false); return; }
      var h = r.row.height();
      r.row.setActive(r.top + h > scrollY - 500 && r.top < scrollY + 1080 + 500);
    });
  }

  /* ---- hero (ClearLogo + Random Library Carousel + True Cross-Fade) ---- */
  function buildHero() {
    var h = el('div', 'hero');
    var art = el('div', 'hero-art');
    var imgA = el('img'), imgB = el('img');
    art.appendChild(imgA); art.appendChild(imgB);
    h.appendChild(art);
    h.appendChild(el('div', 'hero-fade-l'));
    h.appendChild(el('div', 'hero-fade-b'));
    h.appendChild(el('div', 'eyebrow', 'FROM YOUR LIBRARY'));
    var copy = el('div', 'h-copy');
    var lw = el('div', 'h-logo-wrap');
    var logo = el('img', 'h-logo');
    lw.appendChild(logo);
    var t = el('div', 'h-title'), m = el('div', 'h-meta'), o = el('div', 'h-ov');
    copy.appendChild(lw); copy.appendChild(t); copy.appendChild(m); copy.appendChild(o);
    h.appendChild(copy);
    var btns = el('div', 'h-btns');
    var play = UI.button({ text: 'Play', icon: 'play' });
    play.classList.add('primary');
    var info = UI.button({ text: 'More info' });
    var nextBtn = UI.button({ text: 'Next ›' });
    nextBtn.classList.add('h-next');
    btns.appendChild(play); btns.appendChild(info); btns.appendChild(nextBtn);
    var dots = el('div', 'h-dots');
    h.appendChild(btns);
    h.appendChild(dots);
    h.style.display = 'none';
    page.insertBefore(h, page.firstChild);
    return {
      el: h, imgs: [imgA, imgB], imgSlot: 0, copy: copy, logoWrap: lw, logo: logo,
      title: t, meta: m, ov: o, play: play, info: info, nextBtn: nextBtn, dots: dots,
      item: null, pool: [], idx: 0, gen: 0, curSrc: '', swapTimer: null
    };
  }

  function setHeroBackdrop(url) {
    if (!hero || !url || url === hero.curSrc) return;
    hero.curSrc = url;
    var nextSlot = 1 - hero.imgSlot;
    var front = hero.imgs[hero.imgSlot];
    var back = hero.imgs[nextSlot];
    back.className = '';
    back.onload = function () {
      if (!hero || hero.curSrc !== url) return;
      back.className = 'ld top';
      front.className = '';
      hero.imgSlot = nextSlot;
    };
    back.src = url;
  }

  function paintHeroDots() {
    if (!hero) return;
    hero.dots.innerHTML = '';
    if (hero.pool.length < 2) { hero.nextBtn.style.display = 'none'; return; }
    hero.nextBtn.style.display = '';
    hero.pool.forEach(function (_, i) {
      var d = el('i', i === hero.idx ? 'on' : '');
      hero.dots.appendChild(d);
    });
  }

  function applyHeroCopy(item, logoUrl, hasLogo) {
    hero.title.textContent = (item.Name || '').toUpperCase();
    if (hasLogo && logoUrl) {
      hero.logo.src = logoUrl;
      hero.logoWrap.classList.add('on');
      hero.title.style.display = 'none';
    } else {
      hero.logo.removeAttribute('src');
      hero.logoWrap.classList.remove('on');
      hero.title.style.display = '';
    }
    hero.meta.innerHTML = '';
    var parts = [];
    if (item.ProductionYear) parts.push(el('span', '', String(item.ProductionYear)));
    if (item.OfficialRating) parts.push(el('span', 'chip', item.OfficialRating));
    if (item.RunTimeTicks) parts.push(el('span', '', Fmt.runtime(item.RunTimeTicks)));
    parts.forEach(function (p, i) {
      if (i) hero.meta.appendChild(el('span', 'sep', '·'));
      hero.meta.appendChild(p);
    });
    hero.ov.textContent = item.Overview || '';
    setHeroPlayLabel();
    paintHeroDots();
    hero.el.style.display = '';
    hero.copy.classList.remove('fading');
  }

  function showHero(item, animate) {
    var first = !hero.item;
    hero.item = item;
    previewActive = false;
    var myGen = ++hero.gen;
    clearTimeout(hero.swapTimer);
    setHeroBackdrop(Api.img(item, 'backdrop', 1400, 788));

    // Preload ClearLogo before revealing text so it never flashes text -> logo
    var logoUrl = Api.img(item, 'logo', 680, 140);
    var logoReady = new Promise(function (resolve) {
      if (!logoUrl) { resolve(false); return; }
      var done = false;
      var finish = function (ok) { if (!done) { done = true; resolve(ok); } };
      var pre = new Image();
      pre.onload = function () { finish(true); };
      pre.onerror = function () { finish(false); };
      pre.src = logoUrl;
      setTimeout(function () { finish(false); }, 600);
    });

    if (animate && !first) {
      hero.copy.classList.add('fading');
      var waitOut = new Promise(function (r) { hero.swapTimer = setTimeout(r, 230); });
      Promise.all([logoReady, waitOut]).then(function (res) {
        if (dead || !hero || hero.gen !== myGen) return;
        applyHeroCopy(item, logoUrl, res[0]);
      });
    } else {
      logoReady.then(function (ok) {
        if (dead || !hero || hero.gen !== myGen) return;
        applyHeroCopy(item, logoUrl, ok);
      });
    }
  }

  function stepHero(delta) {
    if (!hero || hero.pool.length < 2) return;
    hero.idx = (hero.idx + delta + hero.pool.length) % hero.pool.length;
    showHero(hero.pool[hero.idx], true);
  }

  function startCarousel() {
    clearInterval(heroTimer);
    heroTimer = setInterval(function () {
      if (dead || !hero || hero.pool.length < 2 || scrollY > 0 || previewActive || App.hasOverlay() || screen.classList.contains('hid')) return;
      if (focus.zone === 'hero' && focus.hero === 2) return;
      stepHero(1);
    }, 10000);
  }

  function schedulePreview(it) {
    clearTimeout(previewTimer);
    if (!it || !hero || !hero.item) return;
    previewTimer = setTimeout(function () {
      if (dead || focus.zone !== 'row' || focus.rec !== vis()[0]) return;
      var bd = Api.img(it, 'backdrop', 1400, 788);
      if (bd) { previewActive = true; setHeroBackdrop(bd); }
    }, 320);
  }

  function clearPreview() {
    clearTimeout(previewTimer);
    if (previewActive && hero && hero.item) {
      previewActive = false;
      setHeroBackdrop(Api.img(hero.item, 'backdrop', 1400, 788));
    }
  }

  /* ---- Tonight's Show: front-and-center cinema feature strip ---- */
  function buildCinemaStrip() {
    var strip = el('div', 'cine-strip');
    var defs = [
      { id: 'spin',     title: 'Spin Roulette',  sub: 'Mood filters + random spin', icon: 'shuffle',  run: function () { App.push('roulette', { mode: 'spin' }); } },
      { id: 'double',   title: 'Double Feature', sub: 'Two films + intermission',   icon: 'play',     run: function () { App.push('roulette', { mode: 'double' }); } },
      { id: 'channels', title: 'Genre Channels', sub: '24/7 live genre guide',      icon: 'episodes', run: function () { App.push('roulette', { mode: 'channels' }); } },
      { id: 'stubs',    title: 'Ticket Stubs',   sub: 'Your watched collection',    icon: 'ticket',   run: function () { App.push('stubs'); } }
    ];
    cineBtns = defs.map(function (d) {
      var card = el('div', 'cine-card');
      var ic = el('div', 'cc-ico');
      ic.appendChild(el('i', 'ico ' + d.icon));
      var tx = el('div', 'cc-txt');
      tx.appendChild(el('b', '', d.title));
      var subEl = el('span', '', d.sub);
      tx.appendChild(subEl);
      card.appendChild(ic); card.appendChild(tx);
      strip.appendChild(card);
      return { id: d.id, el: card, subEl: subEl, run: d.run };
    });
    // Dynamically tailor Double Feature subtitle if the server has an Intros/bumpers library
    Api.get('/Users/' + Api.state.userId + '/Views', { noRedirect: true }).then(function (r) {
      if (dead) return;
      var views = itemsOf(r);
      var hasBumpers = views.some(function (v) { return /^(intros|bumpers|on with the show)$/i.test((v.Name || '').trim()); });
      cineBtns.forEach(function (c) {
        if (c.id === 'double' && c.subEl) {
          c.subEl.textContent = hasBumpers ? 'Two films + theatre bumpers' : 'Two films + intermission';
        }
      });
    }, function () { /* keep default subtitle */ });
    page.appendChild(strip);
  }

  function resumeTicks(item) {
    return item && item.UserData && item.UserData.PlaybackPositionTicks > 0 ? item.UserData.PlaybackPositionTicks : 0;
  }

  function setHeroPlayLabel() {
    UI.setLabel(hero.play, resumeTicks(hero.item) ? 'Resume' : 'Play');
    UI.setIcon(hero.play, resumeTicks(hero.item) ? 'resume' : 'play');
  }

  function loadHero() {
    return Api.items({
      recursive: true, includeItemTypes: 'Movie', sortBy: 'Random', limit: 24,
      fields: 'Overview,' + LIST_FIELDS, enableImageTypes: 'Backdrop,Logo', imageTypeLimit: 1,
      enableTotalRecordCount: false
    }).then(function (r) {
      if (dead) return;
      var pool = itemsOf(r).filter(function (i) { return i.BackdropImageTags && i.BackdropImageTags.length; });
      hero.pool = pool.slice(0, 6);
      hero.idx = 0;
      if (hero.pool.length) {
        showHero(hero.pool[0], false);
        startCarousel();
      }
    }).catch(function () { /* no banner: the rows still work */ });
  }

  /* ---- top bar ---- */
  function buildBar() {
    var prevAct = (barBtns[focus.bar] && barBtns[focus.bar].act) || '';
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    bar.innerHTML = '';
    var made = TopBar.create(bar, 'home', BAR);   // js/topbar.js
    barBtns = made.btns;
    clockTimer = made.timer;
    barShowExplore = typeof Seerr !== 'undefined' && Seerr.showExplore ? Seerr.showExplore() : true;
    if (prevAct) {
      var found = -1;
      barBtns.forEach(function (b, i) { if (b.act === prevAct) found = i; });
      if (found >= 0) focus.bar = found;
      else if (prevAct === 'explore') focus.bar = 0;
      else focus.bar = clamp(focus.bar, 0, Math.max(0, barBtns.length - 1));
    }
  }

  /* ---- focus ---- */
  function paintFocus() {
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', focus.zone === 'bar' && i === focus.bar); });
    if (hero) {
      hero.play.classList.toggle('f', focus.zone === 'hero' && focus.hero === 0);
      hero.info.classList.toggle('f', focus.zone === 'hero' && focus.hero === 1);
      hero.nextBtn.classList.toggle('f', focus.zone === 'hero' && focus.hero === 2);
    }
    cineBtns.forEach(function (c, i) { c.el.classList.toggle('f', focus.zone === 'cine' && i === focus.cine); });
    recs.forEach(function (r) { r.row.setFocus(focus.zone === 'row' && focus.rec === r); });
    if (focus.zone === 'row' && focus.rec === vis()[0]) schedulePreview(focus.rec.row.selected());
    else clearPreview();
    scrollNow();
    ensureLoaded();
  }

  function heroShown() { return !!(hero && hero.item); }

  function playItem(item, fromStart) {
    var ticks = fromStart ? 0 : resumeTicks(item);
    App.push('player', { itemId: item.Id, startTicks: ticks, title: item.Type === 'Episode' ? item.SeriesName : item.Name });
  }

  function openItem(item) {
    App.push('detail', { id: item.Id, type: item.Type });
  }

  function userMenu() { UserMenu.open(); }

  function barAct(b) {
    if (b.act === 'user') userMenu();
    else if (b.act === 'settings') App.push('settings');
    else if (b.act === 'home') { focus.zone = heroShown() ? 'hero' : 'row'; if (focus.zone === 'row') focus.rec = vis()[0] || null; paintFocus(); }
    else if (!TopBar.go(b.act, 'home')) App.toast('Coming soon', 1800);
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
        else if (cineBtns.length) focus.zone = 'cine';
        else if (vis().length) { focus.zone = 'row'; focus.rec = focus.rec || vis()[0]; }
        paintFocus();
      } else if (code === Keys.ENTER) barAct(barBtns[focus.bar]);
      return true;
    }
    if (focus.zone === 'hero') {
      var maxHero = hero && hero.pool.length > 1 ? 2 : 1;
      if (code === Keys.LEFT && focus.hero > 0) { focus.hero--; paintFocus(); }
      else if (code === Keys.RIGHT && focus.hero < maxHero) { focus.hero++; paintFocus(); }
      else if (code === Keys.UP) { focus.zone = 'bar'; paintFocus(); }
      else if (code === Keys.DOWN) {
        if (cineBtns.length) { focus.zone = 'cine'; paintFocus(); }
        else { v = vis(); if (v.length) { focus.zone = 'row'; focus.rec = v[0]; paintFocus(); } }
      } else if (code === Keys.ENTER) {
        if (focus.hero === 0) playItem(hero.item);
        else if (focus.hero === 1) openItem(hero.item);
        else stepHero(1);
      }
      return true;
    }
    if (focus.zone === 'cine') {
      if (code === Keys.LEFT && focus.cine > 0) { focus.cine--; paintFocus(); }
      else if (code === Keys.RIGHT && focus.cine < cineBtns.length - 1) { focus.cine++; paintFocus(); }
      else if (code === Keys.UP) { focus.zone = heroShown() ? 'hero' : 'bar'; paintFocus(); }
      else if (code === Keys.DOWN) {
        v = vis();
        if (v.length) { focus.zone = 'row'; focus.rec = v[0]; paintFocus(); }
      } else if (code === Keys.ENTER) {
        if (cineBtns[focus.cine]) cineBtns[focus.cine].run();
      }
      return true;
    }
    // a row
    rec = focus.rec;
    if (!rec) { focus.zone = 'bar'; paintFocus(); return true; }
    v = vis(); i = v.indexOf(rec);
    if (code === Keys.LEFT) { rec.row.move(-1); if (i === 0) schedulePreview(rec.row.selected()); }
    else if (code === Keys.RIGHT) { rec.row.move(1); if (i === 0) schedulePreview(rec.row.selected()); }
    else if (code === Keys.DOWN) { if (i < v.length - 1) { focus.rec = v[i + 1]; paintFocus(); } }
    else if (code === Keys.UP) {
      if (i > 0) focus.rec = v[i - 1];
      else if (cineBtns.length) focus.zone = 'cine';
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
    var curShow = typeof Seerr !== 'undefined' && Seerr.showExplore ? Seerr.showExplore() : true;
    if (curShow !== barShowExplore) {
      buildBar();
      if (ready) paintFocus();
    }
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
    clearInterval(heroTimer);
    clearTimeout(previewTimer);
    if (hero) clearTimeout(hero.swapTimer);
    recs.forEach(function (r) { r.row.destroy(); });
  };

  me.onShow = function () {
    buildBar();
    if (typeof Seerr !== 'undefined' && Seerr.init) {
      Seerr.init().then(function () {
        if (dead) return;
        var curShow = Seerr.showExplore ? Seerr.showExplore() : true;
        if (curShow !== barShowExplore) {
          buildBar();
          if (ready) paintFocus();
        }
      });
    }
    hero = buildHero();
    buildCinemaStrip();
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
