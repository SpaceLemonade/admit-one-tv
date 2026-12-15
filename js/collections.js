/* Collections: film series built from the library, as the Roku channel does it. Every film's
 * TmdbCollection id groups the films; two or more different films make a collection. Names come from the
 * catalogue through the server (POST /Items/RemoteSearch/BoxSet, four at a time, each asked once and then
 * kept; a name that can't be had is guessed from the films' titles and asked again on a later visit).
 * Posters: the server owner's pick (/web/admit-one/collection-art/index.json), else the catalogue's
 * (w342), else the first film's. The worked-out list is saved in localStorage per server and user: the
 * saved copy draws at once, and the fresh list replaces it in place (focus stays on the same collection).
 * Pressing OK opens the collection's films in the same grid; Back returns to the same collection. */
var Collections = (function () {
  var VERSION = 1;
  var LOOKUPS_AT_ONCE = 4;
  var POSTER_W = 230, POSTER_H = 345;

  function hash(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(16);
  }

  /* '' when nobody is signed in */
  function cacheKey(suffix) {
    var st = Api.state;
    if (!st.server || !st.userId) return '';
    return 'admitone.collections.' + hash(st.server + '|' + st.userId) + (suffix || '');
  }

  /* the top bar shows the pill unless the last look found none (before the first look it shows) */
  function pillWanted() {
    var k = cacheKey('.any');
    return !k || Api.lsGet(k) !== '0';
  }

  function readSaved() {
    var empty = { groups: null, names: {}, chosen: {} };
    var k = cacheKey();
    if (!k) return empty;
    try {
      var d = JSON.parse(Api.lsGet(k));
      if (!d || d.version !== VERSION) return empty;
      return { groups: d.groups || null, names: d.names || {}, chosen: d.chosen || {} };
    } catch (e) { return empty; }
  }

  function writeSaved(groups, names, chosen) {
    var k = cacheKey();
    if (k) Api.lsSet(k, JSON.stringify({ version: VERSION, groups: groups, names: names, chosen: chosen }));
  }

  /* "Die Hard Collection" reads "Die Hard" */
  function shortName(name) {
    var s = String(name || '').replace(/\s+collection$/i, '').replace(/^\s+|\s+$/g, '');
    return s || name || '';
  }

  /* sorted by the short name, a leading the / a / an ignored */
  function sortKey(name) { return shortName(name).toLowerCase().replace(/^(the|a|an)\s+/, ''); }

  function startsWith(words, start, n) {
    if (words.length < n) return false;
    for (var i = 0; i < n; i++) if (words[i].toLowerCase() !== start[i].toLowerCase()) return false;
    return true;
  }

  /* a name from the films' titles (oldest first): the words most of them begin with ("Die Hard"),
   * else the first film's title */
  function guessName(titles) {
    if (!titles.length) return '';
    var all = titles.map(function (t) {
      return String(t).split(/\s+/).map(function (w) { return w.replace(/[:,\-–]+$/, ''); }).filter(Boolean);
    });
    var best = [];
    all.forEach(function (words) {
      var n = words.length;
      while (n > best.length) {
        if (!/^[0-9]+$/.test(words[n - 1])) {
          var matches = 0;
          all.forEach(function (o) { if (startsWith(o, words, n)) matches++; });
          if (matches * 5 >= all.length * 3) { best = words.slice(0, n); break; }
        }
        n--;
      }
    });
    var loose = { the: 1, a: 1, an: 1, of: 1, and: 1, 'in': 1, to: 1, '&': 1 };
    while (best.length && loose[best[best.length - 1].toLowerCase()]) best.pop();
    return best.length ? best.join(' ') : titles[0];
  }

  /* [{ tmdbId, films: [{ id, name, year, tag }] }] from the server, or a rejection */
  function fetchGroups() {
    return Api.get('/Items', { timeout: 40000, query: {
      includeItemTypes: 'Movie', recursive: true, fields: 'ProviderIds,ProductionYear', sortBy: 'PremiereDate,SortName',
      enableUserData: false, enableImageTypes: 'Primary', imageTypeLimit: 1, enableTotalRecordCount: false
    } }).then(function (r) {
      if (!r || !r.Items) throw new Error('no items');
      var by = {}, order = [];
      r.Items.forEach(function (it) {
        var ids = it.ProviderIds;
        var cid = ids && ids.TmdbCollection;
        if (!cid) return;
        if (!by[cid]) { by[cid] = { tmdbId: cid, films: [], distinct: {} }; order.push(cid); }
        var g = by[cid];
        g.distinct[ids.Tmdb || it.Id] = true;
        g.films.push({ id: it.Id, name: it.Name || '', year: it.ProductionYear ? String(it.ProductionYear) : '', tag: it.ImageTags && it.ImageTags.Primary || '' });
      });
      var groups = [];
      order.forEach(function (cid) {
        if (Object.keys(by[cid].distinct).length >= 2) groups.push({ tmdbId: cid, films: by[cid].films });
      });
      return groups;
    });
  }

  /* the owner's picks, by collection id -> poster URL; nothing when there are none */
  function fetchChosen() {
    var folder = '/web/admit-one/collection-art';
    return Api.get(folder + '/index.json', { auth: false, timeout: 8000 }).then(function (idx) {
      var out = {}, posters = idx && idx.posters;
      if (!posters) return out;
      for (var id in posters) {
        if (!posters.hasOwnProperty(id)) continue;
        var p = posters[id];
        if (!p || !p.file) continue;
        out[id] = Api.state.server + folder + '/' + p.file + (p.v !== undefined && p.v !== null && p.v !== '' ? '?v=' + p.v : '');
      }
      return out;
    }, function () { return {}; });
  }

  function filmPoster(f) { return f.tag ? Api.imageUrl(f.id, 'Primary', POSTER_W, POSTER_H, f.tag) : ''; }

  /* what the page shows, from the groups, saved names and chosen posters */
  function build(groups, names, chosen) {
    var list = groups.map(function (g) {
      var known = names[g.tmdbId];
      var name = known && known.name ? known.name : guessName(g.films.map(function (f) { return f.name; }));
      var poster = chosen[g.tmdbId] || (known && known.poster) || '';
      var films = g.films.map(function (f) { return { Id: f.id, Name: f.name, Type: 'Movie', year: f.year, poster: filmPoster(f) }; });
      return { tmdbId: g.tmdbId, name: name, key: sortKey(name), poster: poster, fallback: films[0] ? films[0].poster : '', films: films };
    });
    list.sort(function (a, b) { return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0); });
    return list;
  }

  function lookupBody(id) {
    return { SearchInfo: { ProviderIds: { Tmdb: id }, IsAutomated: false }, ItemId: '00000000-0000-0000-0000-000000000000', IncludeDisabledProviders: false };
  }

  /* the first answer with a name: { name, poster }, or null */
  function firstNamed(answers) {
    if (!Array.isArray(answers)) return null;
    for (var i = 0; i < answers.length; i++) {
      if (answers[i] && answers[i].Name) {
        var poster = String(answers[i].ImageUrl || '').replace('https://image.tmdb.org/t/p/original/', 'https://image.tmdb.org/t/p/w342/');
        return { name: answers[i].Name, poster: poster };
      }
    }
    return null;
  }

  /* ask the catalogue for the missing names, four at a time; onName(id, found) as each comes in;
   * resolves when done. A refusal (only an administrator may ask) ends it: guessed names stay and are
   * asked again on a later visit. isDead() ends it when the page is gone. */
  function lookUpNames(missing, onName, isDead) {
    return new Promise(function (resolve) {
      var next = 0, running = 0, refused = false;
      function pump() {
        if (isDead() || refused || next >= missing.length) { if (running === 0) resolve(); return; }
        while (running < LOOKUPS_AT_ONCE && next < missing.length && !refused) {
          (function (id) {
            running++;
            Api.post('/Items/RemoteSearch/BoxSet', { body: lookupBody(id), timeout: 10000, noRedirect: true }).then(function (r) {
              running--;
              var found = firstNamed(r);
              if (found && !isDead()) onName(id, found);
              pump();
            }, function (err) {
              running--;
              if (err && (err.status === 401 || err.status === 403)) refused = true;
              pump();
            });
          })(missing[next++]);
        }
      }
      pump();
    });
  }

  return { pillWanted: pillWanted, shortName: shortName, guessName: guessName, readSaved: readSaved, writeSaved: writeSaved, cacheKey: cacheKey,
    fetchGroups: fetchGroups, fetchChosen: fetchChosen, build: build, lookUpNames: lookUpNames };
})();

