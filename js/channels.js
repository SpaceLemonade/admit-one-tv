/* Live Simulated Channels: each genre acts like a 24/7 broadcast TV channel synced to wall-clock
 * time. Provides three pieces used by js/roulette.js (and evening.js on sign-out):
 *   - LiveGuide: deterministic daily schedule (channel name + date) mapping clock time to On Air Now
 *   - ChannelSession: playback queue, carry-on resume, and channel-surfing Next/Previous state
 *   - ChannelsView: 3-column live guide grid with progress bars, remaining time, and Up Next */

var LiveGuide = (function () {
  var cache = {}; // channelKey -> { day, items }

  function dayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul ? Math.imul(h, 16777619) : ((h * 16777619) | 0);
    }
    return h >>> 0;
  }

  function seededShuffle(arr, seed) {
    var out = arr.slice();
    var s = seed >>> 0;
    for (var i = out.length - 1; i > 0; i--) {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul ? Math.imul(s ^ (s >>> 15), 1 | s) : (((s ^ (s >>> 15)) * (1 | s)) | 0);
      t = (t + (Math.imul ? Math.imul(t ^ (t >>> 7), 61 | t) : (((t ^ (t >>> 7)) * (61 | t)) | 0))) ^ t;
      var r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      var j = Math.floor(r * (i + 1));
      var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  function formatLeft(sec) {
    var m = Math.max(1, Math.ceil(sec / 60));
    if (m >= 60) {
      var h = Math.floor(m / 60), rem = m % 60;
      return rem ? (h + 'h ' + rem + 'm left') : (h + 'h left');
    }
    return m + 'm left';
  }

  function formatClock(dateObj) {
    var h = dateObj.getHours(), m = dateObj.getMinutes();
    var ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }

  function channelKey(genre) {
    return (genre.id || genre.name || 'ch') + '|' + dayKey();
  }

  /* Fetch & cache today's deterministic broadcast lineup for a genre channel */
  function loadLineup(genre) {
    var key = channelKey(genre);
    if (cache[key]) return Promise.resolve(cache[key]);
    var q = Roul.genreQuery(genre, {
      limit: 120,
      sortBy: 'SortName',
      sortOrder: 'Ascending',
      fields: 'RunTimeTicks,ProductionYear,OfficialRating',
      imageTypeLimit: 1,
      enableImageTypes: 'Primary,Backdrop,Thumb',
      enableUserData: false,
      enableTotalRecordCount: false
    }, 'Movie');
    return Api.items(q).then(function (r) {
      var list = Roul.itemsOf(r).filter(function (it) {
        return it.Type === 'Movie' && it.RunTimeTicks && it.RunTimeTicks > 6000000000;
      });
      if (!list.length) return [];
      var ordered = seededShuffle(list, hashStr(key));
      cache[key] = ordered;
      return ordered;
    });
  }

  /* Compute what is ON AIR right now on a lineup */
  function onAir(lineup) {
    if (!lineup || !lineup.length) return null;
    var totalSec = 0;
    var durs = lineup.map(function (it) {
      var s = Math.max(60, Math.round(it.RunTimeTicks / 10000000));
      totalSec += s;
      return s;
    });
    if (totalSec <= 0) return null;
    var now = new Date();
    var secOfDay = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    var cursor = secOfDay % totalSec;
    var idx = 0;
    while (idx < lineup.length - 1 && cursor >= durs[idx]) {
      cursor -= durs[idx];
      idx++;
    }
    var cur = lineup[idx];
    var dur = durs[idx];
    var rem = Math.max(0, dur - cursor);
    var nextIdx = (idx + 1) % lineup.length;
    var nextStart = new Date(now.getTime() + rem * 1000);
    return {
      index: idx,
      item: cur,
      offsetSec: cursor,
      offsetTicks: cursor * 10000000,
      durationSec: dur,
      remainingSec: rem,
      leftText: formatLeft(rem),
      pct: Math.min(100, Math.max(0, (cursor / dur) * 100)),
      nextItem: lineup[nextIdx],
      nextAtText: formatClock(nextStart),
      lineup: lineup
    };
  }

  return {
    loadLineup: loadLineup,
    onAir: onAir,
    formatLeft: formatLeft
  };
})();

