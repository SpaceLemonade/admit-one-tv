/* Roulette (docs/admit-one-rules.md in the Roku repo, "Roulette", "Double feature", "Channels"): a reel
 * of posters spins sideways like a slot machine and stops on one title. Three modes: Spin, Double
 * feature (js/evening.js) and Channels (js/channels.js). The mode and both filters are kept while the
 * app runs, not saved.
 *
 * States (st): idle | loading | preloading | spinning | landed | problem   (Spin)
 *              beat | paired | swapping                                    (Double feature)
 *              channels                                                    (Channels)
 * The evening (stage): '' | film1 | checking | lobby | intermission | film2.
 * Focus (row): bar | pills | buttons | channels (the channels view owns its own rows). Exactly one
 * control is lit at a time: paint() draws it from these, nothing else toggles the focus look. */

/* ---- data ---- */
var Roul = (function () {
  var POOL = 30;
  var FIELDS = 'Overview,Genres,ProductionYear,OfficialRating,RunTimeTicks';
  var genresP = null, genresList = null;

  function itemsOf(r) { return Array.isArray(r) ? r : (r && r.Items) || []; }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
  function minutes(item) { return item && item.RunTimeTicks ? Math.floor(item.RunTimeTicks / 600000000) : 0; }

  function directorsOf(item) {
    return ((item && item.People) || []).filter(function (p) { return String(p.Type).toLowerCase() === 'director'; })
      .map(function (p) { return { id: p.Id, name: p.Name || '' }; });
  }

  /* a title as Roulette keeps it */
  function entry(item) {
    var tag = item.ImageTags && item.ImageTags.Primary || '';
    return {
      id: item.Id, type: item.Type, name: item.Name || '', year: item.ProductionYear || 0, rating: item.OfficialRating || '',
      minutes: minutes(item), overview: item.Overview || '', tag: tag, genres: item.Genres || [], directors: directorsOf(item),
      userData: item.UserData || null
    };
  }

  function poster(e, w, h) { return e && e.tag ? Api.imageUrl(e.id, 'Primary', w, h, e.tag) : ''; }

  /* a show always fits; a film fits when its runtime is known and within the limit (-1: no limit) */
  function fits(item, max) {
    if (max < 0 || item.Type === 'Series') return true;
    if (!item.RunTimeTicks) return false;
    return minutes(item) <= max;
  }

  /* minutes until 23:00 today, local time (0 once it has passed) */
  function toBedtime() {
    var d = new Date();
    return Math.max(0, 23 * 60 - (d.getHours() * 60 + d.getMinutes()));
  }

  function maxFor(lengthIndex) {
    if (lengthIndex === 1) return 89;
    if (lengthIndex === 2) return 119;
    if (lengthIndex === 3) return toBedtime();
    return -1;
  }

  /* the Genres section: a "Genres" collections library's collections, else the built-in genres.
   * Kept while the app runs; a failure is not kept, so the next open asks again. */
  function genres() {
    if (genresP) return genresP;
    genresP = Api.items({}, '/UserViews').then(function (r) {
      var lib = null;
      itemsOf(r).forEach(function (v) { if (v.CollectionType === 'boxsets' && norm(v.Name) === 'genres') lib = v; });
      if (lib) {
        return Api.items({ parentId: lib.Id, sortBy: 'SortName', limit: 200, fields: '', enableUserData: false }).then(function (c) {
          return itemsOf(c).map(function (g) { return { id: g.Id, name: g.Name, collection: true }; });
        });
      }
      return Api.get('/Genres', { query: { includeItemTypes: 'Movie,Series', sortBy: 'SortName', sortOrder: 'Ascending' } }).then(function (g) {
        return itemsOf(g).map(function (x) { return { id: x.Id, name: x.Name, collection: false }; });
      });
    }).then(function (list) { genresList = list; return list; }, function (err) { genresP = null; throw err; });
    return genresP;
  }

  /* a genre's titles: a curated collection's own, or a built-in genre's films and shows */
  function genreQuery(genre, q, types) {
    if (genre && genre.collection) q.parentId = genre.id;
    else {
      q.recursive = true;
      q.includeItemTypes = types;
      if (genre) q.genres = genre.name;
    }
    return q;
  }

  /* the pool: random titles with a poster that pass the length and mood filters, up to 30. The first
   * is the winner; the rest dress the reel. */
  function pool(genre, max, filmsOnly, mood) {
    var effMax = max;
    var effFilms = !!filmsOnly;
    if (mood) {
      if (mood.max >= 0) effMax = effMax >= 0 ? Math.min(effMax, mood.max) : mood.max;
      if (mood.filmsOnly) effFilms = true;
    }
    var q = { sortBy: 'Random', limit: (effMax >= 0 || mood) ? POOL * 4 : POOL, fields: FIELDS, imageTypeLimit: 1, enableImageTypes: 'Primary',
      enableTotalRecordCount: false };
    genreQuery(genre, q, effFilms ? 'Movie' : 'Movie,Series');
    if (mood) {
      if (mood.isPlayed === false) q.isPlayed = false;
      if (mood.years) q.years = mood.years;
      if (mood.minRating) q.minCommunityRating = mood.minRating;
      if (mood.genres && !genre) q.genres = mood.genres;
    }
    return Api.items(q).then(function (r) {
      var out = [];
      itemsOf(r).forEach(function (it) {
        if (out.length >= POOL) return;
        if (it.Type !== 'Movie' && (effFilms || it.Type !== 'Series')) return;
        if (!it.ImageTags || !it.ImageTags.Primary) return;
        if (!fits(it, effMax)) return;
        out.push(entry(it));
      });
      return out;
    });
  }

  /* the landed title's first local trailer (the TV can't play YouTube links), as a stream a <video>
   * plays: { url, playSessionId, transcoding } or null */
  function trailer(id) {
    return Api.get('/Items/' + id + '/LocalTrailers').then(function (list) {
      var t = itemsOf(list)[0];
      if (!t || !t.Id) return null;
      var profile = {
        Name: 'Admit One trailer box', MaxStreamingBitrate: 8000000, MaxStaticBitrate: 20000000,
        DirectPlayProfiles: [{ Type: 'Video', Container: 'mp4,m4v,mov,webm', VideoCodec: 'h264,vp8,vp9', AudioCodec: 'aac,mp3,opus,vorbis' }],
        TranscodingProfiles: [{ Type: 'Video', Container: 'ts', Protocol: 'hls', Context: 'Streaming', VideoCodec: 'h264', AudioCodec: 'aac',
          MaxAudioChannels: '2', MinSegments: 1, BreakOnNonKeyFrames: true }],
        CodecProfiles: [], SubtitleProfiles: []
      };
      return Api.post('/Items/' + t.Id + '/PlaybackInfo', { body: { UserId: Api.state.userId, DeviceProfile: profile, MaxStreamingBitrate: 8000000,
        EnableDirectPlay: true, EnableDirectStream: true, EnableTranscoding: true, AutoOpenLiveStream: false } }).then(function (info) {
        var src = info && info.MediaSources && info.MediaSources[0];
        if (!src) return null;
        var ps = info.PlaySessionId || '';
        if (src.SupportsDirectPlay) {
          return { url: Api.streamUrl('/Videos/' + t.Id + '/stream', { static: true, mediaSourceId: src.Id, PlaySessionId: ps, Tag: src.ETag }), playSessionId: ps, transcoding: false };
        }
        if (src.TranscodingUrl) {
          var u = src.TranscodingUrl.replace(/([?&])api_key=[^&]*&?/i, '$1').replace(/[?&]$/, '');
          if (!/[?&]ApiKey=/i.test(u)) u += (u.indexOf('?') < 0 ? '?' : '&') + 'ApiKey=' + encodeURIComponent(Api.state.token);
          return { url: Api.state.server + u, playSessionId: ps, transcoding: true };
        }
        return null;
      });
    });
  }

  function stopEncoding(playSessionId) {
    if (!playSessionId) return;
    Api.del('/Videos/ActiveEncodings', { query: { deviceId: Api.lsGet('admitone.deviceId'), playSessionId: playSessionId }, noUser: true, noRedirect: true })
      .catch(function () { /* the server ends it on its own later */ });
  }

  /* the screensaver must not come on in the lobby or the intermission (a Tizen setting; nothing on desktop) */
  function screenSaver(allowed) {
    try {
      if (typeof webapis !== 'undefined' && webapis.appcommon && webapis.appcommon.setScreenSaver) {
        var S = webapis.appcommon.AppCommonScreenSaverState;
        webapis.appcommon.setScreenSaver(allowed ? S.SCREEN_SAVER_ON : S.SCREEN_SAVER_OFF);
      }
    } catch (e) { /* not on this TV */ }
  }

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  /* the mode and filters, kept while the app runs */
  var kept = { mode: 'spin', genre: null, length: 0, mood: null };

  return {
    itemsOf: itemsOf, entry: entry, poster: poster, fits: fits, minutes: minutes, directorsOf: directorsOf, toBedtime: toBedtime,
    maxFor: maxFor, genres: genres, genreQuery: genreQuery, pool: pool, trailer: trailer, stopEncoding: stopEncoding,
    screenSaver: screenSaver, shuffle: shuffle, kept: kept,
    knownGenres: function () { return genresList; }
  };
})();

