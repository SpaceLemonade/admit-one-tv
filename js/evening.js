/* Double feature: the pairing rule (docs/admit-one-rules.md, "Double feature") and the evening kept on
 * this TV so it can be carried on. Used by js/roulette.js; the data helpers (pool, entry) are Roul's.
 *
 * The saved evening (localStorage 'admitone.evening', one at a time, for one server and user):
 *   { server, userId, savedAt (ms), stage: film1 | lobby | intermission | film2, position (seconds,
 *     0 = no place kept), reason, first, second: { id, type, name, year, minutes, tag, directors },
 *     reel: up to 8 more posters [{ id, tag }] to dress the reel when the pair comes back }
 * Forgotten after 12 hours, when the second film is done, by End the evening, Spin again on the
 * carry-on card, a new evening, or an account change (sign out, another user or server). */
var Evening = (function () {
  var KEY = 'admitone.evening';
  var KEEP_MS = 12 * 3600 * 1000;

  function filmToSave(f) {
    return {
      id: f.id, type: f.type || 'Movie', name: f.name, year: f.year || 0, minutes: f.minutes || 0, tag: f.tag || '',
      directors: (f.directors || []).map(function (d) { return { name: d.name }; })
    };
  }

  function savedFilm(s) {
    var f = Roul.entry({ Id: s.id, Type: s.type || 'Movie', Name: s.name || '', ProductionYear: s.year || null,
      RunTimeTicks: s.minutes ? s.minutes * 600000000 : 0, ImageTags: s.tag ? { Primary: s.tag } : {} });
    f.directors = (s.directors || []).map(function (d) { return { id: '', name: d.name || '' }; });
    return f;
  }

  function forget() { Api.lsDel(KEY); }

  /* the saved evening, or null (none, another account's, or too old: an old one is forgotten here) */
  function load() {
    var raw = Api.lsGet(KEY);
    if (!raw) return null;
    var s;
    try { s = JSON.parse(raw); } catch (e) { forget(); return null; }
    if (!s || s.server !== Api.state.server || s.userId !== Api.state.userId || !s.first || !s.second) { forget(); return null; }
    if (Date.now() - (s.savedAt || 0) > KEEP_MS) { forget(); return null; }
    return {
      stage: s.stage || 'film1',
      position: s.position || 0,
      reason: s.reason || '',
      first: savedFilm(s.first),
      second: savedFilm(s.second),
      reel: (s.reel || []).filter(function (r) { return r && r.id; }).map(function (r) {
        return Roul.entry({ Id: r.id, Type: 'Movie', Name: '', ImageTags: r.tag ? { Primary: r.tag } : {} });
      })
    };
  }

  function save(first, second, reason, stage, position, reel) {
    var dressing = [];
    (reel || []).forEach(function (r) {
      if (dressing.length < 8 && r.id !== first.id && r.id !== second.id && r.tag) dressing.push({ id: r.id, tag: r.tag });
    });
    Api.lsSet(KEY, JSON.stringify({
      server: Api.state.server, userId: Api.state.userId, savedAt: Date.now(), stage: stage, position: Math.max(0, Math.round(position || 0)),
      reason: reason, first: filmToSave(first), second: filmToSave(second), reel: dressing
    }));
  }

  /* where the evening stopped, in the words all three apps use */
  function stoppedLine(ev) {
    if (ev.stage === 'lobby' || ev.stage === 'intermission') return 'Stopped at the intermission';
    var film = ev.stage === 'film2' ? ev.second : ev.first;
    if (!(ev.position > 0)) return 'Stopped near the start of ' + film.name;
    return 'Stopped during ' + film.name + ' at ' + Fmt.clock(ev.position * 1000);
  }

  // an account change forgets the evening (and the channel's "Last on"): Api.clearUser is what sign
  // out, a lost sign-in and a server change all go through
  var clearUser = Api.clearUser;
  Api.clearUser = function () {
    forget();
    if (typeof ChannelSession !== 'undefined') ChannelSession.reset();
    return clearUser.apply(Api, arguments);
  };

  return { load: load, save: save, forget: forget, stoppedLine: stoppedLine };
})();