var ChannelSession = (function () {
  var TRIES = 10, MAX_EPISODES = 3;
  var s = null;

  function reset() {
    s = { genre: null, order: [], at: 0, steps: [], pos: -1, active: false, ended: false, last: null, run: 0, fetching: null, note: '' };
  }
  reset();

  /* Fallback draw for non-movie genres (shows only) */
  function draw(genre) {
    var q = Roul.genreQuery(genre, { limit: 300, enableImages: false, enableTotalRecordCount: false, fields: '' }, 'Movie,Series');
    return Api.items(q).then(function (r) {
      var unwatched = [], watched = [];
      Roul.itemsOf(r).forEach(function (it) {
        if (it.Type !== 'Movie' && it.Type !== 'Series') return;
        var e = { id: it.Id, type: it.Type, name: it.Name || '' };
        if (it.UserData && it.UserData.Played) watched.push(e); else unwatched.push(e);
      });
      return Roul.shuffle(unwatched).concat(Roul.shuffle(watched));
    });
  }

  function epLabel(ep) { return [ep.SeriesName, Fmt.episodeNo(ep)].filter(Boolean).join(Fmt.SEP) || ep.Name || ''; }

  function blockFor(title) {
    if (title.type === 'Movie') {
      return Promise.resolve([{ itemId: title.id, startTicks: 0, bumper: false, titleId: title.id, label: title.name }]);
    }
    var eps = Api.get('/Shows/' + title.id + '/Episodes', { query: { fields: 'RunTimeTicks' } });
    var next = Api.items({ seriesId: title.id, limit: 1, enableTotalRecordCount: false }, '/Shows/NextUp').catch(function () { return null; });
    return Promise.all([eps, next]).then(function (a) {
      var list = Roul.itemsOf(a[0]);
      if (!list.length) return [];
      var nu = Roul.itemsOf(a[1])[0];
      var from = 0;
      if (nu) list.forEach(function (e, i) { if (e.Id === nu.Id) from = i; });
      var count = 1 + Math.floor(Math.random() * MAX_EPISODES);
      return list.slice(from, from + count).map(function (ep) {
        return { itemId: ep.Id, startTicks: ep.UserData && ep.UserData.PlaybackPositionTicks || 0, bumper: false, titleId: title.id, label: epLabel(ep) };
      });
    });
  }

  function nextBlock(genre) {
    var tries = 0, netFail = false;
    var step = function () {
      if (tries++ >= TRIES) return { steps: [], error: netFail };
      var ready = s.at < s.order.length ? Promise.resolve() : draw(genre).then(function (o) { s.order = o; s.at = 0; });
      return ready.then(function () {
        if (!s.order.length) return { steps: [], error: netFail };
        var title = s.order[s.at++];
        return blockFor(title).then(function (steps) { return steps.length ? { steps: steps, error: false } : step(); },
          function () { netFail = true; return step(); });
      }, function () { netFail = true; return { steps: [], error: true }; });
    };
    return step();
  }

  function fetchBlock() {
    if (s.fetching) return s.fetching;
    var my = s.run, genre = s.genre;
    s.fetching = nextBlock(genre).then(function (r) {
      if (my !== s.run) return null;
      s.fetching = null;
      if (r.steps.length) s.steps = s.steps.concat(r.steps);
      else { s.ended = true; if (r.error && s.pos >= 0) s.note = 'lost'; }
      return r;
    });
    return s.fetching;
  }

  function handOut(i, noBumper) {
    s.pos = i;
    var st = s.steps[i];
    s.last = { id: st.itemId, title: st.label };
    if (s.pos >= s.steps.length - 1 && !s.ended) fetchBlock();
    if (!noBumper || !st.bumper) return st;
    return { itemId: st.itemId, startTicks: 0, bumper: false, titleId: st.titleId, label: st.label };
  }

  function titleStart(fromIndex, dir) {
    var cur = s.steps[s.pos] && s.steps[s.pos].titleId;
    var i = fromIndex;
    if (dir > 0) {
      while (i < s.steps.length && s.steps[i].titleId === cur) i++;
      return i < s.steps.length ? i : -1;
    }
    while (i >= 0 && s.steps[i].titleId === cur) i--;
    if (i < 0) return -1;
    var prev = s.steps[i].titleId;
    while (i > 0 && s.steps[i - 1].titleId === prev) i--;
    return i;
  }

  var api = {
    reset: reset,
    genre: function () { return s.genre; },
    last: function () { return s.last; },
    active: function () { return s.active; },
    takeNote: function () { var n = s.note; s.note = ''; return n; },

    /* Tune in live: starts the currently airing film at its exact live broadcast timestamp,
     * followed seamlessly by the rest of today's scheduled lineup. */
    beginLive: function (genre, air) {
      var keepRun = s.run + 1;
      reset();
      s.run = keepRun;
      s.genre = genre;
      s.active = true;
      var lineup = air.lineup;
      var n = lineup.length;
      s.steps = [];
      for (var k = 0; k < Math.min(n, 24); k++) {
        var it = lineup[(air.index + k) % n];
        s.steps.push({
          itemId: it.Id,
          startTicks: k === 0 ? air.offsetTicks : 0,
          bumper: false,
          titleId: it.Id,
          label: it.Name || ''
        });
      }
      return Promise.resolve(handOut(0));
    },

    begin: function (genre) {
      var keepRun = s.run + 1;
      reset();
      s.run = keepRun;
      s.genre = genre;
      s.active = true;
      var my = s.run;
      return fetchBlock().then(function (r) {
        if (my !== s.run) return null;
        if (!s.steps.length) { s.active = false; s.ended = false; throw { kind: r && r.error ? 'network' : 'nothing' }; }
        return handOut(0);
      });
    },

    carryOn: function () {
      var last = s.last;
      if (!last || !s.genre) return Promise.resolve(null);
      s.run++;
      s.active = true; s.ended = false; s.fetching = null; s.steps = []; s.pos = -1; s.note = '';
      var my = s.run;
      return Api.get('/Items/' + last.id).then(function (it) {
        if (my !== s.run) return null;
        s.steps = [{ itemId: it.Id, startTicks: it.UserData && it.UserData.PlaybackPositionTicks || 0, bumper: false,
          titleId: it.Type === 'Episode' ? it.SeriesId : it.Id, label: it.Type === 'Episode' ? epLabel(it) : it.Name }];
        return handOut(0);
      }, function () { s.active = false; throw { kind: 'network' }; });
    },

    next: function () {
      if (!s.active) return Promise.resolve(null);
      if (s.pos + 1 < s.steps.length) return Promise.resolve(handOut(s.pos + 1));
      if (s.ended) { s.active = false; return Promise.resolve(null); }
      var my = s.run;
      return fetchBlock().then(function () {
        if (my !== s.run || !s.active) return null;
        if (s.pos + 1 < s.steps.length) return handOut(s.pos + 1);
        s.active = false;
        return null;
      });
    },
    skip: function () {
      if (!s.active) return Promise.resolve(null);
      var i = titleStart(s.pos + 1, 1);
      if (i >= 0) return Promise.resolve(handOut(i));
      if (s.ended) return Promise.resolve(null);
      var my = s.run;
      return fetchBlock().then(function () {
        if (my !== s.run || !s.active) return null;
        var j = titleStart(s.pos + 1, 1);
        return j >= 0 ? handOut(j) : null;
      });
    },
    back: function () {
      if (!s.active) return Promise.resolve(null);
      var i = titleStart(s.pos - 1, -1);
      return Promise.resolve(i >= 0 ? handOut(i, true) : null);
    },
    canBack: function () { return s.active && titleStart(s.pos - 1, -1) >= 0; },

    leave: function () {
      s.active = false;
      s.fetching = null;
      s.run++;
    }
  };
  return api;
})();

