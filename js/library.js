/* Movies and Shows (one screen: App.screens.library, params.kind 'movies' | 'tvshows'), and PosterGrid,
 * the 7-across poster grid that Collections reuses. The grid keeps only the rows near the viewport in
 * the DOM (cards are recycled from a pool) and moves with one transform. Titles come in pages of 100
 * as the focus nears the end; a sort or filter change starts again and drops answers from older asks
 * (the `gen` counter). The sort and filter are remembered for each library in localStorage. */

/* ---- the grid ---- */
var PG = { COLS: 7, CELL_W: 254, CELL_H: 373, LEFT: 96, TOP: 16, CARD_W: 230, CARD_H: 345, VIEW_H: 806, PIVOT: 252, BOTTOM: 64 };

/* opts.info(item) -> { title, img, alt (optional second picture), played, pct } */
function PosterGrid(opts) {
  this.info = opts.info;
  this.items = [];
  this.index = 0;
  this.scroll = 0;
  this.cards = {};
  this.pool = [];
  this.el = el('div', 'pg');
  this.strip = el('div', 'pg-strip');
  this.el.appendChild(this.strip);
  this.settle = null;
}

PosterGrid.prototype.rowCount = function () { return Math.ceil(this.items.length / PG.COLS); };

PosterGrid.prototype.scrollFor = function (row) {
  if (row <= 0) return 0;
  var rows = this.rowCount();
  var max = Math.max(0, PG.TOP + rows * PG.CELL_H - (PG.CELL_H - PG.CARD_H) + PG.BOTTOM - PG.VIEW_H);
  return clamp(PG.TOP + row * PG.CELL_H - PG.PIVOT, 0, max);
};

PosterGrid.prototype.setFocused = function (on) { this.el.classList.toggle('gf', on); };

/* new items; the focus goes to `at` (default the first poster) */
PosterGrid.prototype.setItems = function (items, at) {
  this.releaseAll();
  this.items = items;
  this.index = clamp(at || 0, 0, Math.max(0, items.length - 1));
  this.layout(true);
};

/* items were pushed on the end of this.items */
PosterGrid.prototype.grew = function () { this.layout(false); };

PosterGrid.prototype.selected = function () { return this.items[this.index] || null; };

PosterGrid.prototype.releaseAll = function () {
  for (var k in this.cards) {
    if (!this.cards.hasOwnProperty(k)) continue;
    this.strip.removeChild(this.cards[k]);
    this.pool.push(this.cards[k]);
  }
  this.cards = {};
};

PosterGrid.prototype.fill = function (c, i) {
  var info = this.info(this.items[i]);
  var x = PG.LEFT + (i % PG.COLS) * PG.CELL_W;
  var y = PG.TOP + Math.floor(i / PG.COLS) * PG.CELL_H;
  c.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  c.className = 'card';
  c._ph.textContent = info.title;
  c._tick.style.display = info.played ? 'block' : 'none';
  c._prog.style.display = info.pct > 0 ? 'block' : 'none';
  if (info.pct > 0) c._bar.style.width = Math.min(100, Math.round(info.pct)) + '%';
  c._img.className = '';
  // a second picture to try when the first will not load (a collection's own poster, then its first film's)
  c._img.onerror = function () {
    if (info.alt && c._img.getAttribute('src') !== info.alt) { c._img.src = info.alt; return; }
    c._img.className = '';
    c.classList.add('noimg');
  };
  if (info.img) {
    if (c._img.getAttribute('src') !== info.img) c._img.src = info.img;
    else c._img.className = 'ld';
  } else {
    c._img.removeAttribute('src');
    c.classList.add('noimg');
  }
};