/* Finding the pair (rules: "Picking the first film", "Finding the second film", "The pairing rule") */
var Pairing = (function () {
  var INTERMISSION = 10;
  var ROOM_FOR_SECOND = 80;
  var FIELDS = 'Genres,ProductionYear,RunTimeTicks,People,Overview,OfficialRating';

  /* the longest a film may run; -1 for no limit. firstMinutes < 0: the first film is being picked */
  function limit(lengthIndex, minutesLeft, firstMinutes) {
    if (lengthIndex === 1) return 89;
    if (lengthIndex === 2) return 119;
    if (lengthIndex !== 3) return -1;
    var l = firstMinutes < 0 ? minutesLeft - INTERMISSION - ROOM_FOR_SECOND : minutesLeft - firstMinutes - INTERMISSION;
    return Math.max(0, l);
  }

  /* a test for "in the genre filter": all; a built-in genre read off the film; a curated collection
   * listed once (ids only) */
  function membership(genre) {
    if (!genre) return Promise.resolve({ all: true });
    if (!genre.collection) return Promise.resolve({ all: false, name: genre.name });
    return Api.items({ parentId: genre.id, includeItemTypes: 'Movie', recursive: true, limit: 5000, enableUserData: false,
      enableImages: false, enableTotalRecordCount: false, fields: '' }).then(function (r) {
      var ids = {};
      Roul.itemsOf(r).forEach(function (i) { ids[i.Id] = true; });
      return { all: false, ids: ids };
    });
  }

  function inGenre(m, item) {
    if (m.all) return true;
    if (m.ids) return !!m.ids[item.Id];
    return (item.Genres || []).indexOf(m.name) >= 0;
  }

  function sharedGenre(first, film) {
    for (var i = 0; i < first.genres.length; i++) if (film.genres.indexOf(first.genres[i]) >= 0) return first.genres[i];
    return '';
  }

  function pickOne(list) { return list[Math.floor(Math.random() * list.length)]; }

  /* same director, then a shared genre within ten years, then a shared genre at all */
  function pick(first, pool) {
    var dirs = {};
    first.directors.forEach(function (d) { dirs[d.id] = d.name; });
    var byDirector = [];
    pool.forEach(function (film) {
      for (var i = 0; i < film.directors.length; i++) {
        if (dirs.hasOwnProperty(film.directors[i].id)) { byDirector.push({ film: film, reason: 'Both directed by ' + film.directors[i].name }); return; }
      }
    });
    if (byDirector.length) return pickOne(byDirector);
    var near = [], loose = [];
    pool.forEach(function (film) {
      var g = sharedGenre(first, film);
      if (!g) return;
      loose.push({ film: film, reason: 'Both ' + g });
      if (first.year && film.year) {
        var apart = Math.abs(film.year - first.year);
        if (apart <= 10) {
          var span = apart === 0 ? 'both from ' + film.year : (apart === 1 ? 'a year apart' : apart + ' years apart');
          near.push({ film: film, reason: 'Both ' + g + ', ' + span });
        }
      }
    });
    if (near.length) return pickOne(near);
    if (loose.length) return pickOne(loose);
    return null;
  }

  /* { found, first, second, reason } for a first film; rejects on a network failure */
  function find(firstId, opts, member, excludeId) {
    return Api.get('/Items/' + firstId, { query: { fields: FIELDS } }).then(function (full) {
      var first = Roul.entry(full);
      var common = { includeItemTypes: 'Movie', recursive: true, limit: 200, imageTypeLimit: 1, enableImageTypes: 'Primary', enableTotalRecordCount: false };
      var asks = [];
      var k;
      if (first.directors.length) {
        var byThem = { personIds: first.directors.map(function (d) { return d.id; }).join(','), fields: FIELDS };
        for (k in common) byThem[k] = common[k];
        asks.push(Api.items(byThem));
      }
      if (first.genres.length) {
        // no People here: with it this request took ten seconds on the Pi
        var alike = { genres: first.genres.join('|'), sortBy: 'Random', fields: 'Genres,ProductionYear,RunTimeTicks,Overview,OfficialRating' };
        for (k in common) alike[k] = common[k];
        asks.push(Api.items(alike));
      }
      return Promise.all(asks).then(function (answers) {
        var max = limit(opts.lengthIndex, opts.minutesLeft, first.minutes);
        var seen = {}, pool = [];
        answers.forEach(function (a) {
          Roul.itemsOf(a).forEach(function (it) {
            if (seen[it.Id]) return;
            seen[it.Id] = true;
            if (it.Id === first.id || it.Id === excludeId || it.Type !== 'Movie') return;
            if (!it.ImageTags || !it.ImageTags.Primary) return;
            if (!Roul.fits(it, max) || !inGenre(member, it)) return;
            pool.push(Roul.entry(it));
          });
        });
        var p = pick(first, pool);
        if (!p) return { found: false, first: first };
        var second = p.film;
        // a film found by genre came without its credits: its director for the billing
        if (second.directors.length) return { found: true, first: first, second: second, reason: p.reason };
        return Api.get('/Items/' + second.id, { query: { fields: 'People' } }).then(function (c) {
          second.directors = Roul.directorsOf(c);
        }, function () { /* billed without a director */ }).then(function () {
          return { found: true, first: first, second: second, reason: p.reason };
        });
      });
    });
  }

  /* opts: genre, lengthIndex, minutesLeft. Resolves { problem: 'empty' | 'nopair' } or
   * { first, second, reason, firsts } */
  function double(opts) {
    return Roul.pool(opts.genre, limit(opts.lengthIndex, opts.minutesLeft, -1), true).then(function (firsts) {
      if (!firsts.length) return { problem: 'empty' };
      return membership(opts.genre).then(function (member) {
        var candidates = firsts.slice(0, 4);
        var at = 0;
        var tryNext = function () {
          if (at >= candidates.length) return { problem: 'nopair' };
          return find(candidates[at++].id, opts, member, '').then(function (p) {
            if (!p.found) return tryNext();
            return { first: p.first, second: p.second, reason: p.reason, firsts: firsts };
          });
        };
        return tryNext();
      });
    });
  }

  /* Swap second: the same first film, another second (not excludeId). Resolves { found, second, reason } */
  function swap(opts, firstId, excludeId) {
    return membership(opts.genre).then(function (member) { return find(firstId, opts, member, excludeId); });
  }

  return { double: double, swap: swap, limit: limit, pick: pick };
})();
