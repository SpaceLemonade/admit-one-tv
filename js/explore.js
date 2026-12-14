/* Explore ("Coming Attractions"): browse and search Seerr directly inside Admit One with a live
 * 5 TB Media Drive storage gauge and 1-click movie/TV requesting. Also provides:
 *   - SeerrRow: reusable horizontal TMDB poster shelf with status pills (used by Explore, Detail,
 *     and Post-Watch Recommendations)
 *   - App.screens.postwatch: shown after finishing a movie or the last episode of a series, offering
 *     similar titles beyond your library with 1-click Request & Add. */

function SeerrRow(opts) {
  var CARD_W = 184, CARD_GAP = 28, PITCH = CARD_W + CARD_GAP;
  var VIEW_W = 1728;
  this.title = opts.title || '';
  this.items = opts.items || [];
  this.index = 0;
  this.focused = false;
  this.onPick = opts.onPick || null;

  this.el = el('div', 'srow');
  this.titleEl = el('div', 'srow-title', this.title);
  this.clipEl = el('div', 'srow-clip');
  this.trackEl = el('div', 'srow-track');
  this.clipEl.appendChild(this.trackEl);
  this.el.appendChild(this.titleEl);
  this.el.appendChild(this.clipEl);
  this.cards = [];
  this._pitch = PITCH;
  this._viewW = VIEW_W;
  this.setItems(this.items);
}

SeerrRow.prototype.setItems = function (items) {
  this.items = items || [];
  this.index = Math.min(this.index, Math.max(0, this.items.length - 1));
  this.trackEl.innerHTML = '';
  this.cards = [];
  var self = this;
  this.items.forEach(function (it) {
    var c = el('div', 'scard');
    var art = el('div', 'scard-art');
    if (it.poster) {
      var img = el('img');
      img.onload = function () { img.className = 'ld'; };
      img.src = it.poster;
      art.appendChild(img);
    } else {
      art.appendChild(el('div', 'scard-ph', it.title.slice(0, 1).toUpperCase()));
    }
    var badge = el('div', 'scard-badge');
    var sm = Seerr.statusMeta(it.status);
    if (sm) {
      badge.textContent = sm.text;
      badge.className = 'scard-badge ' + sm.cls;
    } else {
      badge.textContent = '+ Request';
      badge.className = 'scard-badge st-add';
    }
    art.appendChild(badge);
    var typeTag = el('div', 'scard-type', it.mediaType === 'tv' ? 'TV' : 'FILM');
    art.appendChild(typeTag);

    var cap = el('div', 'scard-cap');
    cap.appendChild(el('div', 'scard-name', it.title));
    var subParts = [];
    if (it.year) subParts.push(it.year);
    if (it.rating) subParts.push('★ ' + it.rating.toFixed(1));
    cap.appendChild(el('div', 'scard-sub', subParts.join(' · ')));

    c.appendChild(art);
    c.appendChild(cap);
    c._badge = badge;
    self.trackEl.appendChild(c);
    self.cards.push(c);
  });
  this.paint();
};

SeerrRow.prototype.refreshBadge = function (idx) {
  var it = this.items[idx], c = this.cards[idx];
  if (!it || !c || !c._badge) return;
  var sm = Seerr.statusMeta(it.status);
  if (sm) {
    c._badge.textContent = sm.text;
    c._badge.className = 'scard-badge ' + sm.cls;
  } else {
    c._badge.textContent = '+ Request';
    c._badge.className = 'scard-badge st-add';
  }
};

SeerrRow.prototype.setFocused = function (on) {
  this.focused = !!on;
  this.el.classList.toggle('on', this.focused);
  this.paint();
};

SeerrRow.prototype.move = function (delta) {
  if (!this.items.length) return false;
  var next = clamp(this.index + delta, 0, this.items.length - 1);
  if (next === this.index) return false;
  this.index = next;
  this.paint();
  return true;
};

SeerrRow.prototype.current = function () {
  return this.items[this.index] || null;
};