/* instant: the move is a jump, so the strip gets there without gliding past every row */
PosterGrid.prototype.layout = function (instant) {
  var n = this.items.length;
  var self = this;
  this.scroll = this.scrollFor(Math.floor(this.index / PG.COLS));
  if (instant) {
    this.strip.style.transition = 'none';
    clearTimeout(this.settle);
    this.settle = setTimeout(function () { self.strip.style.transition = ''; }, 60);
  }
  this.strip.style.transform = 'translate3d(0,' + (-this.scroll) + 'px,0)';
  var rLo = Math.max(0, Math.floor((this.scroll - PG.TOP) / PG.CELL_H) - 1);
  var rHi = Math.min(this.rowCount() - 1, Math.floor((this.scroll + PG.VIEW_H - PG.TOP) / PG.CELL_H) + 1);
  var lo = rLo * PG.COLS, hi = Math.min(n - 1, rHi * PG.COLS + PG.COLS - 1);
  var k, i;
  for (k in this.cards) {
    if (!this.cards.hasOwnProperty(k)) continue;
    i = +k;
    if (i < lo || i > hi) {
      this.strip.removeChild(this.cards[k]);
      this.pool.push(this.cards[k]);
      delete this.cards[k];
    }
  }
  for (i = lo; i <= hi; i++) {
    var c = this.cards[i];
    if (!c) {
      c = this.pool.pop() || makeCard();
      this.fill(c, i);
      this.strip.appendChild(c);
      this.cards[i] = c;
    }
    if (i === this.index) c.classList.add('f'); else c.classList.remove('f');
  }
};

/* one step: dx -1/+1 along the row, dy -1/+1 down the rows; true when the focus moved */
PosterGrid.prototype.move = function (dx, dy) {
  var n = this.items.length;
  if (!n) return false;
  var col = this.index % PG.COLS;
  var next = this.index;
  if (dx) {
    if (col + dx < 0 || col + dx >= PG.COLS) return false;
    next = this.index + dx;
  } else {
    next = this.index + dy * PG.COLS;
    if (next < 0) return false;
    if (next > n - 1) {
      if (Math.floor(this.index / PG.COLS) >= this.rowCount() - 1) return false;
      next = n - 1;
    }
  }
  if (next < 0 || next > n - 1 || next === this.index) return false;
  this.goto(next, false);
  return true;
};

PosterGrid.prototype.goto = function (i, instant) {
  var old = this.cards[this.index];
  if (old) old.classList.remove('f');
  this.index = clamp(i, 0, this.items.length - 1);
  this.layout(instant);
};

PosterGrid.prototype.refreshCard = function (i) {
  var c = this.cards[i];
  if (c) { this.fill(c, i); if (i === this.index) c.classList.add('f'); }
};

/* ---- one item as a poster card ---- */
function libraryInfo(item) {
  var ud = item.UserData;
  var ticked = !!(ud && ud.Played);
  if (ticked && item.Type === 'Series' && ud.UnplayedItemCount > 0) ticked = false;
  return { title: item.Name || '', img: Api.img(item, 'poster', PG.CARD_W, PG.CARD_H), played: ticked, pct: Fmt.percent(item) };
}

/* the title page for any item */
function openTitle(item) {
  App.push('detail', { id: item.Id, type: item.Type === 'Episode' ? 'Episode' : item.Type });
}

/* play a film (resuming), or a series from where the person is up to */
function playTitle(item) {
  function go(it, ticks) {
    App.push('player', { itemId: it.Id, startTicks: ticks || 0, title: item.Name });
  }
  if (item.Type !== 'Series') {
    var ud = item.UserData;
    go(item, ud && ud.PlaybackPositionTicks > 0 ? ud.PlaybackPositionTicks : 0);
    return;
  }
  var pos = function (e) { return e.UserData && e.UserData.PlaybackPositionTicks > 0 ? e.UserData.PlaybackPositionTicks : 0; };
  App.wait(Api.get('/Shows/NextUp', { query: { seriesId: item.Id, limit: 1 } }).then(function (r) {
    var e = r && r.Items && r.Items[0];
    if (e) return e;
    return Api.get('/Shows/' + item.Id + '/Episodes', { query: { limit: 1 } }).then(function (r2) { return r2 && r2.Items && r2.Items[0]; });
  })).then(function (e) {
    if (e) go(e, pos(e)); else App.toast('Nothing to play yet.', 2200);
  }, function (err) { App.toast(Api.friendly(err), 3500); });
}

/* ---- the page ---- */
TopBar.routes.movies = { screen: 'library', params: { kind: 'movies' } };
TopBar.routes.shows = { screen: 'library', params: { kind: 'tvshows' } };