TopBar.routes.collections = { screen: 'collections' };

App.screens.collections = function () {
  var screen = el('div', 'screen col');
  var me = { el: screen };
  var bar = el('div', 'bar');
  var headingEl = el('div', 'lg-heading');
  var noteEl = el('div', 'lg-note wide');
  var msgEl = el('div', 'lg-msg');
  var grid = new PosterGrid({ info: info });
  [grid.el, bar, headingEl, noteEl, msgEl].forEach(function (n) { screen.appendChild(n); });
  var tb = TopBar.create(bar, 'collections');
  var barBtns = tb.btns, barAt = 0;
  barBtns.forEach(function (b, i) { if (b.act === 'collections') barAt = i; });

  var zone = 'grid';           // 'bar' | 'grid'
  var mode = 'collections';    // 'collections' | 'films'
  var cols = [];               // the collections, in order
  var byId = {};
  var current = -1;            // the collection whose films are open, else the last one opened
  var groups = null, names = {}, chosen = {};
  var dead = false, dirty = false;

  function info(item) {
    if (item.films) return { title: Collections.shortName(item.name), img: item.poster || item.fallback, alt: item.fallback, played: false, pct: 0 };
    return { title: item.Name, img: item.poster, played: false, pct: 0 };
  }

  function setMessage(t) { msgEl.textContent = t || ''; msgEl.style.display = t ? 'block' : 'none'; }

  function paint() {
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', zone === 'bar' && i === barAt); });
    grid.setFocused(zone === 'grid');
    var it = zone === 'grid' ? grid.selected() : null;
    if (it) {
      headingEl.textContent = (it.films ? Collections.shortName(it.name) : it.Name).toUpperCase();
      noteEl.textContent = it.films ? it.films.length + ' films' : (it.year || '');
    } else if (mode === 'films' && cols[current]) {
      headingEl.textContent = Collections.shortName(cols[current].name).toUpperCase();
      noteEl.textContent = cols[current].films.length + ' films';
    } else {
      headingEl.textContent = 'COLLECTIONS';
      noteEl.textContent = cols.length ? cols.length + ' items' : '';
    }
  }

  function showCollections(focusId) {
    mode = 'collections';
    var at = grid.index;
    if (focusId !== undefined && byId[focusId] !== undefined) at = byId[focusId];
    grid.setItems(cols, at);
    paint();
  }

  function showFilms(i) {
    current = i;
    mode = 'films';
    grid.setItems(cols[i].films, 0);
    zone = 'grid';
    paint();
  }

  /* a worked-out list (saved copy or fresh) replaces the shown one; focus stays on the same collection */
  function apply(list) {
    var focusId = mode === 'collections' && cols[grid.index] ? cols[grid.index].tmdbId : (cols[current] ? cols[current].tmdbId : undefined);
    cols = list;
    byId = {};
    cols.forEach(function (c, i) { byId[c.tmdbId] = i; });
    if (mode === 'films') {
      var back = focusId !== undefined && byId[focusId] !== undefined ? byId[focusId] : -1;
      if (back < 0) { showCollections(); } else { current = back; }
    }
    if (!cols.length) {
      setMessage('No film series with two or more films yet.');
      grid.setItems([], 0);
      zone = 'bar'; paint();
      return;
    }
    setMessage('');
    if (mode === 'collections') showCollections(focusId);
  }

  function onName(id, found) {
    names[id] = found;
    dirty = true;
    var i = byId[id];
    if (i === undefined) return;
    var c = cols[i];
    c.name = found.name;
    // (the order stays until the next visit)
    if (!chosen[id] && found.poster) c.poster = found.poster;
    if (mode === 'collections') grid.refreshCard(i);
    paint();
  }

  function save() { if (groups) { Collections.writeSaved(groups, names, chosen); dirty = false; } }

  me.onShow = function () {
    var saved = Collections.readSaved();
    names = saved.names; chosen = saved.chosen;
    if (saved.groups && saved.groups.length) {
      groups = saved.groups;
      apply(Collections.build(groups, names, chosen));
    } else {
      setMessage('Finding collections…');
      paint();
    }
    Promise.all([Collections.fetchGroups(), Collections.fetchChosen()]).then(function (r) {
      if (dead) return;
      groups = r[0]; chosen = r[1];
      Api.lsSet(Collections.cacheKey('.any'), groups.length ? '1' : '0');
      apply(Collections.build(groups, names, chosen));
      save();
      var missing = [];
      groups.forEach(function (g) { if (!names[g.tmdbId]) missing.push(g.tmdbId); });
      if (!missing.length) return;
      return Collections.lookUpNames(missing, onName, function () { return dead; }).then(function () { if (dirty) save(); });
    }, function () {
      if (dead) return;
      if (!cols.length) { setMessage('The collections could not be loaded.'); zone = 'bar'; paint(); }
    });
  };

  me.onKey = function (code) {
    if (zone === 'bar') {
      if (code === Keys.LEFT) barAt = Math.max(0, barAt - 1);
      else if (code === Keys.RIGHT) barAt = Math.min(barBtns.length - 1, barAt + 1);
      else if (code === Keys.DOWN) { if (cols.length) zone = 'grid'; }
      else if (code === Keys.ENTER) {
        if (barBtns[barAt].act === 'collections') { if (mode === 'films' && cols[current]) { showCollections(cols[current].tmdbId); zone = 'grid'; } }
        else if (!TopBar.go(barBtns[barAt].act, 'collections')) App.toast('Coming soon', 1800);
      } else return false;
      paint();
      return true;
    }
    var moved = false;
    if (code === Keys.LEFT) moved = grid.move(-1, 0);
    else if (code === Keys.RIGHT) moved = grid.move(1, 0);
    else if (code === Keys.DOWN) moved = grid.move(0, 1);
    else if (code === Keys.UP) { if (!(moved = grid.move(0, -1))) zone = 'bar'; }
    else if (code === Keys.ENTER) {
      var it = grid.selected();
      if (!it) return true;
      if (it.films) showFilms(grid.index); else openTitle(it);
      return true;
    } else if (code === Keys.BACK) {
      if (mode === 'films') { showCollections(cols[current] ? cols[current].tmdbId : undefined); return true; }
      return false;
    } else return false;
    paint();
    return true;
  };

  me.destroy = function () {
    dead = true;
    clearInterval(tb.timer);
    if (dirty) save();
    grid.releaseAll();
  };

  return me;
};