/* ---- the screen ---- */
TopBar.routes.roulette = { screen: 'roulette' };   // the shuffle pill (js/topbar.js)

App.screens.roulette = function (params) {
  if (params && params.mode) Roul.kept.mode = params.mode;
  var REEL_SIZE = 30, WINNER_SLOT = 25;
  var SLOT = 232, STOP_X = 856;          // posters 208 x 312, 24 apart; the stopping slot's left edge
  var PW = 208, PH = 312;
  var SPIN_LONG = 5.2, SPIN_SHORT = 3.8, BEAT = 900;
  var INTERMISSION = 600;
  var LENGTHS = ['Any length', 'Under 90 min', 'Under 2 h', 'Ends by 11 pm'];
  var MODES = [{ act: 'spin', text: 'Spin' }, { act: 'double', text: 'Double feature' }, { act: 'channels', text: 'Channels' }];
  var MOODS = [
    { id: null,        text: 'Any mood' },
    { id: 'quick',     text: 'Quick watch',   max: 99, filmsOnly: true },
    { id: 'unwatched', text: 'Unwatched',     isPlayed: false },
    { id: '80s',       text: '80s',           years: '1980,1981,1982,1983,1984,1985,1986,1987,1988,1989', filmsOnly: true },
    { id: '90s',       text: '90s',           years: '1990,1991,1992,1993,1994,1995,1996,1997,1998,1999', filmsOnly: true },
    { id: 'top',       text: 'Top rated',     minRating: 7.5, filmsOnly: true },
    { id: 'date',      text: 'Date night',    genres: 'Comedy,Romance', filmsOnly: true },
    { id: 'thrills',   text: 'Late-night',    genres: 'Thriller,Horror,Sci-Fi', filmsOnly: true }
  ];
  var MENU_ROW = 88, MENU_MAX = 656;

  var screen = el('div', 'screen roul');
  var me = { el: screen };
  var kept = Roul.kept;

  /* layout */
  var bar = el('div', 'bar');
  var modesEl = el('div', 'r-modes'), filtersEl = el('div', 'r-filters'), moodsEl = el('div', 'r-moods');
  var band = el('div', 'r-band');
  var clip = el('div', 'r-clip');
  var strip = el('div', 'r-strip');
  clip.appendChild(strip);
  var slots = [];
  for (var s = 0; s < REEL_SIZE; s++) {
    var slot = el('div', 'r-slot');
    var simg = el('img');
    slot.style.transform = 'translate3d(' + (s * SLOT) + 'px,0,0)';
    slot.appendChild(simg);
    strip.appendChild(slot);
    slots.push(simg);
  }
  var fadeL = el('div', 'r-fade l'), fadeR = el('div', 'r-fade r');
  var ring = el('div', 'r-ring');
  var msgEl = el('div', 'r-msg'), hintEl = el('div', 'r-hint');
  var retryEl = el('div', 'r-retry');

  var result = el('div', 'r-result');
  var titleEl = el('div', 'r-title'), metaEl = el('div', 'r-meta'), ovEl = el('div', 'r-ov');
  var btnsEl = el('div', 'r-btns');
  var tbox = el('div', 'r-tbox');
  var noTrailer = el('div', 'r-notr', 'NO TRAILER FOR THIS ONE');
  tbox.appendChild(noTrailer);
  [titleEl, metaEl, ovEl, btnsEl, tbox].forEach(function (n) { result.appendChild(n); });

  var pair = el('div', 'r-pair');
  var firstFacts = el('div', 'r-facts a'), secondFacts = el('div', 'r-facts b');
  var firstPoster = el('img', 'r-pp a'), secondPoster = el('img', 'r-pp b');
  var secondFrame = el('div', 'r-pp b frame');
  var plus = el('div', 'r-plus', '+');
  var reasonEl = el('div', 'r-reason'), plenEl = el('div', 'r-plen');
  var pairBtns = el('div', 'r-pbtns');
  [firstFacts, firstPoster, plus, secondFrame, secondPoster, secondFacts, reasonEl, plenEl, pairBtns].forEach(function (n) { pair.appendChild(n); });

  var gmenu = el('div', 'r-gmenu');
  var gclip = el('div', 'r-gclip');
  var glist = el('div', 'r-glist');
  gclip.appendChild(glist);
  gmenu.appendChild(gclip);

  var prog = el('div', 'r-prog');
  var inter = el('div', 'r-inter');
  var interTitle = el('div', 'r-it', 'INTERMISSION');
  var nowPoster = el('img', 'r-ipp a'), nextPoster = el('img', 'r-ipp b');
  var comingUp = el('div', 'r-icoming'), countEl = el('div', 'r-icount');
  var interBtns = el('div', 'r-ibtns');
  var startNow = UI.button({ text: 'Start now' }), endEvening = UI.button({ text: 'End the evening' });
  interBtns.appendChild(startNow);
  interBtns.appendChild(endEvening);
  [interTitle, nowPoster, nextPoster, comingUp, countEl, interBtns].forEach(function (n) { inter.appendChild(n); });
  prog.appendChild(inter);

  var chHost = el('div', 'r-ch');
  [bar, modesEl, filtersEl, moodsEl, band, clip, fadeL, fadeR, ring, msgEl, hintEl, retryEl, result, pair, chHost, gmenu, prog].forEach(function (n) { screen.appendChild(n); });

  /* state */
  var st = 'idle', stage = '', run = 0;
  var row = 'pills', pillIndex = 0, moodIndex = 0, btnIndex = 0, barIndex = 0;
  var pills = [], moodBtns = [], buttons = [], barBtns = [], barTimer = null;
  var wantButtons = false;
  var winner = null, first = null, second = null, reason = '', firsts = [], carry = null;
  var timers = {};
  var launching = false, restoring = false, dead = false;
  var lastStop = null, checking = null;
  var trailerVid = null, trailerInfo = null;
  var lobbyVid = null;
  var interEnds = 0, interFocus = 0;
  var gIndex = 0, gChoices = [], gScroll = 0, gOpen = false;
  var channels = null;

  function later(name, fn, ms) { clearTimeout(timers[name]); timers[name] = setTimeout(fn, ms); }
  function stopTimer(name) { clearTimeout(timers[name]); clearInterval(timers[name]); timers[name] = null; }
  function show(n, on) { n.style.display = on ? '' : 'none'; }

  /* ---- focus: the one place the focus look is drawn ---- */
  function paint() {
    var inProg = stage === 'lobby' || stage === 'intermission';
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', !inProg && !gOpen && row === 'bar' && i === barIndex); });
    pills.forEach(function (p, i) { p.el.classList.toggle('f', !inProg && (gOpen ? p.act === 'genre' : row === 'pills' && i === pillIndex)); });
    moodBtns.forEach(function (m, i) { m.el.classList.toggle('f', !inProg && !gOpen && row === 'moods' && i === moodIndex); });
    buttons.forEach(function (b, i) { b.el.classList.toggle('f', !inProg && !gOpen && row === 'buttons' && i === btnIndex); });
    if (channels) channels.paint(!inProg && !gOpen && row === 'channels');
    for (var i = 0; i < glist.childNodes.length; i++) glist.childNodes[i].classList.toggle('f', gOpen && i === gIndex);
    startNow.classList.toggle('f', stage === 'intermission' && interFocus === 0);
    endEvening.classList.toggle('f', stage === 'intermission' && interFocus === 1);
  }

  /* ---- pills ---- */
  function buildPills() {
    modesEl.innerHTML = '';
    filtersEl.innerHTML = '';
    pills = [];
    MODES.forEach(function (m) {
      var p = UI.button({ text: m.text });
      p.classList.add('rp');
      if (kept.mode === m.act) p.classList.add('cur');
      modesEl.appendChild(p);
      pills.push({ el: p, act: m.act });
    });
    // the filters are for spinning; a channel is a genre already
    if (kept.mode !== 'channels') {
      [{ act: 'genre', text: 'Genre: ' + (kept.genre ? kept.genre.name : 'Any') }, { act: 'length', text: LENGTHS[kept.length] }].forEach(function (f) {
        var p = UI.button({ text: f.text });
        p.classList.add('rp');
        filtersEl.appendChild(p);
        pills.push({ el: p, act: f.act });
      });
    }
    pillIndex = Math.min(pillIndex, pills.length - 1);
    buildMoods();
    paint();
  }

  function activeMood() {
    if (!kept.mood) return null;
    for (var i = 0; i < MOODS.length; i++) if (MOODS[i].id === kept.mood) return MOODS[i];
    return null;
  }

  function hasMoods() { return kept.mode === 'spin' && moodBtns.length > 0; }

  function buildMoods() {
    moodsEl.innerHTML = '';
    moodBtns = [];
    show(moodsEl, kept.mode === 'spin');
    if (kept.mode !== 'spin') {
      if (row === 'moods') row = 'pills';
      return;
    }
    var lbl = el('span', 'rm-lbl', 'MOOD');
    moodsEl.appendChild(lbl);
    MOODS.forEach(function (m, i) {
      var b = UI.button({ text: m.text });
      b.classList.add('rm');
      if (kept.mood === m.id) b.classList.add('cur');
      moodsEl.appendChild(b);
      moodBtns.push({ el: b, mood: m });
      if (kept.mood === m.id) moodIndex = i;
    });
    moodIndex = Math.min(moodIndex, moodBtns.length - 1);
  }

  function pressMood() {
    var item = moodBtns[moodIndex];
    if (!item) return;
    kept.mood = item.mood.id;
    wantButtons = true;
    buildMoods();
    paint();
    startSpin();
  }

  function modeIndex() { for (var i = 0; i < MODES.length; i++) if (MODES[i].act === kept.mode) return i; return 0; }

  /* ---- buttons: the current result's, built fresh each time; a spin drops them ---- */
  function setButtons(host, list, centred) {
    host.innerHTML = '';
    buttons = list.map(function (b) {
      var e = UI.button({ text: b.text });
      e.classList.add('rb');
      host.appendChild(e);
      return { el: e, act: b.act };
    });
    host.classList.toggle('mid', !!centred);
  }

  /* A new spin: the last result's buttons stop acting, and the lit control moves to the mode pill so
   * something always shows focus; it goes back to the buttons when the result lands. */
  function dropButtons() {
    btnsEl.innerHTML = ''; pairBtns.innerHTML = ''; retryEl.innerHTML = '';
    buttons = [];
    if (row === 'buttons') { wantButtons = true; row = 'pills'; pillIndex = modeIndex(); }
    paint();
  }

  function focusButtonsIfFree() {
    if (buttons.length && (row === 'buttons' || wantButtons)) { row = 'buttons'; btnIndex = 0; }
    wantButtons = false;
  }

  /* ---- the reel ---- */
  function clearReel() {
    strip.style.transition = 'none';
    show(clip, false); show(ring, false); show(band, false); show(fadeL, false); show(fadeR, false);
  }

  /* lay a reel out and spin it to the winner: 30 slots, the winner in slot 25, the rest of the pool
   * around it in order, repeating. Every poster loads at its drawn size before it moves (2.5 s at most). */
  function spinTo(list, win, seconds, target) {
    var my = run;
    stopTimer('spin'); stopTimer('preload');
    var others = list.filter(function (e) { return e.id !== win.id; });
    if (!others.length) others = [win];
    var urls = [], k = 0;
    for (var i = 0; i < REEL_SIZE; i++) {
      var e = i === WINNER_SLOT ? win : others[k++ % others.length];
      var u = Roul.poster(e, PW, PH);
      urls.push(u);
      if (u) { if (slots[i].getAttribute('src') !== u) slots[i].src = u; } else slots[i].removeAttribute('src');
    }
    strip.style.transition = 'none';
    strip.style.transform = 'translate3d(' + STOP_X + 'px,0,0)';
    ring.className = 'r-ring spin';
    show(clip, true); show(ring, true); show(band, true); show(fadeL, true); show(fadeR, true);
    st = 'preloading';
    var go = function () {
      if (my !== run || st !== 'preloading' || dead) return;
      stopTimer('preload');
      st = 'spinning';
      // two frames: the start position is drawn before the move is set, so the transition runs
      nextFrame(function () {
        nextFrame(function () {
          if (my !== run || dead) return;
          strip.style.transition = 'transform ' + seconds + 's cubic-bezier(0.22, 0.34, 0.12, 1)';
          strip.style.transform = 'translate3d(' + (STOP_X - WINNER_SLOT * SLOT) + 'px,0,0)';
          later('spin', function () { if (my === run && st === 'spinning') landedOn(target); }, seconds * 1000 + 80);
        });
      });
    };
    var pending = 0;
    var seen = {};
    urls.forEach(function (u) {
      if (!u || seen[u]) return;
      seen[u] = true;
      pending++;
      var im = new Image();
      im.onload = im.onerror = function () { if (--pending === 0) go(); };
      im.src = u;
    });
    if (!pending) go(); else later('preload', go, 2500);
  }

  /* the next frame, or a moment later when the page draws none (hidden): the spin still lands */
  function nextFrame(fn) {
    var done = false;
    var once = function () { if (!done) { done = true; fn(); } };
    requestAnimationFrame(once);
    setTimeout(once, 120);
  }

  function landedOn(target) {
    ring.className = 'r-ring done';
    if (target === 'first') { st = 'beat'; showPair(false); later('beat', onBeat, BEAT); }
    else if (target === 'second') { restoring = false; st = 'paired'; showPair(true); }
    else land();
  }

  function showMessage(m, h) { msgEl.textContent = m; hintEl.textContent = h; }

  /* ---- Spin ---- */
  function startSpin() {
    stopTrailer();
    carry = null;
    restoring = false;
    run++;
    stopTimer('spin'); stopTimer('preload'); stopTimer('beat'); stopTimer('note');
    clearReel();
    show(result, false); show(pair, false);
    if (kept.mode === 'channels') { showChannels(); return; }
    if (channels) channels.hide();
    dropButtons();
    st = 'loading';
    showMessage('SPINNING…', '');
    if (kept.mode === 'double') { startDouble(); return; }
    var my = run;
    Roul.pool(kept.genre, Roul.maxFor(kept.length), false, activeMood()).then(function (list) {
      if (my !== run || dead || st !== 'loading') return;
      if (!list.length) { problem('NOTHING FITS THESE FILTERS', 'Try another mood, genre or length.', false); return; }
      winner = list[0];
      spinTo(list, winner, SPIN_LONG, 'single');
    }, function () {
      if (my !== run || dead) return;
      problem("COULDN'T REACH THE LIBRARY", 'Check the connection to the server, then spin again.', true);
    });
  }

  function land() {
    st = 'landed';
    showMessage('', '');
    titleEl.textContent = winner.name.toUpperCase();
    var parts = [];
    if (winner.year) parts.push(String(winner.year));
    if (winner.rating) parts.push(winner.rating);
    if (winner.type === 'Series') parts.push('Series');
    else if (winner.minutes > 0) parts.push(winner.minutes + ' min');
    metaEl.textContent = parts.join('   ');
    ovEl.textContent = winner.overview;
    setButtons(btnsEl, [{ text: 'Play', act: 'play' }, { text: 'Spin again', act: 'spin' }]);
    show(result, true);
    focusButtonsIfFree();
    paint();
    loadTrailer();
  }

  /* Back mid-spin: stop where it is and go back to the mode screen (nothing half-landed) */
  function cancelSpin() {
    restoring = false;
    run++;
    stopTimer('spin'); stopTimer('preload'); stopTimer('beat');
    showIdle();
  }

  function showIdle() {
    stopTrailer();
    st = 'idle';
    clearReel();
    show(result, false); show(pair, false);
    retryEl.innerHTML = '';
    buttons = [];
    if (channels) channels.hide();
    showMessage('', kept.mode === 'double' ? 'Spin for two films that go together.' : 'Spin to pick something to watch.');
    row = 'pills';
    pillIndex = modeIndex();
    paint();
  }

  /* nothing to land on: the reel cleared and the reason; a network failure offers Spin again */
  function problem(m, h, retry) {
    st = 'problem';
    restoring = false;
    clearReel();
    show(result, false); show(pair, false);
    showMessage(m, h);
    retryEl.innerHTML = '';
    buttons = [];
    if (retry) { setButtons(retryEl, [{ text: 'Spin again', act: 'spin' }], true); focusButtonsIfFree(); }
    else if (row === 'buttons') row = 'pills';
    wantButtons = false;
    paint();
  }

  /* ---- full-width bottom cinema hero backdrop + ClearLogo (matches Home hero) ---- */
  function clearHeroCard() {
    var old = tbox.querySelector('.r-hcard');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    titleEl.innerHTML = '';
    titleEl.classList.remove('has-logo');
  }

  function loadTrailer() {
    stopTrailer();
    noTrailer.style.display = 'none';
    if (!winner) return;
    var my = run, id = winner.id, w = winner;
    Api.get('/Items/' + id, { query: { fields: 'Genres,OfficialRating,ProductionYear,RunTimeTicks' }, noRedirect: true }).then(function (full) {
      if (my !== run || dead || st !== 'landed') return;
      clearHeroCard();
      var card = el('div', 'r-hcard');
      var bdUrl = Api.img(full, 'backdrop', 1400, 788) || Api.img(full, 'wide', 1400, 788) || Roul.poster(w, 1280, 720);
      if (bdUrl) {
        var im = el('img', 'r-hbd');
        im.onload = function () { im.className = 'r-hbd ld'; };
        im.src = bdUrl;
        card.appendChild(im);
      }
      card.appendChild(el('div', 'r-hscrim'));
      var kicker = el('div', 'r-hkicker', activeMood() ? ('MOOD · ' + activeMood().text.toUpperCase()) : "TONIGHT'S PICK");
      card.appendChild(kicker);
      tbox.appendChild(card);

      // Show real ClearLogo in titleEl if available, else bold Bebas title
      var logoUrl = Api.img(full, 'logo', 560, 110);
      if (logoUrl) {
        var lg = el('img', 'r-tlogo');
        lg.onload = function () { lg.className = 'r-tlogo ld'; };
        lg.onerror = function () {
          titleEl.classList.remove('has-logo');
          titleEl.textContent = (w.name || '').toUpperCase();
        };
        lg.src = logoUrl;
        titleEl.innerHTML = '';
        titleEl.classList.add('has-logo');
        titleEl.appendChild(lg);
      } else {
        titleEl.classList.remove('has-logo');
        titleEl.textContent = (w.name || '').toUpperCase();
      }
    }, function () {
      if (my === run && !dead && st === 'landed') {
        clearHeroCard();
        titleEl.textContent = (w.name || '').toUpperCase();
      }
    });
  }

  function stopTrailer() {
    clearHeroCard();
    var v = trailerVid, t = trailerInfo;
    trailerVid = null; trailerInfo = null;
    if (v) {
      v.onerror = null;
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ }
      if (v.parentNode) v.parentNode.removeChild(v);
    }
    if (t && t.transcoding) Roul.stopEncoding(t.playSessionId);
  }

  /* ---- playing ---- */
  function launch(params) {
    launching = true;
    later('launch', function () { launching = false; }, 8000);
    stopTrailer();
    App.push('player', params);
  }

  function play() {
    if (!winner || launching) return;
    var w = winner;
    if (w.type !== 'Series') {
      var ticks = w.userData && w.userData.PlaybackPositionTicks || 0;
      launch({ itemId: w.id, startTicks: ticks, bumper: true, title: w.name });
      return;
    }
    // a show: its next-up episode, else its first
    launching = true;
    App.wait(Api.items({ seriesId: w.id, limit: 1, enableTotalRecordCount: false }, '/Shows/NextUp').then(function (r) {
      var ep = Roul.itemsOf(r)[0];
      if (ep) return ep;
      return Api.get('/Shows/' + w.id + '/Episodes', { query: { limit: 1 } }).then(function (e) { return Roul.itemsOf(e)[0] || null; });
    })).then(function (ep) {
      launching = false;
      if (dead) return;
      if (!ep) { App.toast('This show has no episodes to play.'); return; }
      launch({ itemId: ep.Id, startTicks: ep.UserData && ep.UserData.PlaybackPositionTicks || 0, title: w.name });
    }, function (err) { launching = false; if (!dead) App.toast(Api.friendly(err)); });
  }

  function pressButton() {
    if (launching || !buttons[btnIndex]) return;
    var act = buttons[btnIndex].act;
    if (act === 'play') play();
    else if (act === 'playDouble') playDouble();
    else if (act === 'carryOn') carryOn();
    else if (act === 'swap') swapSecond();
    else {
      // Spin again on a kept evening forgets it
      if (carry) Evening.forget();
      startSpin();
    }
  }

  /* ---- Double feature ---- */
  function opts() { return { genre: kept.genre, lengthIndex: kept.length, minutesLeft: Roul.toBedtime() }; }

  function startDouble() {
    var my = run;
    Pairing.double(opts()).then(function (r) {
      if (my !== run || dead || st !== 'loading') return;
      if (r.problem === 'empty') { problem('NOTHING FITS THESE FILTERS', 'Try another genre or length.', false); return; }
      if (r.problem === 'nopair') { problem('NO DOUBLE FEATURE FITS THESE FILTERS', 'Try another genre or length.', false); return; }
      first = r.first; second = r.second; reason = r.reason; firsts = r.firsts;
      spinTo(firsts, first, SPIN_LONG, 'first');
    }, function () {
      if (my !== run || dead) return;
      problem("COULDN'T REACH THE LIBRARY", 'Check the connection to the server, then spin again.', true);
    });
  }

  /* the reel is on the first film: a beat, then a shorter spin on to the second (the first stays in
   * the frame: the new reel starts on it) */
  function onBeat() {
    if (st !== 'beat') return;
    spinTo([first].concat(firsts.filter(function (f) { return f.id !== first.id; })), second, SPIN_SHORT, 'second');
  }

  function lengthText(m) { return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; }

  function programmeLength() {
    if (!(first.minutes > 0) || !(second.minutes > 0)) return '';
    return lengthText(first.minutes + second.minutes + 10) + ' with a 10-minute intermission';
  }

  /* a film's billing: label, title, year and length, director */
  function fillFacts(host, label, film) {
    host.innerHTML = '';
    host.appendChild(el('div', 'fl', label));
    if (!film) return;
    host.appendChild(el('div', 'ft', film.name.toUpperCase()));
    var facts = [];
    if (film.year) facts.push(String(film.year));
    if (film.minutes > 0) facts.push(lengthText(film.minutes));
    host.appendChild(el('div', 'fm', facts.join(' · ')));
    if (film.directors.length && film.directors[0].name) host.appendChild(el('div', 'fm', 'Directed by ' + film.directors[0].name));
  }

  function setPoster(img, film, w, h) {
    var u = Roul.poster(film, w, h);
    if (u) img.src = u; else img.removeAttribute('src');
  }

  /* the pair under the reel; while the second is still being found its side stays empty */
  function showPair(complete) {
    show(pair, true);
    show(result, false);
    showMessage('', '');
    fillFacts(firstFacts, 'FEATURE PRESENTATION', first);
    setPoster(firstPoster, first, 144, 216);
    fillFacts(secondFacts, 'SECOND FEATURE', complete ? second : null);
    show(secondPoster, complete);
    show(secondFrame, !complete);
    if (complete) setPoster(secondPoster, second, 144, 216);
    reasonEl.textContent = complete ? reason.toUpperCase() : 'SPINNING…';
    reasonEl.classList.toggle('spin', !complete);
    plenEl.textContent = complete ? programmeLength() : '';
    pairBtns.innerHTML = '';
    buttons = [];
    if (!complete) { paint(); return; }
    var list = [{ text: 'Play double feature', act: 'playDouble' }, { text: 'Spin again', act: 'spin' }, { text: 'Swap second', act: 'swap' }];
    // an evening left part-way: where it stopped, and Carry on (focused) or Spin again
    if (carry) {
      plenEl.textContent = Evening.stoppedLine(carry);
      list = [{ text: 'Carry on', act: 'carryOn' }, { text: 'Spin again', act: 'spin' }];
    }
    setButtons(pairBtns, list, true);
    focusButtonsIfFree();
    paint();
  }

  /* Swap second: the same first film, another second feature (not this one) */
  function swapSecond() {
    run++;
    var my = run;
    st = 'swapping';
    var pressed = btnIndex, current = second;
    wantButtons = row === 'buttons';
    showPair(false);
    // the focus waits on the mode pill (the buttons are gone) and comes back to the buttons
    if (row === 'buttons') { row = 'pills'; pillIndex = modeIndex(); }
    paint();
    Pairing.swap(opts(), first.id, current.id).then(function (r) {
      if (my !== run || dead || st !== 'swapping') return;
      if (!r.found) {
        // nothing else goes with it: keep the one we had, and say so for a moment
        st = 'paired';
        showPair(true);
        if (row === 'buttons' && pressed < buttons.length) btnIndex = pressed;
        paint();
        plenEl.textContent = 'Nothing else pairs with ' + first.name;
        later('note', function () { if (st === 'paired' && !carry) plenEl.textContent = programmeLength(); }, 3000);
        return;
      }
      second = r.second; reason = r.reason;
      // the current second film is where the reel starts, then the first, then the rest
      var list = [current, first].concat(firsts.filter(function (f) { return f.id !== second.id && f.id !== current.id && f.id !== first.id; }));
      spinTo(list, second, SPIN_SHORT, 'second');
    }, function () {
      if (my !== run || dead) return;
      // a failed swap keeps the pair, with the focus on Swap second
      st = 'paired';
      showPair(true);
      if (row === 'buttons' && pressed < buttons.length) btnIndex = pressed;
      paint();
      App.toast("Couldn't reach the library.");
    });
  }

  /* ---- the evening: the first film (with the bumper), the lobby clip, the intermission, the second ---- */
  function filmFor(stg) { return stg === 'film2' ? second : first; }

  function playFilm(stg, startTicks, bumper) {
    stage = stg;
    lastStop = null;
    var film = filmFor(stg);
    launch({ itemId: film.id, startTicks: startTicks, bumper: bumper, title: film.name,
      onStop: function (note) { if (note.id === film.id) lastStop = note; } });
  }

  function playDouble() {
    if (launching || stage === 'film1' || stage === 'film2') return;
    carry = null;
    Evening.save(first, second, reason, 'film1', 0, firsts);
    playFilm('film1', 0, true);
  }

  /* Back from one of the evening's films. Done (played out, in its end credits, or 90 % in when it
   * has none marked, or marked played by the server): film 1 goes on to the lobby clip, film 2 ends the
   * evening for good. Not done: the evening is kept, to carry on from the pair. */
  function backFromFilm() {
    var stg = stage, film = filmFor(stg), note = lastStop;
    var posS = note ? Math.floor(note.positionMs / 1000) : 0;
    var durMs = note && note.durationMs || (film.minutes * 60000);
    // under 5 % the server keeps no place either
    var keepAt = durMs && note && note.positionMs < durMs * 0.05 ? 0 : posS;
    var decide = function (done) {
      if (dead) return;
      if (stg === 'film1') {
        if (done) { Evening.save(first, second, reason, 'lobby', 0, firsts); showLobby(); return; }
        keepEvening('film1', keepAt);
      } else if (done) {
        Evening.forget();
        carry = null;
      } else keepEvening('film2', keepAt);
      endProgramme();
    };
    if (!note || note.finished || note.failed) { decide(!!note); return; }
    // in its end credits? (the Outro segment, else 90 %), or marked played by the server
    stage = 'checking';
    checking = { stage: stg, at: keepAt };
    var outro = Api.get('/MediaSegments/' + film.id, { query: { includeSegmentTypes: 'Outro' }, noUser: true }).then(function (r) {
      var at = -1;
      Roul.itemsOf(r).forEach(function (sg) { if (sg.Type === 'Outro' && sg.StartTicks > 0) at = sg.StartTicks / 10000; });
      return at;
    }, function () { return -1; });
    // the server's own "played" counts only when it kept no place and the film was well under way, so
    // a film watched on another night doesn't count as done the moment it is left
    var played = Api.get('/Items/' + film.id).then(function (it) {
      var ud = it && it.UserData;
      return !!(ud && ud.Played && !(ud.PlaybackPositionTicks > 0) && durMs > 0 && note.positionMs >= durMs * 0.05);
    }, function () { return false; });
    App.wait(Promise.all([outro, played])).then(function (a) {
      if (stage !== 'checking') return;   // Back already decided
      stage = stg;
      var done = a[1] || (a[0] > 0 ? note.positionMs >= a[0] : (durMs > 0 && note.positionMs >= durMs * 0.9));
      decide(done);
    });
  }

  function keepEvening(stg, position) {
    Evening.save(first, second, reason, stg, position, firsts);
    carry = { stage: stg, position: position, reason: reason, first: first, second: second };
  }

  /* the pair of a saved evening, landed on the reel, with Carry on. Keys wait until it has landed
   * (10 s at most), but Back stops it at once. */
  function restoreEvening() {
    stopTrailer();
    run++;
    stopTimer('spin'); stopTimer('preload'); stopTimer('beat');
    show(result, false);
    retryEl.innerHTML = '';
    if (channels) channels.hide();
    showMessage('', '');
    first = carry.first; second = carry.second; reason = carry.reason;
    firsts = [first].concat(carry.reel || []);
    restoring = true;
    later('restoring', function () { restoring = false; }, 10000);
    wantButtons = true;
    if (row === 'buttons') { row = 'pills'; pillIndex = modeIndex(); }
    paint();
    spinTo(firsts, second, SPIN_SHORT, 'second');
  }

  /* Carry on: a film from where the server has it, with no bumper; the lobby clip; or a fresh 10:00 */
  function carryOn() {
    if (!carry || launching) return;
    var stg = carry.stage;
    carry = null;
    if (stg === 'film1' || stg === 'film2') {
      var film = filmFor(stg);
      launching = true;
      App.wait(Api.get('/Items/' + film.id)).then(function (it) {
        launching = false;
        if (dead) return;
        playFilm(stg, it && it.UserData && it.UserData.PlaybackPositionTicks || 0, false);
      }, function (err) {
        launching = false;
        if (dead) return;
        carry = { stage: stg, position: 0, reason: reason, first: first, second: second };
        App.toast(Api.friendly(err));
      });
    } else if (stg === 'lobby') showLobby();
    else { stage = 'lobby'; showIntermission(); }
  }

  function showLobby() {
    stage = 'lobby';
    Roul.screenSaver(false);
    prog.className = 'r-prog on dark';
    show(inter, false);
    var v = el('video', 'r-lobby');
    v.onended = v.onerror = function () { if (lobbyVid === v) showIntermission(); };
    v.src = 'videos/lobby.mp4';
    prog.insertBefore(v, inter);
    lobbyVid = v;
    var p = v.play();
    if (p && p.catch) p.catch(function () { /* the desktop browser may refuse sound without a click */ });
    paint();
  }

  function stopLobby() {
    var v = lobbyVid;
    lobbyVid = null;
    if (!v) return;
    v.onended = v.onerror = null;
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ }
    if (v.parentNode) v.parentNode.removeChild(v);
  }

  function showIntermission() {
    if (stage !== 'lobby') return;
    stopLobby();
    stage = 'intermission';
    Roul.screenSaver(false);
    prog.className = 'r-prog on';
    show(inter, true);
    setPoster(nowPoster, first, 240, 360);
    setPoster(nextPoster, second, 240, 360);
    comingUp.textContent = 'COMING UP: ' + second.name.toUpperCase();
    interFocus = 0;
    Evening.save(first, second, reason, 'intermission', 0, firsts);
    // the countdown starts when the card appears, after the clip
    interEnds = Date.now() + INTERMISSION * 1000;
    countdown();
    stopTimer('count');
    timers.count = setInterval(countdown, 250);
    paint();
  }

  function countdown() {
    if (stage !== 'intermission') return;
    var left = Math.ceil((interEnds - Date.now()) / 1000);
    if (left <= 0) { startSecondFeature(); return; }
    var sec = left % 60;
    var text = Math.floor(left / 60) + ':' + (sec < 10 ? '0' : '') + sec;
    if (countEl.textContent !== text) countEl.textContent = text;
  }

  function startSecondFeature() {
    if (launching || stage === 'film1' || stage === 'film2') return;
    stopTimer('count');
    Roul.screenSaver(true);
    prog.className = 'r-prog';
    Evening.save(first, second, reason, 'film2', 0, firsts);
    playFilm('film2', 0, true);
  }

  /* leave the programme (lobby, intermission) and come back to the pair */
  function endProgramme() {
    stage = '';
    stopTimer('count');
    stopLobby();
    Roul.screenSaver(true);
    prog.className = 'r-prog';
    if (st === 'paired') { row = 'buttons'; btnIndex = 0; showPair(true); }
    paint();
  }

  /* ---- Channels (js/channels.js) ---- */
  function showChannels() {
    st = 'channels';
    showMessage('', '');
    retryEl.innerHTML = '';
    buttons = [];
    if (!channels) {
      channels = ChannelsView(chHost, {
        play: function (p) { launch(p); },
        busy: function () { return launching; },
        up: function () { row = 'pills'; pillIndex = modeIndex(); paint(); }
      });
    }
    channels.show();
    paint();
  }

  /* ---- the genre picker: a panel under the Genre pill, its list scrolling inside ---- */
  function openGenres() {
    Roul.genres().then(function (list) {
      if (dead) return;
      gChoices = [null].concat(list);
      glist.innerHTML = '';
      gIndex = 0;
      gChoices.forEach(function (g, i) {
        var p = el('div', 'r-gi', g ? g.name : 'Any');
        p.style.transform = 'translate3d(0,' + (i * MENU_ROW) + 'px,0)';
        glist.appendChild(p);
        if (g && kept.genre && g.id === kept.genre.id) gIndex = i;
      });
      var h = Math.min(MENU_MAX, gChoices.length * MENU_ROW + 8);
      gmenu.style.height = h + 'px';
      gclip.style.height = (h - 8) + 'px';
      gScroll = 0;
      gOpen = true;
      show(gmenu, true);
      scrollGenres();
      paint();
    }, function () { if (!dead) App.toast("Couldn't load the genres."); });
  }

  function scrollGenres() {
    var visible = parseInt(gclip.style.height, 10);
    var top = gIndex * MENU_ROW;
    if (top < gScroll) gScroll = top;
    if (top + 80 > gScroll + visible) gScroll = top + 80 - visible;
    glist.style.transform = 'translate3d(0,' + (-gScroll) + 'px,0)';
  }

  function closeGenres() { gOpen = false; show(gmenu, false); paint(); }

  function chooseGenre() {
    kept.genre = gChoices[gIndex];
    closeGenres();
    buildPills();
    startSpin();
  }

  /* Length cycles on OK; Ends by 11 pm is skipped with under 60 minutes to go, unless already chosen */
  function cycleLength() {
    kept.length = (kept.length + 1) % 4;
    if (kept.length === 3 && Roul.toBedtime() < 60) kept.length = 0;
    buildPills();
    startSpin();
  }

  function setMode(mode) {
    kept.mode = mode;
    buildPills();
    pillIndex = modeIndex();
    if (mode === 'double') {
      carry = Evening.load();
      if (carry) { restoreEvening(); return; }
    }
    startSpin();
  }

  function pressPill() {
    var act = pills[pillIndex].act;
    if (act === 'genre') openGenres();
    else if (act === 'length') cycleLength();
    else setMode(act);
  }

  /* ---- the top bar ---- */
  function barPress() {
    var b = barBtns[barIndex];
    if (b.act === 'roulette') { row = 'pills'; startSpin(); return; }
    // the account menu, Settings, or another page (back to Home, then that page): js/topbar.js
    if (!TopBar.go(b.act, 'roulette')) App.toast('Coming soon', 1800);
  }

  function hasButtons() { return buttons.length > 0; }

  /* ---- keys ---- */
  me.onKey = function (code) {
    if (dead) return true;
    // a saved evening's pair is still landing: keys wait, but Back stops it and leaves
    if (restoring) {
      if (code === Keys.BACK) cancelSpin();
      return true;
    }
    if (stage === 'checking') {
      // still asking whether the film was done: Back keeps it where it stopped
      if (code === Keys.BACK) { keepEvening(checking.stage, checking.at); endProgramme(); }
      return true;
    }
    // the evening: the lobby clip (OK skips it), the intermission; Back leaves it, kept
    if (stage === 'lobby') {
      if (code === Keys.ENTER || code === Keys.RIGHT) showIntermission();
      else if (code === Keys.BACK) { keepEvening('lobby', 0); endProgramme(); }
      return true;
    }
    if (stage === 'intermission') {
      if (code === Keys.LEFT) interFocus = 0;
      else if (code === Keys.RIGHT) interFocus = 1;
      else if (code === Keys.PLAY) startSecondFeature();
      else if (code === Keys.ENTER) {
        if (interFocus === 0) startSecondFeature();
        else { Evening.forget(); carry = null; endProgramme(); }
        return true;
      } else if (code === Keys.BACK) { keepEvening('intermission', 0); endProgramme(); return true; }
      paint();
      return true;
    }
    if (gOpen) {
      if (code === Keys.UP) { if (gIndex > 0) gIndex--; scrollGenres(); }
      else if (code === Keys.DOWN) { if (gIndex < gChoices.length - 1) gIndex++; scrollGenres(); }
      else if (code === Keys.ENTER) { chooseGenre(); return true; }
      else if (code === Keys.BACK || code === Keys.LEFT || code === Keys.RIGHT) { closeGenres(); return true; }
      paint();
      return true;
    }
    if (code === Keys.BACK) {
      if (st === 'loading' || st === 'preloading' || st === 'spinning' || st === 'beat' || st === 'swapping') { cancelSpin(); return true; }
      if (st === 'landed' || st === 'paired' || st === 'problem') { showIdle(); return true; }
      App.pop();
      return true;
    }
    // the remote's Play key: the film that landed, or the double feature of a pair
    if (code === Keys.PLAY || code === Keys.PLAYPAUSE) {
      if (st === 'landed') play();
      else if (st === 'paired' && !carry && !stage) playDouble();
      return true;
    }
    if (row === 'bar') {
      if (code === Keys.LEFT && barIndex > 0) barIndex--;
      else if (code === Keys.RIGHT && barIndex < barBtns.length - 1) barIndex++;
      else if (code === Keys.DOWN) row = 'pills';
      else if (code === Keys.ENTER) { barPress(); return true; }
    } else if (row === 'channels') {
      if (channels) channels.onKey(code);
      return true;
    } else if (row === 'pills') {
      if (code === Keys.LEFT && pillIndex > 0) pillIndex--;
      else if (code === Keys.RIGHT && pillIndex < pills.length - 1) pillIndex++;
      else if (code === Keys.UP) row = 'bar';
      else if (code === Keys.DOWN) {
        if (st === 'channels') { if (channels && channels.focusable()) { row = 'channels'; channels.enter(); } }
        else if (hasMoods()) row = 'moods';
        else if (hasButtons()) row = 'buttons';
      } else if (code === Keys.ENTER) { pressPill(); return true; }
    } else if (row === 'moods') {
      if (code === Keys.LEFT && moodIndex > 0) moodIndex--;
      else if (code === Keys.RIGHT && moodIndex < moodBtns.length - 1) moodIndex++;
      else if (code === Keys.UP) row = 'pills';
      else if (code === Keys.DOWN && hasButtons()) row = 'buttons';
      else if (code === Keys.ENTER) { pressMood(); return true; }
    } else if (row === 'buttons') {
      if (code === Keys.LEFT && btnIndex > 0) btnIndex--;
      else if (code === Keys.RIGHT && btnIndex < buttons.length - 1) btnIndex++;
      else if (code === Keys.UP) row = hasMoods() ? 'moods' : 'pills';
      else if (code === Keys.ENTER) { pressButton(); return true; }
    }
    paint();
    return true;
  };

  me.onResume = function () {
    launching = false;
    stopTimer('launch');
    if (dead) return;
    // back from a channel's player: the channel stops and the page offers to carry on
    if (st === 'channels' && channels && channels.playing()) {
      channels.back();
      row = 'channels';
      paint();
      return;
    }
    // back from one of the evening's films
    if (stage === 'film1' || stage === 'film2') { backFromFilm(); paint(); return; }
    paint();
    // back from the player: the trailer box plays again
    if (st === 'landed') loadTrailer();
  };

  me.destroy = function () {
    dead = true;
    run++;
    for (var k in timers) if (timers.hasOwnProperty(k)) stopTimer(k);
    stopTrailer();
    stopLobby();
    Roul.screenSaver(true);
    if (channels) channels.destroy();
    clearInterval(barTimer);
  };

  me.onShow = function () {
    var made = TopBar.create(bar, 'roulette');   // the same pills as Home, this one lit
    barBtns = made.btns;
    barTimer = made.timer;
    barIndex = 0;
    barBtns.forEach(function (b, i) { if (b.act === 'roulette') barIndex = i; });
    show(gmenu, false);
    show(pair, false);
    show(result, false);
    clearReel();
    Roul.genres().catch(function () { /* the picker asks again */ });
    // an evening left part-way comes back in the double feature, ready to carry on
    carry = Evening.load();
    if (carry) kept.mode = 'double';
    buildPills();
    row = 'pills';
    pillIndex = modeIndex();
    wantButtons = true;
    paint();
    if (carry) restoreEvening(); else startSpin();
  };

  return me;
};