/* The Channels mode: simulated 24/7 Live TV guide — 3-column wide broadcast cards showing what's
 * ON AIR right now, live progress bar, time remaining, and Up Next. */
function ChannelsView(host, hooks) {
  var COLS = 3, TW = 588, TH = 344, LEFT = 96;
  var wrap = el('div', 'ch');
  var hint = el('div', 'ch-hint');
  var lastRow = el('div', 'ch-last');
  var lastText = el('span', 'ch-lt');
  var carryBtn = UI.button({ text: 'Carry on watching' });
  carryBtn.classList.add('rb', 'ch-carry');
  lastRow.appendChild(lastText);
  lastRow.appendChild(carryBtn);
  var view = el('div', 'ch-view');
  var gridEl = el('div', 'ch-grid');
  view.appendChild(gridEl);
  var msg = el('div', 'ch-msg');
  [hint, lastRow, view, msg].forEach(function (n) { wrap.appendChild(n); });
  host.appendChild(wrap);

  var HINT = 'On air now — pick any channel to tune in live.';
  var genres = null, tiles = [], gi = 0, zone = 'grid', focused = false;
  var playing = false, alive = true, shown = false, loadingGenres = false;
  var schedQueue = [], schedBusy = 0, schedDone = {};
  var tickTimer = null;

  function hasLast() { return !!(ChannelSession.last() && ChannelSession.genre() && !ChannelSession.active()); }

  function updateLast() {
    var on = hasLast();
    lastRow.style.display = on ? '' : 'none';
    if (on) lastText.textContent = 'Last on ' + ChannelSession.genre().name + ': ' + ChannelSession.last().title;
    view.classList.toggle('low', on);
    if (!on && zone === 'carry') zone = 'grid';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function build() {
    gridEl.innerHTML = '';
    tiles = [];
    schedDone = {};
    schedQueue = [];
    genres.forEach(function (g, i) {
      var t = el('div', 'ch-tile ch-live');
      t.style.transform = 'translate3d(' + (LEFT + (i % COLS) * TW) + 'px,' + (Math.floor(i / COLS) * TH) + 'px,0)';
      t.style.webkitTransform = 'translate3d(' + (LEFT + (i % COLS) * TW) + 'px,' + (Math.floor(i / COLS) * TH) + 'px,0)';

      var art = el('div', 'ch-art');
      var img = el('img', 'ch-still');
      img.onload = function () { this.className = 'ch-still ld'; };
      art.appendChild(img);
      art.appendChild(el('div', 'ch-scrim'));

      var topBar = el('div', 'ch-top');
      topBar.appendChild(el('span', 'ch-num', 'CH ' + pad2(i + 1) + ' · ' + g.name.toUpperCase()));
      var livePill = el('span', 'ch-pill', '● LIVE');
      topBar.appendChild(livePill);
      art.appendChild(topBar);

      var info = el('div', 'ch-info');
      var nowEl = el('div', 'ch-now', 'Tuning…');
      var metaEl = el('div', 'ch-meta', '');
      var nextEl = el('div', 'ch-next', '');
      info.appendChild(nowEl);
      info.appendChild(metaEl);
      info.appendChild(nextEl);
      art.appendChild(info);

      var bar = el('div', 'ch-bar');
      var fill = el('div', 'ch-fill');
      bar.appendChild(fill);
      art.appendChild(bar);

      t.appendChild(art);
      gridEl.appendChild(t);
      tiles.push({ el: t, img: img, nowEl: nowEl, metaEl: metaEl, nextEl: nextEl, fill: fill, g: g, lineup: null, curId: '' });
    });
    gi = Math.min(gi, Math.max(0, tiles.length - 1));
  }

  function paintTileAir(t) {
    if (!t.lineup || !t.lineup.length) return;
    var air = LiveGuide.onAir(t.lineup);
    if (!air) return;
    t.nowEl.textContent = air.item.Name || 'On Air';
    var yr = air.item.ProductionYear ? (air.item.ProductionYear + '  ·  ') : '';
    t.metaEl.textContent = yr + air.leftText;
    if (air.nextItem && air.nextItem.Id !== air.item.Id) {
      t.nextEl.textContent = 'Up next ' + air.nextAtText + ' · ' + air.nextItem.Name;
    } else {
      t.nextEl.textContent = '';
    }
    t.fill.style.width = air.pct.toFixed(1) + '%';
    if (t.curId !== air.item.Id) {
      t.curId = air.item.Id;
      var pic = Api.img(air.item, 'wide', 560, 315) || Api.img(air.item, 'backdrop', 560, 315) || Api.img(air.item, 'poster', 560, 315);
      if (pic) {
        t.img.className = 'ch-still';
        t.img.src = pic;
      }
    }
  }

  function refreshAllVisible() {
    if (!alive || !shown) return;
    tiles.forEach(function (t) { if (t.lineup) paintTileAir(t); });
  }

  function wantSchedules() {
    var r = Math.floor(gi / COLS);
    for (var i = Math.max(0, (r - 1) * COLS); i < Math.min(tiles.length, (r + 3) * COLS); i++) {
      if (!schedDone[i]) { schedDone[i] = true; schedQueue.push(i); }
    }
    pumpSchedules();
  }

  function pumpSchedules() {
    while (alive && shown && schedBusy < 3 && schedQueue.length) {
      (function (i) {
        schedBusy++;
        var t = tiles[i];
        LiveGuide.loadLineup(t.g).then(function (lineup) {
          schedBusy--;
          if (!alive) return;
          t.lineup = lineup;
          if (lineup.length) {
            paintTileAir(t);
          } else {
            t.nowEl.textContent = t.g.name;
            t.metaEl.textContent = 'Series channel · Ready to play';
            t.nextEl.textContent = '';
            t.fill.style.width = '0%';
          }
          pumpSchedules();
        }, function () {
          schedBusy--;
          if (!alive) return;
          schedDone[i] = false;
          pumpSchedules();
        });
      })(schedQueue.shift());
    }
  }

  function scroll() {
    var r = zone === 'grid' ? Math.floor(gi / COLS) : 0;
    var y = -r * TH;
    gridEl.style.transform = 'translate3d(0,' + y + 'px,0)';
    gridEl.style.webkitTransform = 'translate3d(0,' + y + 'px,0)';
  }

  function paint(on) {
    if (on !== undefined) focused = on;
    carryBtn.classList.toggle('f', focused && zone === 'carry');
    tiles.forEach(function (t, i) { t.el.classList.toggle('f', focused && zone === 'grid' && i === gi); });
  }

  function loadGenres() {
    if (genres || loadingGenres) return;
    loadingGenres = true;
    msg.textContent = 'Tuning channels…';
    Roul.genres().then(function (list) {
      loadingGenres = false;
      if (!alive) return;
      genres = list;
      msg.textContent = list.length ? '' : 'No genres on this server, so no channels.';
      build();
      scroll();
      if (shown) wantSchedules();
      paint();
    }, function () {
      loadingGenres = false;
      if (alive) msg.textContent = "COULDN'T REACH THE LIBRARY";
    });
  }

  function start(promise) {
    playing = true;
    App.wait(promise).then(function (step) {
      if (!alive) return;
      if (!step) { playing = false; return; }
      hooks.play({
        itemId: step.itemId, startTicks: step.startTicks, bumper: step.bumper, title: step.label,
        queue: { next: ChannelSession.next, skip: ChannelSession.skip, back: ChannelSession.back, canBack: ChannelSession.canBack }
      });
    }, function (err) {
      playing = false;
      if (!alive) return;
      hint.textContent = err && err.kind === 'nothing' ? 'Nothing to play on this channel.' : "COULDN'T REACH THE LIBRARY";
      updateLast();
      paint();
    });
  }

  function pick() {
    var t = tiles[gi];
    if (!t || playing || hooks.busy()) return;
    hint.textContent = HINT;
    if (t.lineup && t.lineup.length) {
      var air = LiveGuide.onAir(t.lineup);
      if (air) { start(ChannelSession.beginLive(t.g, air)); return; }
    }
    start(ChannelSession.begin(t.g));
  }

  return {
    show: function () {
      shown = true;
      wrap.style.display = '';
      hint.textContent = HINT;
      updateLast();
      loadGenres();
      if (genres) { scroll(); wantSchedules(); refreshAllVisible(); }
      clearInterval(tickTimer);
      tickTimer = setInterval(refreshAllVisible, 15000);
      paint();
    },
    hide: function () {
      shown = false;
      clearInterval(tickTimer);
      wrap.style.display = 'none';
    },
    focusable: function () { return hasLast() || tiles.length > 0; },
    enter: function () { zone = hasLast() ? 'carry' : 'grid'; scroll(); paint(true); },
    paint: paint,
    playing: function () { return playing; },
    back: function () {
      playing = false;
      var note = ChannelSession.takeNote();
      ChannelSession.leave();
      hint.textContent = note === 'lost' ? "The channel stopped: couldn't reach the library." : HINT;
      updateLast();
      refreshAllVisible();
      zone = hasLast() ? 'carry' : 'grid';
      scroll();
      paint(true);
    },
    onKey: function (code) {
      if (zone === 'carry') {
        if (code === Keys.UP) { paint(false); hooks.up(); return; }
        if (code === Keys.DOWN && tiles.length) { zone = 'grid'; gi = gi % COLS; }
        else if (code === Keys.ENTER) { if (!playing && !hooks.busy()) start(ChannelSession.carryOn()); return; }
      } else {
        var n = tiles.length;
        if (!n) { if (code === Keys.UP) { paint(false); hooks.up(); } return; }
        if (code === Keys.LEFT && gi % COLS > 0) gi--;
        else if (code === Keys.RIGHT && gi % COLS < COLS - 1 && gi < n - 1) gi++;
        else if (code === Keys.DOWN && Math.floor(gi / COLS) < Math.floor((n - 1) / COLS)) gi = Math.min(n - 1, gi + COLS);
        else if (code === Keys.UP) {
          if (gi >= COLS) gi -= COLS;
          else if (hasLast()) zone = 'carry';
          else { paint(false); hooks.up(); return; }
        } else if (code === Keys.ENTER) { pick(); return; }
        wantSchedules();
      }
      scroll();
      paint();
    },
    destroy: function () {
      alive = false;
      clearInterval(tickTimer);
      schedQueue = [];
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
  };
}