// Compatibility methods so SeerrRow drops cleanly into detail.js alongside Row
SeerrRow.prototype.selected = function () { return this.current(); };
SeerrRow.prototype.setFocus = function (on) { this.setFocused(on); };
SeerrRow.prototype.setActive = function () {};
SeerrRow.prototype.height = function () { return 420; };
SeerrRow.prototype.destroy = function () {};

SeerrRow.prototype.paint = function () {
  var idx = this.index;
  var focused = this.focused;
  this.cards.forEach(function (c, i) { c.classList.toggle('f', focused && i === idx); });
  var totalW = this.items.length * this._pitch;
  var maxShift = Math.max(0, totalW - this._viewW + 28);
  var shift = idx === 0 ? 0 : clamp(idx * this._pitch - 200, 0, maxShift);
  this.trackEl.style.transform = 'translate3d(' + (-shift) + 'px,0,0)';
  this.trackEl.style.webkitTransform = 'translate3d(' + (-shift) + 'px,0,0)';
};

/* ---- Explore Screen ---- */
TopBar.routes.explore = { screen: 'explore' };

App.screens.explore = function () {
  var ROW_H = 440;
  var START_Y = 304;
  var FIXED_Y = 200;

  var screen = el('div', 'screen explore');
  var me = { el: screen };
  var page = el('div', 'page ex-page');
  var bar = el('div', 'bar');
  screen.appendChild(page);
  screen.appendChild(bar);

  var tb = TopBar.create(bar, 'explore');
  var barBtns = tb.btns;

  // Header: Search input + live 5 TB Drive Storage Gauge
  var head = el('div', 'ex-head');
  var searchWrap = el('div', 'ex-search-wrap');
  var searchField = UI.field({ placeholder: 'Search Seerr for movies & TV shows to add…' });
  searchField.classList.add('ex-field');
  var clearBtn = UI.button({ text: 'Clear' });
  clearBtn.classList.add('ex-clear');
  clearBtn.style.display = 'none';
  searchWrap.appendChild(searchField);
  searchWrap.appendChild(clearBtn);

  var gauge = Seerr.buildStorageBar();
  head.appendChild(searchWrap);
  head.appendChild(gauge);
  page.appendChild(head);

  var emptyEl = el('div', 'ex-empty');
  emptyEl.style.display = 'none';
  page.appendChild(emptyEl);

  var rows = []; // [{ id, row, hidden, top }]
  var focus = { zone: 'search', bar: 0, search: 0, row: 0 };
  var scrollY = 0;
  var dead = false;
  var searchGen = 0;

  // Pre-seed bar index to 'explore'
  barBtns.forEach(function (b, i) { if (b.act === 'explore') focus.bar = i; });

  function addShelf(id, title) {
    var r = new SeerrRow({ title: title, items: [] });
    var rec = { id: id, row: r, hidden: true, top: 0 };
    r.el.style.display = 'none';
    rows.push(rec);
    page.appendChild(r.el);
    return rec;
  }

  var searchRec = addShelf('search', 'Search results');
  var moviesRec = addShelf('movies', 'Popular movies');
  var tvRec = addShelf('tv', 'Popular TV shows');
  var trendRec = addShelf('trending', 'Trending now');
  var actionRec = addShelf('action', 'Action & adventure movies');
  var scifiRec = addShelf('scifi', 'Sci-Fi movies');
  var comedyRec = addShelf('comedy', 'Comedy movies');
  var thrillerRec = addShelf('thriller', 'Thrillers');
  var dramaTvRec = addShelf('drama_tv', 'Drama TV shows');
  var scifiTvRec = addShelf('scifi_tv', 'Sci-Fi & fantasy series');
  var upRec = addShelf('upcoming', 'Coming soon');
  var reqRec = addShelf('requests', 'Recent requests');

  function visibleRows() {
    return rows.filter(function (r) { return !r.hidden; });
  }

  function relayout() {
    var y = START_Y;
    rows.forEach(function (rec) {
      if (rec.hidden) {
        rec.row.el.style.display = 'none';
      } else {
        rec.row.el.style.display = '';
        rec.top = y;
        rec.row.el.style.top = y + 'px';
        y += ROW_H;
      }
    });
    var vis = visibleRows();
    if (focus.row >= vis.length) focus.row = Math.max(0, vis.length - 1);
    updateScroll();
    paintFocus();
  }

  function updateScroll() {
    if (focus.zone === 'bar' || focus.zone === 'search' || focus.row === 0) {
      scrollY = 0;
    } else {
      var vis = visibleRows();
      var cur = vis[focus.row];
      if (!cur) { scrollY = 0; }
      else {
        scrollY = Math.max(0, cur.top - FIXED_Y);
      }
    }
    page.style.transform = 'translate3d(0,' + (-scrollY) + 'px,0)';
    page.style.webkitTransform = 'translate3d(0,' + (-scrollY) + 'px,0)';
    bar.classList.toggle('solid', scrollY > 10);
  }

  function paintFocus() {
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', focus.zone === 'bar' && i === focus.bar); });
    searchField.classList.toggle('f', focus.zone === 'search' && focus.search === 0);
    clearBtn.classList.toggle('f', focus.zone === 'search' && focus.search === 1);
    var vis = visibleRows();
    vis.forEach(function (rec, i) {
      rec.row.setFocused(focus.zone === 'row' && i === focus.row);
    });
  }

  function loadAll() {
    gauge.refresh(true);
    App.busy(true);
    Seerr.init().then(function (ok) {
      if (dead) return;
      if (!ok) {
        App.busy(false);
        emptyEl.textContent = 'Seerr is not connected yet. Check your Jellyfin DisplayPreferences or Seerr settings.';
        emptyEl.style.display = '';
        return;
      }
      emptyEl.style.display = 'none';
      var loads = [
        Seerr.movies().then(function (list) { setShelf(moviesRec, list); }, function () {}),
        Seerr.tv().then(function (list) { setShelf(tvRec, list); }, function () {}),
        Seerr.trending().then(function (list) { setShelf(trendRec, list); }, function () {}),
        Seerr.upcoming().then(function (list) { setShelf(upRec, list); }, function () {}),
        Seerr.requests().then(function (list) { setShelf(reqRec, list); }, function () {})
      ];
      Promise.all(loads).then(function () {
        App.busy(false);
        if (dead) return;
        var vis = visibleRows();
        if (!vis.length) {
          emptyEl.textContent = "Couldn't load titles from Seerr (" + Seerr.deriveUrl() + ').';
          emptyEl.style.display = '';
        } else if (focus.zone === 'search' && !searchField.input.value.trim()) {
          focus.zone = 'row';
          focus.row = 0;
          relayout();
        }
        // Background-load extra genre shelves so initial paint stays instant
        Seerr.movieGenre(28).then(function (list) { setShelf(actionRec, list); }, function () {});
        Seerr.movieGenre(878).then(function (list) { setShelf(scifiRec, list); }, function () {});
        Seerr.movieGenre(35).then(function (list) { setShelf(comedyRec, list); }, function () {});
        Seerr.movieGenre(53).then(function (list) { setShelf(thrillerRec, list); }, function () {});
        Seerr.tvGenre(18).then(function (list) { setShelf(dramaTvRec, list); }, function () {});
        Seerr.tvGenre(10765).then(function (list) { setShelf(scifiTvRec, list); }, function () {});
      });
    });
  }

  function setShelf(rec, list) {
    if (dead) return;
    rec.row.setItems(list || []);
    rec.hidden = !(list && list.length);
    relayout();
  }

  function runSearch(q) {
    q = String(q || '').trim();
    clearBtn.style.display = q ? '' : 'none';
    if (!q) {
      searchRec.hidden = true;
      searchRec.row.setItems([]);
      focus.search = 0;
      relayout();
      return;
    }
    var my = ++searchGen;
    App.busy(true);
    Seerr.search(q).then(function (list) {
      App.busy(false);
      if (dead || my !== searchGen) return;
      searchRec.row.titleEl.textContent = 'Results for "' + q + '"';
      setShelf(searchRec, list);
      if (list.length) {
        focus.zone = 'row';
        focus.row = 0;
        updateScroll();
        paintFocus();
      } else {
        App.toast('No results for "' + q + '"', 2400);
      }
    }, function (err) {
      App.busy(false);
      if (dead || my !== searchGen) return;
      App.toast((err && err.message) || 'Search failed.', 3000);
    });
  }

  function openSelected() {
    var vis = visibleRows();
    var rec = vis[focus.row];
    if (!rec) return;
    var it = rec.row.current();
    var idx = rec.row.index;
    if (!it) return;
    Seerr.openModal(it, {
      onRequested: function () {
        rec.row.refreshBadge(idx);
        gauge.refresh(true);
        Seerr.requests().then(function (list) { setShelf(reqRec, list); }, function () {});
      }
    });
  }

  me.onShow = function () {
    loadAll();
    paintFocus();
  };

  me.onResume = function () {
    gauge.refresh(false);
    paintFocus();
  };

  me.onInputDone = function (input, cancelled) {
    if (!cancelled) runSearch(input.value);
    paintFocus();
  };

  me.onKey = function (code) {
    var vis = visibleRows();
    if (focus.zone === 'bar') {
      if (code === Keys.LEFT) focus.bar = Math.max(0, focus.bar - 1);
      else if (code === Keys.RIGHT) focus.bar = Math.min(barBtns.length - 1, focus.bar + 1);
      else if (code === Keys.DOWN) { focus.zone = 'search'; focus.search = 0; updateScroll(); }
      else if (code === Keys.ENTER) { TopBar.go(barBtns[focus.bar].act, 'explore'); return true; }
      else return false;
      paintFocus();
      return true;
    }

    if (focus.zone === 'search') {
      var hasClear = clearBtn.style.display !== 'none';
      if (code === Keys.UP) { focus.zone = 'bar'; updateScroll(); }
      else if (code === Keys.DOWN && vis.length) { focus.zone = 'row'; focus.row = 0; updateScroll(); }
      else if (code === Keys.RIGHT && hasClear) { focus.search = 1; }
      else if (code === Keys.LEFT) { focus.search = 0; }
      else if (code === Keys.ENTER) {
        if (focus.search === 0) App.focusInput(searchField.input);
        else { searchField.input.value = ''; runSearch(''); }
        return true;
      } else return false;
      paintFocus();
      return true;
    }

    if (focus.zone === 'row') {
      var cur = vis[focus.row];
      if (!cur) return false;
      if (code === Keys.LEFT) { cur.row.move(-1); return true; }
      if (code === Keys.RIGHT) { cur.row.move(1); return true; }
      if (code === Keys.UP) {
        if (focus.row > 0) { focus.row--; updateScroll(); paintFocus(); return true; }
        focus.zone = 'search'; focus.search = 0; updateScroll(); paintFocus(); return true;
      }
      if (code === Keys.DOWN) {
        if (focus.row < vis.length - 1) { focus.row++; updateScroll(); paintFocus(); return true; }
        return true;
      }
      if (code === Keys.ENTER) { openSelected(); return true; }
      if (code === Keys.BACK) {
        if (scrollY > 0) { focus.zone = 'search'; focus.search = 0; updateScroll(); paintFocus(); return true; }
        return false;
      }
    }
    return false;
  };

  me.destroy = function () {
    dead = true;
    clearInterval(tb.timer);
  };

  return me;
};

