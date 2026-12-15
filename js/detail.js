/* Title pages: a film page and a series page share this screen. Focus is either the button strip or a
 * card in one of the rows below it; the page slides up so the focused row sits on a fixed line.
 * Back (handled by the app) pops to the card on the previous screen that opened this one. */
App.screens.detail = function (params) {
  var ROWS_TOP = 700;      // first row's title line
  var ROW_GAP = 40;
  var FIXED_LINE = 190;
  var FIELDS = 'Overview,Genres,People,ProductionYear,OfficialRating,RunTimeTicks,RemoteTrailers,LocalTrailerCount,ChildCount,ProviderIds,MediaStreams,MediaSources';
  var LIST_FIELDS = 'ProductionYear,OfficialRating,RunTimeTicks,ChildCount,Overview';
  var IMG = { imageTypeLimit: 1, enableImageTypes: 'Primary,Backdrop,Thumb' };

  var screen = el('div', 'screen detail');
  var me = { el: screen };
  var art = el('div', 'd-art');
  var artImg = el('img');
  artImg.onload = function () { artImg.className = 'ld'; };
  art.appendChild(artImg);
  var dim = el('div', 'd-dim');
  var page = el('div', 'page');
  screen.appendChild(art);
  screen.appendChild(el('div', 'd-fade-l'));
  screen.appendChild(el('div', 'd-fade-b'));
  screen.appendChild(dim);
  screen.appendChild(page);

  var titleEl = el('div', 'd-title');
  var metaEl = el('div', 'd-meta');
  var genresEl = el('div', 'd-genres');
  var btnsEl = el('div', 'd-btns');
  var overviewEl = el('div', 'd-ov');
  var creditsEl = el('div', 'd-credits');
  [titleEl, metaEl, genresEl, btnsEl, overviewEl, creditsEl].forEach(function (n) { page.appendChild(n); });

  var item = null;          // the film or series
  var isSeries = false;
  var buttons = [];         // [{ el, act }]
  var focus = { zone: 'buttons', btn: 0, row: 0 };
  var rows = [];            // [{ id, row, top, hidden }]
  var scrollY = 0;
  var dead = false;
  var nextUp = null;        // series: the next episode to watch
  var seasons = [];
  var season = null;        // series: the chosen season
  var epRec = null;

  /* ---- loading ---- */
  function q(extra) {
    var o = { fields: LIST_FIELDS }, k;
    for (k in IMG) o[k] = IMG[k];
    for (k in extra) o[k] = extra[k];
    return o;
  }
  function itemsOf(r) { return Array.isArray(r) ? r : (r && r.Items) || []; }
  function ud() { return item.UserData || (item.UserData = {}); }

  me.onShow = function () {
    App.busy(true);
    var id = params.id;
    Api.get('/Items/' + id, { query: { fields: FIELDS } }).then(function (it) {
      if (dead) return null;
      if (it.Type === 'Episode' && it.SeriesId) return Api.get('/Items/' + it.SeriesId, { query: { fields: FIELDS } });
      return it;
    }).then(function (it) {
      if (dead || !it) return;
      item = it;
      isSeries = it.Type === 'Series';
      return isSeries ? loadSeries() : loadFilm();
    }).then(function () {
      App.busy(false);
      if (dead || !item) return;
      paintAll();
      loadDiscoverSimilar();
    }, function (err) {
      App.busy(false);
      if (dead) return;
      App.toast(Api.friendly(err), 4000);
      if (!item) App.pop();
    });
  };

  function loadFilm() {
    var similar = Api.get('/Items/' + item.Id + '/Similar', { query: q({ limit: 20 }) }).then(itemsOf).catch(function () { return []; });
    return similar.then(function (sim) {
      if (dead) return;
      var cast = (item.People || []).filter(function (p) { return p.Name; }).slice(0, 30);
      cast = cast.map(function (p) { return { Id: p.Id, Name: p.Name, Role: p.Role || p.Type, PrimaryImageTag: p.PrimaryImageTag, Type: 'Person' }; });
      addRow('cast', 'Cast & crew', 'person', cast);
      addRow('similar', 'More like this', 'poster', sim);
    });
  }

  function loadSeries() {
    var sid = item.Id;
    var seasonsP = Api.get('/Shows/' + sid + '/Seasons', { query: q({ fields: 'ChildCount' }) }).then(itemsOf);
    var nextP = Api.get('/Shows/NextUp', { query: q({ seriesId: sid, limit: 1 }) }).then(itemsOf).catch(function () { return []; });
    return Promise.all([seasonsP, nextP]).then(function (all) {
      if (dead) return;
      seasons = all[0];
      nextUp = all[1][0] || null;
      var first = null;
      seasons.forEach(function (s) { if (!first && s.IndexNumber > 0) first = s; });
      first = first || seasons[0] || null;
      season = first;
      if (nextUp) seasons.forEach(function (s) { if (s.Id === nextUp.SeasonId) season = s; });
      addRow('seasons', 'Seasons', 'season', seasons);
      addRow('nextup', 'Next up', 'episode', nextUp ? [nextUp] : []);
      epRec = addRow('episodes', season ? season.Name : 'Episodes', 'episode', []);
      return season ? loadEpisodes() : null;
    });
  }

  function loadEpisodes() {
    return Api.get('/Shows/' + item.Id + '/Episodes', { query: q({ seasonId: season.Id }) }).then(itemsOf).then(function (eps) {
      if (dead) return;
      epRec.row.titleEl.textContent = season.Name;
      var at = 0;
      if (nextUp) eps.forEach(function (e, i) { if (e.Id === nextUp.Id) at = i; });
      epRec.row.index = at;
      epRec.row.setItems(eps);
      epRec.hidden = eps.length === 0;
      relayout();
    });
  }

  function addRow(id, title, kind, items) {
    var rec = { id: id, hidden: !items.length };
    rec.row = new Row({ kind: kind, title: title, items: items });
    rows.push(rec);
    page.appendChild(rec.row.el);
    return rec;
  }

  function loadDiscoverSimilar() {
    if (typeof Seerr === 'undefined' || typeof SeerrRow === 'undefined') return;
    Seerr.init().then(function () {
      if (!dead && !isSeries && canOffer4kUpgrade() && !buttons.some(function (b) { return b.act === 'upgrade4k'; })) {
        buildButtons();
        paintFocus();
      }
    });
    var pids = (item && item.ProviderIds) || {};
    var tmdbId = pids.Tmdb || pids.tmdb;
    if (!tmdbId) return;
    Seerr.recommendations(isSeries ? 'tv' : 'movie', tmdbId).then(function (list) {
      if (dead || !list || !list.length) return;
      var srow = new SeerrRow({ title: 'Discover similar · Request via Seerr', items: list });
      srow.el.classList.add('d-srow');
      var rec = { id: 'seerr_similar', hidden: false, row: srow };
      rows.push(rec);
      page.appendChild(srow.el);
      relayout();
      paintFocus();
    }, function () { /* Seerr unreachable or unconfigured: skip quietly */ });
  }

  /* ---- drawing ---- */
  function paintAll() {
    titleEl.textContent = (item.Name || '').toUpperCase();
    var meta = [];
    if (item.ProductionYear) meta.push(el('span', '', String(item.ProductionYear)));
    if (item.OfficialRating) meta.push(el('span', 'chip', item.OfficialRating));
    if (!isSeries && item.RunTimeTicks) meta.push(el('span', '', Fmt.runtime(item.RunTimeTicks)));
    if (isSeries && seasons.length) meta.push(el('span', '', seasons.length + (seasons.length === 1 ? ' season' : ' seasons')));
    var qual = App.formatQuality(item);
    if (qual) meta.push(el('span', 'chip qual' + (qual.is4k ? ' is-4k' : ''), qual.text));
    meta.forEach(function (m, i) {
      if (i) metaEl.appendChild(el('span', 'sep', '·'));
      metaEl.appendChild(m);
    });
    genresEl.textContent = (item.Genres || []).join(', ');
    overviewEl.textContent = item.Overview || '';
    var dirs = (item.People || []).filter(function (p) { return p.Type === 'Director'; }).map(function (p) { return p.Name; });
    if (!isSeries && dirs.length) {
      creditsEl.appendChild(el('span', 'lbl', 'Directed by'));
      creditsEl.appendChild(el('span', '', dirs.join(', ')));
    }
    var bd = Api.img(item, 'backdrop', 1920, 1080);
    if (bd) artImg.src = bd;
    buildButtons();
    relayout();
    paintFocus();
  }

  function addButton(opts, act) {
    var b = UI.button(opts);
    btnsEl.appendChild(b);
    buttons.push({ el: b, act: act });
    return b;
  }

  function resumeTicks() { return ud().PlaybackPositionTicks > 0 ? ud().PlaybackPositionTicks : 0; }

  function buildButtons() {
    btnsEl.innerHTML = '';
    buttons = [];
    if (isSeries) {
      if (nextUp) addButton({ text: 'Play next up', icon: 'play' }, 'next').classList.add('primary');
      else if (seasons.length) addButton({ text: 'Play', icon: 'play' }, 'first').classList.add('primary');
      if (nextUp && seasons.length) addButton({ text: 'Play from the start', icon: 'restart' }, 'first');
    } else if (resumeTicks()) {
      addButton({ text: 'Resume', icon: 'resume' }, 'resume').classList.add('primary');
      addButton({ text: 'From the start', icon: 'restart' }, 'start');
    } else {
      addButton({ text: 'Play', icon: 'play' }, 'start').classList.add('primary');
    }
    if (!isSeries && item.LocalTrailerCount > 0) addButton({ text: 'Trailer', icon: 'trailer' }, 'trailer');
    if (!isSeries && canOffer4kUpgrade()) addButton({ text: 'Upgrade to 4K', icon: 'plus' }, 'upgrade4k');
    var w = addButton({ icon: 'check', round: true }, 'watched');
    if (ud().Played) w.classList.add('on');
    var h = addButton({ icon: 'heart', round: true }, 'fav');
    if (ud().IsFavorite) h.classList.add('on');
    focus.btn = Math.min(focus.btn, buttons.length - 1);
  }

  function relayout() {
    var y = ROWS_TOP;
    rows.forEach(function (r) {
      r.row.el.style.display = r.hidden ? 'none' : '';
      if (r.hidden) return;
      r.top = y;
      r.row.el.style.transform = 'translate3d(0,' + y + 'px,0)';
      y += r.row.height() + ROW_GAP;
    });
    scrollNow();
  }

  function visRows() { return rows.filter(function (r) { return !r.hidden; }); }

  function scrollNow() {
    var y = 0;
    var rec = focus.zone === 'row' ? visRows()[focus.row] : null;
    if (rec) y = rec.top - FIXED_LINE;
    scrollY = y;
    page.style.transform = 'translate3d(0,' + (-y) + 'px,0)';
    dim.classList.toggle('on', y > 0);
    rows.forEach(function (r) {
      if (r.hidden) { r.row.setActive(false); return; }
      r.row.setActive(r.top + r.row.height() > y - 400 && r.top < y + 1080 + 400);
    });
  }

  function paintFocus() {
    buttons.forEach(function (b, i) { b.el.classList.toggle('f', focus.zone === 'buttons' && i === focus.btn); });
    var vr = visRows();
    rows.forEach(function (r) { r.row.setFocus(focus.zone === 'row' && vr[focus.row] === r); });
    scrollNow();
  }

  /* ---- actions ---- */
  function play(id, ticks) {
    App.push('player', { itemId: id, startTicks: ticks || 0 });
  }

  function firstEpisode() {
    var s = null;
    seasons.forEach(function (x) { if (!s && x.IndexNumber > 0) s = x; });
    s = s || seasons[0];
    if (!s) return;
    App.wait(Api.get('/Shows/' + item.Id + '/Episodes', { query: q({ seasonId: s.Id, limit: 1 }) }).then(itemsOf)).then(function (eps) {
      if (eps[0]) play(eps[0].Id, 0);
      else App.toast('There is nothing to play yet.');
    }, function (err) { App.toast(Api.friendly(err)); });
  }

  function toggle(path, key, btnAct) {
    var on = !ud()[key];
    var call = on ? Api.post(path + item.Id) : Api.del(path + item.Id);
    ud()[key] = on;                     // show the change at once; undo it if the server says no
    buildButtons();
    focus.btn = indexOfAct(btnAct);
    paintFocus();
    call.catch(function (err) {
      ud()[key] = !on;
      if (dead) return;
      buildButtons();
      focus.btn = indexOfAct(btnAct);
      paintFocus();
      App.toast(Api.friendly(err));
    });
  }

  function indexOfAct(a) {
    for (var i = 0; i < buttons.length; i++) if (buttons[i].act === a) return i;
    return 0;
  }

  function canOffer4kUpgrade() {
    if (typeof Seerr === 'undefined' || !Seerr.canUpgrade4k || !Seerr.canUpgrade4k()) return false;
    var pids = (item && item.ProviderIds) || {};
    if (!pids.Tmdb && !pids.tmdb) return false;
    var streams = (item && item.MediaStreams) || [];
    for (var i = 0; i < streams.length; i++) {
      if (streams[i].Type === 'Video' && (streams[i].Width || 0) >= 3000) return false;
    }
    return true;
  }

  function doButton(b) {
    switch (b.act) {
      case 'resume': play(item.Id, resumeTicks()); break;
      case 'start': play(item.Id, 0); break;
      case 'next': play(nextUp.Id, nextUp.UserData && nextUp.UserData.PlaybackPositionTicks || 0); break;
      case 'first': firstEpisode(); break;
      case 'trailer':
        App.wait(Api.get('/Items/' + item.Id + '/LocalTrailers')).then(function (list) {
          if (list && list[0]) App.push('player', { itemId: list[0].Id, startTicks: 0, trailer: true });
          else App.toast('There is no trailer for this one.');
        }, function (err) { App.toast(Api.friendly(err)); });
        break;
      case 'upgrade4k':
        (function () {
          var pids = (item && item.ProviderIds) || {};
          var tmdbId = pids.Tmdb || pids.tmdb;
          if (!tmdbId) return;
          App.wait(Seerr.upgradeTo4k(tmdbId)).then(function (res) {
            App.toast('Switched "' + item.Name + '" to ' + ((res && res.profileName) || '4K') + ' — searching Radarr!', 3800);
          }, function (err) {
            App.toast((err && err.message) || 'Could not start 4K upgrade.', 3600);
          });
        })();
        break;
      case 'watched': toggle('/UserPlayedItems/', 'Played', 'watched'); break;
      case 'fav': toggle('/UserFavoriteItems/', 'IsFavorite', 'fav'); break;
    }
  }

  function chooseSeason(s) {
    season = s;
    var vr = visRows();
    App.wait(loadEpisodes()).then(function () {
      vr = visRows();
      for (var i = 0; i < vr.length; i++) if (vr[i] === epRec) focus.row = i;
      paintFocus();
    }, function (err) { App.toast(Api.friendly(err)); });
  }

  function onCard(rec, it) {
    if (rec.id === 'seerr_similar') {
      var idx = rec.row.index;
      Seerr.openModal(it, { onRequested: function () { rec.row.refreshBadge(idx); } });
      return;
    }
    if (rec.id === 'cast') App.toast('Coming soon', 1800);
    else if (rec.id === 'seasons') chooseSeason(it);
    else if (rec.id === 'nextup' || rec.id === 'episodes') play(it.Id, it.UserData && it.UserData.PlaybackPositionTicks || 0);
    else App.push('detail', { id: it.Id, type: it.Type });
  }

  me.onKey = function (code) {
    if (!item) return code !== Keys.BACK;
    var vr, rec;
    if (focus.zone === 'buttons') {
      if (code === Keys.LEFT && focus.btn > 0) { focus.btn--; paintFocus(); }
      else if (code === Keys.RIGHT && focus.btn < buttons.length - 1) { focus.btn++; paintFocus(); }
      else if (code === Keys.DOWN && visRows().length) { focus.zone = 'row'; focus.row = 0; paintFocus(); }
      else if (code === Keys.ENTER) doButton(buttons[focus.btn]);
      return code !== Keys.BACK;
    }
    vr = visRows(); rec = vr[focus.row];
    if (!rec) { focus.zone = 'buttons'; paintFocus(); return true; }
    if (code === Keys.LEFT) rec.row.move(-1);
    else if (code === Keys.RIGHT) rec.row.move(1);
    else if (code === Keys.DOWN) { if (focus.row < vr.length - 1) { focus.row++; paintFocus(); } }
    else if (code === Keys.UP) {
      if (focus.row > 0) focus.row--; else focus.zone = 'buttons';
      paintFocus();
    } else if (code === Keys.ENTER) {
      var it = rec.row.selected();
      if (it) onCard(rec, it);
    }
    return code !== Keys.BACK;
  };

  /* back from playback: the watched state and resume point may have changed */
  me.onResume = function () {
    if (!item) return;
    Api.get('/Items/' + item.Id, { query: { fields: FIELDS } }).then(function (it) {
      if (dead || !it) return;
      item.UserData = it.UserData;
      buildButtons();
      paintFocus();
      if (!isSeries) return;
      return Promise.all([
        Api.get('/Shows/NextUp', { query: q({ seriesId: item.Id, limit: 1 }) }).then(itemsOf),
        season ? Api.get('/Shows/' + item.Id + '/Episodes', { query: q({ seasonId: season.Id }) }).then(itemsOf) : []
      ]).then(function (all) {
        if (dead) return;
        nextUp = all[0][0] || null;
        for (var i = 0; i < rows.length; i++) if (rows[i].id === 'nextup') { rows[i].hidden = !nextUp; rows[i].row.setItems(nextUp ? [nextUp] : []); }
        if (all[1].length) epRec.row.setItems(all[1]);
        buildButtons();
        relayout();
        paintFocus();
      });
    }).catch(function () { /* keep what is shown */ });
  };

  me.destroy = function () {
    dead = true;
    rows.forEach(function (r) { r.row.destroy(); });
  };

  return me;
};
