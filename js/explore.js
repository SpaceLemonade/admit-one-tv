/* Explore ("Coming Attractions"): browse and search Seerr directly inside Admit One with a live
 * Media Drive storage gauge and 1-click movie/TV requesting. Also provides:
 *   - SeerrRow: reusable horizontal TMDB poster shelf with status pills (used by Explore, Detail,
 *     and Post-Watch Recommendations)
 *   - App.screens.postwatch: shown after finishing a movie or the last episode of a series, offering
 *     similar titles beyond your library with 1-click Request & Add. */

function paintSeerrBadge(badge, status) {
  var sm = Seerr.statusMeta(status);
  if (sm) {
    badge.textContent = sm.text;
    badge.className = 'scard-badge ' + sm.cls;
  } else {
    badge.textContent = '+ Request';
    badge.className = 'scard-badge st-add';
  }
}

function SeerrRow(opts) {
  var CARD_W = 184, CARD_GAP = 28, PITCH = CARD_W + CARD_GAP;
  var VIEW_W = 1728;
  this.title = opts.title || '';
  this.items = opts.items || [];
  this.index = 0;
  this.focused = false;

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
    paintSeerrBadge(badge, it.status);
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
  paintSeerrBadge(c._badge, it.status);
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

App.screens.explore = function (params) {
  params = params || {};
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

  // Header: Search input + live Media Drive Storage Gauge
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
  var focus = { zone: 'search', bar: 0, search: 0, row: 0, onb: 0 };
  var scrollY = 0;
  var dead = false;
  var searchGen = 0;
  var forceSetup = !!params.setup;
  var onb = null; // lazy-built onboarding card state when !Seerr.isConfigured() or params.setup
  var onbActive = false;

  if (forceSetup || !Seerr.isConfigured()) {
    head.style.display = 'none';
  }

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
    if (focus.zone === 'bar' || focus.zone === 'search' || focus.zone === 'onboarding' || focus.row === 0) {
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
    searchField.classList.toggle('f', !onbActive && focus.zone === 'search' && focus.search === 0);
    clearBtn.classList.toggle('f', !onbActive && focus.zone === 'search' && focus.search === 1);
    if (onb) {
      onb.items.forEach(function (node, i) {
        node.classList.toggle('f', onbActive && focus.zone === 'onboarding' && i === focus.onb);
      });
    }
    var vis = visibleRows();
    vis.forEach(function (rec, i) {
      rec.row.setFocused(!onbActive && focus.zone === 'row' && i === focus.row);
    });
  }

  function ensureOnboarding() {
    if (onb) return onb;
    var wrap = el('div', 'ex-onb-wrap');
    var card = el('div', 'ex-onb-card');
    wrap.appendChild(card);

    var oHead = el('div', 'onb-head');
    var titleWrap = el('div', 'onb-title-wrap');
    titleWrap.appendChild(el('div', 'onb-kicker', 'COMING ATTRACTIONS'));
    titleWrap.appendChild(el('div', 'onb-title', 'CONNECT SEERR / JELLYSEERR'));
    var pill = el('div', 'onb-pill probing');
    pill.appendChild(el('i', 'onb-dot'));
    var pillTxt = el('span', '', 'Checking default port…');
    pill.appendChild(pillTxt);
    oHead.appendChild(titleWrap);
    oHead.appendChild(pill);
    card.appendChild(oHead);

    card.appendChild(el('div', 'onb-sub', 'Browse trending movies & TV shows and request titles straight to your server. Synced to your Jellyfin profile across devices.'));

    var fields = el('div', 'onb-fields');
    fields.appendChild(el('div', 'onb-lbl', 'SEERR URL'));
    var urlField = UI.field({ placeholder: 'http://192.168.0.10:5055' });
    urlField.classList.add('onb-field');
    fields.appendChild(urlField);

    fields.appendChild(el('div', 'onb-lbl', 'SEERR API KEY'));
    var keyField = UI.field({ placeholder: 'Paste API key (Seerr → Settings → General)' });
    keyField.classList.add('onb-field');
    fields.appendChild(keyField);

    var jfUser = (Api.userName ? Api.userName() : (Api.state && Api.state.userName)) || 'Jellyfin';
    fields.appendChild(el('div', 'onb-lbl', 'OR JELLYFIN PASSWORD · ' + jfUser.toUpperCase()));
    var pwField = UI.field({ password: true, placeholder: 'Enter Jellyfin password to sign in automatically' });
    pwField.classList.add('onb-field');
    fields.appendChild(pwField);
    card.appendChild(fields);

    var msgEl = el('div', 'onb-msg');
    card.appendChild(msgEl);

    var actions = el('div', 'onb-actions');
    var connectBtn = UI.button({ text: 'Test & Connect' });
    connectBtn.classList.add('primary');
    var jfBtn = UI.button({ text: 'Sign in with Jellyfin' });
    var hideBtn = UI.button({ text: 'Hide Explore Tab' });
    hideBtn.classList.add('subtle');
    actions.appendChild(connectBtn);
    actions.appendChild(jfBtn);
    actions.appendChild(hideBtn);
    card.appendChild(actions);

    wrap.style.display = 'none';
    screen.appendChild(wrap);

    onb = {
      wrap: wrap,
      pill: pill,
      pillTxt: pillTxt,
      urlField: urlField,
      keyField: keyField,
      pwField: pwField,
      msgEl: msgEl,
      connectBtn: connectBtn,
      jfBtn: jfBtn,
      hideBtn: hideBtn,
      items: [urlField, keyField, pwField, connectBtn, jfBtn, hideBtn],
      probeGen: 0,
      busy: false
    };
    return onb;
  }

  function setOnbMsg(text, kind) {
    if (!onb) return;
    onb.msgEl.textContent = text || '';
    onb.msgEl.className = 'onb-msg' + (kind ? ' ' + kind : '');
  }

  function runProbe(rawUrl, isDefault) {
    var o = ensureOnboarding();
    var myProbe = ++o.probeGen;
    var target = Seerr.normalizeUrl ? Seerr.normalizeUrl(rawUrl || Seerr.deriveUrl()) : (rawUrl || Seerr.deriveUrl());
    o.pill.className = 'onb-pill probing';
    o.pillTxt.textContent = target ? ('Checking ' + target + '…') : 'Checking default port…';
    Seerr.probe(target, function (res) {
      if (dead || !onb || myProbe !== o.probeGen) return;
      if (res && res.ok) {
        o.pill.className = 'onb-pill ok';
        o.pillTxt.textContent = 'Detected Seerr' + (res.version ? ' v' + res.version : '') + ' at ' + res.url;
        if (res.url && !o.urlField.input.value) o.urlField.input.value = res.url;
      } else {
        o.pill.className = 'onb-pill warn';
        o.pillTxt.textContent = isDefault
          ? 'Not detected on default port — enter URL below'
          : ('Not detected at ' + ((res && res.url) || target || 'that URL') + ' — check URL below');
      }
    });
  }

  function showOnboarding() {
    var o = ensureOnboarding();
    onbActive = true;
    head.style.display = 'none';
    emptyEl.style.display = 'none';
    o.wrap.style.display = '';
    scrollY = 0;
    page.style.transform = 'translate3d(0,0,0)';
    page.style.webkitTransform = 'translate3d(0,0,0)';
    bar.classList.remove('solid');
    var derived = Seerr.deriveUrl();
    if (!o.urlField.input.value && derived) o.urlField.input.value = derived;
    setOnbMsg('', '');
    focus.zone = 'onboarding';
    focus.onb = 0;
    paintFocus();
    runProbe(o.urlField.input.value || derived, true);
  }

  function hideOnboarding() {
    onbActive = false;
    if (onb) onb.wrap.style.display = 'none';
    head.style.display = '';
  }

  function finishOnboardingConnect() {
    forceSetup = false;
    hideOnboarding();
    focus.zone = 'search';
    focus.search = 0;
    loadAll();
  }

  function doTestAndConnect() {
    if (!onb || onb.busy) return;
    var url = onb.urlField.input.value;
    var key = onb.keyField.input.value;
    if (!String(url || '').replace(/^\s+|\s+$/g, '')) {
      setOnbMsg('Enter a Seerr / Jellyseerr URL first.', 'err');
      focus.onb = 0;
      paintFocus();
      return;
    }
    if (!String(key || '').replace(/^\s+|\s+$/g, '')) {
      setOnbMsg('Enter your Seerr API key (or sign in with Jellyfin below).', 'err');
      focus.onb = 1;
      paintFocus();
      return;
    }
    onb.busy = true;
    UI.setLabel(onb.connectBtn, 'Connecting…');
    setOnbMsg('Testing connection and saving to Jellyfin…', 'info');
    App.busy(true);
    Seerr.testAndSave(url, key, function (err) {
      if (dead) return;
      onb.busy = false;
      App.busy(false);
      UI.setLabel(onb.connectBtn, 'Test & Connect');
      if (err) {
        setOnbMsg((err && err.message) || 'Could not connect to Seerr.', 'err');
        paintFocus();
        return;
      }
      App.toast('Connected to Seerr!', 2800);
      finishOnboardingConnect();
    });
  }

  function doSignInWithJellyfin() {
    if (!onb || onb.busy) return;
    var url = onb.urlField.input.value;
    var pw = onb.pwField.input.value;
    if (!String(url || '').replace(/^\s+|\s+$/g, '')) {
      setOnbMsg('Enter a Seerr / Jellyseerr URL first.', 'err');
      focus.onb = 0;
      paintFocus();
      return;
    }
    if (!pw) {
      setOnbMsg('Enter your Jellyfin password above, then select Sign in with Jellyfin.', 'err');
      focus.onb = 2;
      paintFocus();
      return;
    }
    onb.busy = true;
    UI.setLabel(onb.jfBtn, 'Signing in…');
    setOnbMsg('Signing in with Jellyfin…', 'info');
    App.busy(true);
    Seerr.signInWithJellyfin(url, pw, function (err) {
      if (dead) return;
      onb.busy = false;
      App.busy(false);
      UI.setLabel(onb.jfBtn, 'Sign in with Jellyfin');
      if (err) {
        setOnbMsg((err && err.message) || 'Jellyfin sign-in failed — enter your Seerr API key instead.', 'err');
        paintFocus();
        return;
      }
      onb.pwField.input.value = '';
      App.toast('Connected to Seerr!', 2800);
      finishOnboardingConnect();
    });
  }

  function doHideExplore() {
    if (!onb || onb.busy) return;
    Seerr.setShowExplore(false, function () {});
    App.toast('Explore tab hidden — re-enable anytime in Settings → Integrations.', 3600);
    App.pop();
  }

  function loadAll() {
    if (forceSetup) {
      App.busy(false);
      showOnboarding();
      return;
    }
    App.busy(true);
    Seerr.init().then(function (ok) {
      if (dead) return;
      if (!ok) {
        App.busy(false);
        showOnboarding();
        return;
      }
      hideOnboarding();
      gauge.refresh(true);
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
    if (!onbActive) gauge.refresh(false);
    paintFocus();
  };

  me.onInputDone = function (input, cancelled) {
    if (onbActive && onb) {
      if (!cancelled) {
        setOnbMsg('', '');
        if (input === onb.urlField.input) {
          runProbe(input.value, false);
          focus.onb = 1;
        } else if (input === onb.keyField.input) {
          focus.onb = String(input.value || '').replace(/^\s+|\s+$/g, '') ? 3 : 2;
        } else if (input === onb.pwField.input) {
          focus.onb = input.value ? 4 : 3;
        }
      }
      paintFocus();
      return;
    }
    if (!cancelled) runSearch(input.value);
    paintFocus();
  };

  me.onKey = function (code) {
    var vis = visibleRows();
    if (focus.zone === 'bar') {
      if (code === Keys.LEFT) focus.bar = Math.max(0, focus.bar - 1);
      else if (code === Keys.RIGHT) focus.bar = Math.min(barBtns.length - 1, focus.bar + 1);
      else if (code === Keys.DOWN) {
        if (onbActive) { focus.zone = 'onboarding'; focus.onb = 0; }
        else { focus.zone = 'search'; focus.search = 0; updateScroll(); }
      }
      else if (code === Keys.ENTER) { TopBar.go(barBtns[focus.bar].act, 'explore'); return true; }
      else return false;
      paintFocus();
      return true;
    }

    if (focus.zone === 'onboarding' && onbActive && onb) {
      if (code === Keys.UP) {
        if (focus.onb === 0) { focus.zone = 'bar'; }
        else if (focus.onb >= 3) { focus.onb = 2; }
        else { focus.onb--; }
      } else if (code === Keys.DOWN) {
        if (focus.onb < 2) { focus.onb++; }
        else if (focus.onb === 2) { focus.onb = 3; }
      } else if (code === Keys.LEFT) {
        if (focus.onb === 4 || focus.onb === 5) focus.onb--;
      } else if (code === Keys.RIGHT) {
        if (focus.onb === 3 || focus.onb === 4) focus.onb++;
      } else if (code === Keys.ENTER) {
        if (onb.busy) return true;
        if (focus.onb === 0) App.focusInput(onb.urlField.input);
        else if (focus.onb === 1) App.focusInput(onb.keyField.input);
        else if (focus.onb === 2) App.focusInput(onb.pwField.input);
        else if (focus.onb === 3) doTestAndConnect();
        else if (focus.onb === 4) doSignInWithJellyfin();
        else if (focus.onb === 5) doHideExplore();
        return true;
      } else if (code === Keys.BACK) {
        return false;
      } else {
        return false;
      }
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
      // Keep TMDB recommendation relevance order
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