/* ---- Post-Watch Recommendations Screen ----
 * Shown after a movie or the last episode of a series finishes playing. Pulls similar titles
 * from Seerr/TMDB (including titles not yet in the library) for 1-click Request & Add. */
App.screens.postwatch = function (params) {
  var screen = el('div', 'screen postwatch');
  var me = { el: screen };
  var titleText = params.title || 'that title';
  var mediaType = params.mediaType === 'tv' ? 'tv' : 'movie';
  var tmdbId = params.tmdbId;

  var bg = el('div', 'pw-bg');
  if (params.backdrop) {
    var bImg = el('img');
    bImg.onload = function () { bImg.className = 'ld'; };
    bImg.src = params.backdrop;
    bg.appendChild(bImg);
  }
  screen.appendChild(bg);
  screen.appendChild(el('div', 'pw-scrim'));

  var wrap = el('div', 'pw-wrap');
  var topRow = el('div', 'pw-top');
  var headLeft = el('div', 'pw-head-l');
  headLeft.appendChild(el('div', 'pw-kicker', 'UP NEXT · DISCOVER SIMILAR'));
  headLeft.appendChild(el('div', 'pw-title', 'Because you watched ' + titleText));
  headLeft.appendChild(el('div', 'pw-sub', 'Press OK on any title to watch if in your library, or 1-click Request & Add via Seerr.'));
  var gauge = Seerr.buildStorageBar();
  topRow.appendChild(headLeft);
  topRow.appendChild(gauge);
  wrap.appendChild(topRow);

  var shelf = new SeerrRow({ title: 'Similar movies & shows', items: [] });
  shelf.el.classList.add('pw-shelf');
  wrap.appendChild(shelf.el);

  var foot = el('div', 'pw-foot');
  var backBtn = UI.button({ text: 'Done — Back to Admit One' });
  var exploreBtn = UI.button({ text: 'Open Explore' });
  foot.appendChild(backBtn);
  foot.appendChild(exploreBtn);
  wrap.appendChild(foot);
  screen.appendChild(wrap);

  var zone = 'row';   // 'row' | 'foot'
  var footIdx = 0;
  var dead = false;

  function paintFocus() {
    shelf.setFocused(zone === 'row' && shelf.items.length > 0);
    backBtn.classList.toggle('f', zone === 'foot' && footIdx === 0);
    exploreBtn.classList.toggle('f', zone === 'foot' && footIdx === 1);
  }

  me.onShow = function () {
    gauge.refresh(true);
    App.busy(true);
    Seerr.recommendations(mediaType, tmdbId).then(function (list) {
      App.busy(false);
      if (dead) return;
      // Put not-yet-in-library titles first, or keep TMDB relevance order
      shelf.setItems(list || []);
      if (!list || !list.length) {
        shelf.titleEl.textContent = 'No similar suggestions found for this title.';
        zone = 'foot';
      } else {
        shelf.titleEl.textContent = mediaType === 'tv' ? 'Similar shows to watch or request' : 'Similar films to watch or request';
        zone = 'row';
      }
      paintFocus();
    }, function () {
      App.busy(false);
      if (dead) return;
      shelf.titleEl.textContent = "Couldn't reach Seerr for suggestions right now.";
      zone = 'foot';
      paintFocus();
    });
  };

  me.onKey = function (code) {
    if (zone === 'row' && shelf.items.length) {
      if (code === Keys.LEFT) { shelf.move(-1); return true; }
      if (code === Keys.RIGHT) { shelf.move(1); return true; }
      if (code === Keys.DOWN) { zone = 'foot'; paintFocus(); return true; }
      if (code === Keys.ENTER) {
        var it = shelf.current();
        var idx = shelf.index;
        if (it) {
          Seerr.openModal(it, {
            onRequested: function () {
              shelf.refreshBadge(idx);
              gauge.refresh(true);
            }
          });
        }
        return true;
      }
    } else if (zone === 'foot') {
      if (code === Keys.UP && shelf.items.length) { zone = 'row'; paintFocus(); return true; }
      if (code === Keys.LEFT) { footIdx = 0; paintFocus(); return true; }
      if (code === Keys.RIGHT) { footIdx = 1; paintFocus(); return true; }
      if (code === Keys.ENTER) {
        if (footIdx === 0) App.pop();
        else { App.pop(); App.push('explore'); }
        return true;
      }
    }
    return false;
  };

  me.destroy = function () { dead = true; };
  return me;
};
