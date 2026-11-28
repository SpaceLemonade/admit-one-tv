/* Channels (rules: "Channels"): each genre is a channel. Picking one plays its films and shows back to
 * back, without coming back to the menu, until Back. ChannelSession holds the channel's order and the
 * steps handed to the player (its `queue` hook, js/player.js); it lives while the app runs, so "Last on"
 * survives leaving Roulette. ChannelsView is the Channels mode of the Roulette page. */
var ChannelSession = (function () {
  var TRIES = 10, MAX_EPISODES = 3;
  var s = null;

  function reset() {
    s = { genre: null, order: [], at: 0, steps: [], pos: -1, active: false, ended: false, last: null, run: 0, fetching: null, note: '' };
  }
  reset();

  /* the genre's films and shows (300 at most): unwatched shuffled, then watched shuffled */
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

  /* a title's steps: a film from the start with the bumper; a show one to three episodes from its
   * next up (else its first), no bumper. Rejects on a network failure; [] when it has nothing. */
  function blockFor(title) {
    if (title.type === 'Movie') {
      return Promise.resolve([{ itemId: title.id, startTicks: 0, bumper: true, titleId: title.id, label: title.name }]);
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

  /* the next title's steps: walk the order (drawn again, fresh, when it runs out); a title with nothing
   * to play is passed over, ten at most. Resolves { steps, error } */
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

  /* fetch the next block onto the end of the queue (once at a time); an empty one ends the channel
   * after what is playing */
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

  /* play steps[i]: remember it for "Last on", and when it is the last queued fetch the next block */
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

    /* a channel starts: a fresh order, its first block played straight away. Rejects with
     * { kind: 'network' | 'nothing' } */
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

    /* Carry on: the last title again from its saved place (no bumper), then the same order */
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

    /* the player's queue hooks */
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
    /* on to the channel's next title (a show's remaining episodes passed over) */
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
    /* back to the title before this one, from its start (its bumper passed over) */
    back: function () {
      if (!s.active) return Promise.resolve(null);
      var i = titleStart(s.pos - 1, -1);
      return Promise.resolve(i >= 0 ? handOut(i, true) : null);
    },
    canBack: function () { return s.active && titleStart(s.pos - 1, -1) >= 0; },

    /* the player was left: the channel stops (its genre and last title are kept for Carry on) */
    leave: function () {
      s.active = false;
      s.fetching = null;
      s.run++;
    }
  };
  return api;
})();

/* The Channels mode: the hint, "Last on <genre>: <title>" with Carry on watching, and a grid of the
 * genres, five across (280 x 420 mosaics, 352 apart across and 536 down). hooks: play(params),
 * busy(), up() (focus leaves the view upwards). */
function ChannelsView(host, hooks) {
  var COLS = 5, TW = 352, TH = 536, LEFT = 116;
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

  var HINT = 'Pick a channel: its films and shows play one after another, unwatched first.';
  var genres = null, tiles = [], gi = 0, zone = 'grid', focused = false;
  var playing = false, alive = true, shown = false, loadingGenres = false;
  var mosaicQueue = [], mosaicBusy = 0, mosaicDone = {};

  function hasLast() { return !!(ChannelSession.last() && ChannelSession.genre() && !ChannelSession.active()); }

  function updateLast() {
    var on = hasLast();
    lastRow.style.display = on ? '' : 'none';
    if (on) lastText.textContent = 'Last on ' + ChannelSession.genre().name + ': ' + ChannelSession.last().title;
    view.classList.toggle('low', on);
    if (!on && zone === 'carry') zone = 'grid';
  }

  function build() {
    gridEl.innerHTML = '';
    tiles = [];
    mosaicDone = {};
    mosaicQueue = [];
    genres.forEach(function (g, i) {
      var t = el('div', 'ch-tile');
      t.style.transform = 'translate3d(' + (LEFT + (i % COLS) * TW) + 'px,' + (Math.floor(i / COLS) * TH) + 'px,0)';
      var art = el('div', 'ch-art');
      var imgs = [];
      for (var k = 0; k < 4; k++) {
        var im = el('img');
        im.onload = function () { this.className = 'ld'; };
        art.appendChild(im);
        imgs.push(im);
      }
      t.appendChild(art);
      t.appendChild(el('div', 'ch-name', g.name));
      t.appendChild(el('div', 'ch-kind', 'Channel'));
      gridEl.appendChild(t);
      tiles.push({ el: t, imgs: imgs, g: g });
    });
    gi = Math.min(gi, Math.max(0, tiles.length - 1));
  }

  /* four small posters for each tile, for the rows at and just below the focus */
  function wantMosaics() {
    var r = Math.floor(gi / COLS);
    for (var i = r * COLS; i < Math.min(tiles.length, (r + 2) * COLS); i++) {
      if (!mosaicDone[i]) { mosaicDone[i] = true; mosaicQueue.push(i); }
    }
    pumpMosaics();
  }

  function pumpMosaics() {
    while (alive && shown && mosaicBusy < 2 && mosaicQueue.length) {
      (function (i) {
        mosaicBusy++;
        var t = tiles[i];
        var q = Roul.genreQuery(t.g, { limit: 4, sortBy: 'Random', imageTypeLimit: 1, enableImageTypes: 'Primary', imageTypes: 'Primary',
          enableUserData: false, enableTotalRecordCount: false, fields: '' }, 'Movie,Series');
        Api.items(q).then(function (r) {
          mosaicBusy--;
          if (!alive) return;
          var urls = Roul.itemsOf(r).map(function (it) { return Roul.poster(Roul.entry(it), 140, 210); }).filter(Boolean);
          // four posters, repeated when the genre has fewer
          if (urls.length) t.imgs.forEach(function (im, k) { im.src = urls[k % urls.length]; });
          pumpMosaics();
        }, function () {
          mosaicBusy--;
          if (!alive) return;
          mosaicDone[i] = false;   // asked again when the focus comes back near it
          pumpMosaics();
        });
      })(mosaicQueue.shift());
    }
  }

  function scroll() {
    var r = zone === 'grid' ? Math.floor(gi / COLS) : 0;
    gridEl.style.transform = 'translate3d(0,' + (-r * TH) + 'px,0)';
  }

  function paint(on) {
    if (on !== undefined) focused = on;
    carryBtn.classList.toggle('f', focused && zone === 'carry');
    tiles.forEach(function (t, i) { t.el.classList.toggle('f', focused && zone === 'grid' && i === gi); });
  }

  function loadGenres() {
    if (genres || loadingGenres) return;
    loadingGenres = true;
    msg.textContent = 'Loading channels…';
    Roul.genres().then(function (list) {
      loadingGenres = false;
      if (!alive) return;
      genres = list;
      msg.textContent = list.length ? '' : 'No genres on this server, so no channels.';
      build();
      scroll();
      if (shown) wantMosaics();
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
    start(ChannelSession.begin(t.g));
  }

  return {
    show: function () {
      shown = true;
      wrap.style.display = '';
      hint.textContent = HINT;
      updateLast();
      loadGenres();
      if (genres) { scroll(); wantMosaics(); }
      paint();
    },
    hide: function () { shown = false; wrap.style.display = 'none'; },
    focusable: function () { return hasLast() || tiles.length > 0; },
    enter: function () { zone = hasLast() ? 'carry' : 'grid'; scroll(); paint(true); },
    paint: paint,
    playing: function () { return playing; },
    /* back from the channel's player: the channel stops and the page offers to carry on */
    back: function () {
      playing = false;
      var note = ChannelSession.takeNote();
      ChannelSession.leave();
      hint.textContent = note === 'lost' ? "The channel stopped: couldn't reach the library." : HINT;
      updateLast();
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
        wantMosaics();
      }
      scroll();
      paint();
    },
    destroy: function () {
      alive = false;
      mosaicQueue = [];
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
  };
}