App.screens.library = function (params) {
  var SORTS = [
    { text: 'Name', by: 'SortName', order: 'Ascending' },
    { text: 'Date added', by: 'DateCreated', order: 'Descending' },
    { text: 'Release date', by: 'PremiereDate', order: 'Descending' },
    { text: 'Rating', by: 'CommunityRating', order: 'Descending' },
    { text: 'Random', by: 'Random', order: 'Ascending' }
  ];
  var SHOWS = [
    { text: 'All', filters: '' },
    { text: 'Unwatched', filters: 'IsUnplayed' },
    { text: 'My List', filters: 'IsFavorite' }
  ];
  var PAGE = 100, RANDOM_SIZE = 300, AHEAD = 21, ROW_JUMP = 21;
  var isShows = params.kind === 'tvshows';
  var type = isShows ? 'Series' : 'Movie';
  var curAct = isShows ? 'shows' : 'movies';
  var noun = isShows ? ['show', 'shows'] : ['film', 'films'];

  var screen = el('div', 'screen lib');
  var me = { el: screen };
  var bar = el('div', 'bar');
  var headingEl = el('div', 'lg-heading');
  var noteEl = el('div', 'lg-note');
  var sortPill = el('div', 'btn pill sort');
  var showPill = el('div', 'btn pill show');
  var msgEl = el('div', 'lg-msg');
  var flashEl = el('div', 'lg-flash');
  var grid = new PosterGrid({ info: libraryInfo });
  [grid.el, bar, headingEl, noteEl, sortPill, showPill, msgEl, flashEl].forEach(function (n) { screen.appendChild(n); });

  var tb = TopBar.create(bar, curAct);
  var barBtns = tb.btns;
  var zone = 'grid';          // 'bar' | 'pills' | 'grid'
  var barAt = 0, pillAt = 0, sortAt = 0, showAt = 0;
  var lib = null, items = [], letters = [];
  var total = 0, unfilteredTotal = -1;
  var gen = 0, loading = false, loadedAll = false, failed = false, retryAfter = 0, hasPage = false;
  var dead = false, msgTimer = null, flashTimer = null, resumeTimer = null;
  var curBar = 0;
  barBtns.forEach(function (b, i) { if (b.act === curAct) curBar = i; });
  barAt = curBar;

  /* ---- remembered choices ---- */
  function prefKey() { return 'admitone.library.' + lib.Id; }
  function loadPrefs() {
    var s = Api.lsGet(prefKey()) || '';
    if (s.length === 2) {
      var a = +s.charAt(0), b = +s.charAt(1);
      if (a >= 0 && a < SORTS.length) sortAt = a;
      if (b >= 0 && b < SHOWS.length) showAt = b;
    }
  }

  /* ---- header ---- */
  function paintPills() {
    sortPill.textContent = 'Sort: ' + SORTS[sortAt].text;
    showPill.textContent = 'Show: ' + SHOWS[showAt].text;
    sortPill.classList.toggle('f', zone === 'pills' && pillAt === 0);
    showPill.classList.toggle('f', zone === 'pills' && pillAt === 1);
  }

  function paintBar() {
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', zone === 'bar' && i === barAt); });
  }

  function paintHeading() {
    var it = zone === 'grid' ? grid.selected() : null;
    headingEl.textContent = (it ? it.Name : (lib ? lib.Name : (isShows ? 'Shows' : 'Movies'))).toUpperCase();
  }

  function paintNote() {
    if (failed || !hasPage) { noteEl.textContent = ''; return; }
    var random = SORTS[sortAt].by === 'Random';
    var shown = random ? items.length : total;
    var w = noun[shown === 1 ? 0 : 1];
    if (showAt !== 0 && unfilteredTotal >= 0 && !random) noteEl.textContent = shown + ' of ' + unfilteredTotal + ' ' + w;
    else noteEl.textContent = shown + ' ' + w;
  }

  function setMessage(text) { msgEl.textContent = text || ''; msgEl.style.display = text ? 'block' : 'none'; }

  function paintFocus() {
    paintBar();
    paintPills();
    grid.setFocused(zone === 'grid');
    paintHeading();
  }

  function setZone(z) { zone = z; paintFocus(); }

  /* ---- fetching ---- */
  function query(start) {
    var sort = SORTS[sortAt];
    var q = {
      parentId: lib.Id, recursive: true, includeItemTypes: type, sortBy: sort.by, sortOrder: sort.order,
      startIndex: start, limit: sort.by === 'Random' ? RANDOM_SIZE : PAGE, fields: 'ProductionYear,OfficialRating',
      imageTypeLimit: 1, enableImageTypes: 'Primary', enableUserData: true, enableTotalRecordCount: start === 0
    };
    if (SHOWS[showAt].filters) q.filters = SHOWS[showAt].filters;
    return q;
  }

  function letterOf(name) {
    var t = String(name || '').replace(/^\s+/, '').toUpperCase();
    t = t.replace(/^(THE|AN|A)\s+/, '');
    var c = t.charAt(0);
    return c >= 'A' && c <= 'Z' ? c : '#';
  }

  function addItems(list) {
    for (var i = 0; i < list.length; i++) { items.push(list[i]); letters.push(letterOf(list[i].Name)); }
  }

  /* a first page for the current sort and filter; the grid on screen stays (dimmed) until it arrives */
  function startFetch() {
    gen++;
    var my = gen;
    failed = false; loading = true; loadedAll = false; retryAfter = 0;
    setMessage('');
    clearTimeout(msgTimer);
    if (hasPage && items.length) grid.el.classList.add('dim');
    else msgTimer = setTimeout(function () { if (!dead && my === gen && !hasPage) setMessage('Loading…'); }, 300);
    Api.items(query(0)).then(function (r) {
      if (dead || my !== gen) return;
      clearTimeout(msgTimer);
      loading = false;
      grid.el.classList.remove('dim');
      var list = (r && r.Items) || [];
      total = r && typeof r.TotalRecordCount === 'number' ? r.TotalRecordCount : list.length;
      if (showAt === 0) unfilteredTotal = total;
      items = []; letters = [];
      addItems(list);
      hasPage = true;
      loadedAll = items.length >= total || !list.length || SORTS[sortAt].by === 'Random';
      grid.setItems(items, 0);
      if (!items.length) {
        setMessage(showAt !== 0 ? 'Nothing matches. Change Show to see more.' : 'Nothing here yet.');
        if (zone === 'grid') zone = 'pills';
      } else setMessage('');
      paintNote(); paintFocus();
    }, function () {
      if (dead || my !== gen) return;
      clearTimeout(msgTimer);
      loading = false;
      grid.el.classList.remove('dim');
      failed = true; hasPage = false;
      items = []; letters = [];
      grid.setItems(items, 0);
      setMessage("Couldn't load the library. Press OK to try again.");
      if (zone === 'grid') zone = 'pills';
      paintNote(); paintFocus();
    });
  }

  function fetchMore() {
    if (loading || loadedAll || failed || !hasPage || Date.now() < retryAfter) return;
    loading = true;
    var my = gen;
    Api.items(query(items.length)).then(function (r) {
      if (dead || my !== gen) return;
      loading = false;
      var list = (r && r.Items) || [];
      addItems(list);
      if (!list.length || items.length >= total) loadedAll = true;
      grid.grew();
      paintNote();
      if (grid.index >= items.length - AHEAD) fetchMore();
    }, function () {
      if (dead || my !== gen) return;
      loading = false;
      retryAfter = Date.now() + 5000;   // what is shown stays; asked again a little later
    });
  }

  function cyclePill() {
    if (pillAt === 0) sortAt = (sortAt + 1) % SORTS.length;
    else showAt = (showAt + 1) % SHOWS.length;
    Api.lsSet(prefKey(), '' + sortAt + showAt);
    paintPills();
    startFetch();
  }

  /* ---- jumping about: letters under Name, else three rows ---- */
  function flash(text) {
    flashEl.textContent = text;
    flashEl.classList.add('on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { flashEl.classList.remove('on'); }, 900);
  }

  function jump(dir) {
    var n = items.length, cur = grid.index;
    if (!n) return;
    var target = cur;
    if (SORTS[sortAt].by === 'SortName') {
      var letter = letters[cur];
      if (dir > 0) {
        target = -1;
        for (var i = cur + 1; i < n; i++) if (letters[i] !== letter) { target = i; break; }
        if (target < 0) {
          if (loadedAll) return;
          target = n - 1;       // the next letter is not loaded yet: the last that is
        }
      } else {
        var start = cur;
        while (start > 0 && letters[start - 1] === letter) start--;
        if (start === 0) target = 0;
        else {
          var before = letters[start - 1];
          target = start - 1;
          while (target > 0 && letters[target - 1] === before) target--;
        }
      }
      flash(letters[target]);
    } else {
      target = clamp(cur + dir * ROW_JUMP, 0, n - 1);
    }
    if (target === cur) return;
    grid.goto(target, true);
    afterMove();
  }

  function afterMove() {
    paintHeading();
    if (grid.index >= items.length - AHEAD) fetchMore();
  }

  /* ---- keys ---- */
  me.onKey = function (code) {
    if (zone === 'bar') {
      if (code === Keys.LEFT) { barAt = Math.max(0, barAt - 1); paintBar(); }
      else if (code === Keys.RIGHT) { barAt = Math.min(barBtns.length - 1, barAt + 1); paintBar(); }
      else if (code === Keys.DOWN) setZone(items.length ? 'grid' : 'pills');
      else if (code === Keys.ENTER) { if (!TopBar.go(barBtns[barAt].act, curAct)) App.toast('Coming soon', 1800); }
      else return false;
      return true;
    }
    if (zone === 'pills') {
      if (code === Keys.LEFT) { pillAt = 0; paintPills(); }
      else if (code === Keys.RIGHT) { pillAt = 1; paintPills(); }
      else if (code === Keys.UP) setZone('bar');
      else if (code === Keys.DOWN) { if (items.length) setZone('grid'); }
      else if (code === Keys.ENTER) { if (failed) startFetch(); else cyclePill(); }
      else return false;
      return true;
    }
    // the grid
    if (code === Keys.LEFT) { if (grid.move(-1, 0)) afterMove(); }
    else if (code === Keys.RIGHT) { if (grid.move(1, 0)) afterMove(); }
    else if (code === Keys.DOWN) { if (grid.move(0, 1)) afterMove(); }
    else if (code === Keys.UP) {
      if (!grid.move(0, -1)) setZone('pills');
      else afterMove();
    } else if (code === Keys.ENTER) { var it = grid.selected(); if (it) openTitle(it); }
    else if (code === Keys.PLAY || code === Keys.PLAYPAUSE) { var p = grid.selected(); if (p) playTitle(p); }
    else if (code === Keys.FF) jump(1);
    else if (code === Keys.RW) jump(-1);
    else if (code === Keys.BACK) {
      if (grid.index > 0) { grid.goto(0, true); afterMove(); return true; }
      return false;
    } else return false;
    return true;
  };

  /* back from a title page or the player: the focused poster's watched mark is asked for again */
  me.onResume = function () {
    var it = grid.selected();
    if (!it) return;
    var at = grid.index;
    Api.get('/Items/' + it.Id, { query: { fields: '' } }).then(function (fresh) {
      if (dead || !fresh || items[at] !== it) return;
      it.UserData = fresh.UserData;
      grid.refreshCard(at);
    }, function () { /* keep what is shown */ });
  };

  me.destroy = function () {
    dead = true;
    clearInterval(tb.timer);
    clearTimeout(msgTimer); clearTimeout(flashTimer);
    grid.releaseAll();
  };

  me.onShow = function () {
    headingEl.textContent = (isShows ? 'Shows' : 'Movies').toUpperCase();
    setMessage('');
    paintFocus();
    Api.items({}, '/UserViews').then(function (r) {
      if (dead) return;
      var views = Array.isArray(r) ? r : (r && r.Items) || [];
      views.forEach(function (v) { if (!lib && v.CollectionType === params.kind) lib = v; });
      if (!lib) {
        setMessage(isShows ? 'This server has no shows library.' : 'This server has no movies library.');
        zone = 'bar'; paintFocus();
        return;
      }
      loadPrefs();
      paintPills(); paintHeading();
      startFetch();
    }, function () {
      if (dead) return;
      setMessage("Couldn't load the library. Press Back to leave and try again.");
      zone = 'bar'; paintFocus();
    });
  };

  return me;
};
