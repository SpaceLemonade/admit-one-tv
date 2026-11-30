/* Ticket stubs: every film this user has watched, as a cream ticket stub with a bite out of each
 * side, ADMIT ONE, the title, the day it was watched, a perforation and a serial number. Newest first;
 * the serial counts from the oldest, so a film keeps its number. Look and numbers follow the Roku
 * channel's AdmitStubs / AdmitStubCard. Rows of stubs are recycled and moved with one transform.
 * This file also holds the user menu (opened from the top bar's user icon), see UserMenu below. */
App.screens.stubs = function () {
  var COLS = 3;
  var CELL_W = 592, CELL_H = 260;     // a stub is 560 x 224; the rest is the gap shared round it
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var ROWS_LET = 'ABCDEFGHJKLM';

  var STOCKS = {
    classic: { cls: 'st-classic', trim: '#8F6F3D' },
    rose:    { cls: 'st-rose',    trim: '#A63636' },
    sky:     { cls: 'st-sky',     trim: '#2A5B82' },
    gold:    { cls: 'st-gold',    trim: '#9A6510' },
    amber:   { cls: 'st-amber',   trim: '#AE4719' },
    mint:    { cls: 'st-mint',    trim: '#266B4E' }
  };

  var screen = el('div', 'screen stubs');
  var me = { el: screen };

  /* soft ambient backdrop behind the ticket wall (follows the focused stub) */
  var bg = el('div', 'st-bg');
  var bgImg = el('img');
  bg.appendChild(bgImg);
  bg.appendChild(el('div', 'st-bg-fade'));

  var top = el('div', 'st-top');
  var heading = el('div', 'st-h', 'STUBS');
  var badgesEl = el('div', 'st-badges');
  top.appendChild(heading); top.appendChild(badgesEl);

  var view = el('div', 'st-view');
  var strip = el('div', 'st-strip');
  view.appendChild(strip);
  var message = el('div', 'st-msg', 'Finding your stubs…');
  screen.appendChild(bg); screen.appendChild(top); screen.appendChild(view); screen.appendChild(message);

  var stubs = [];
  var index = 0, firstRow = 0;
  var cards = {};        // film index -> element
  var pool = [];
  var dead = false;
  var bgTimer = null, bgShown = '';

  /* ---- numbers & helpers ---- */
  function pad(n, len) { var s = String(n); while (s.length < len) s = '0' + s; return s; }

  function hashOf(id) {
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 65536;
    return h;
  }

  function tiltOf(id) { return hashOf(id) / 65535 * 4.4 - 2.2; }

  function seatOf(id) {
    var h = hashOf(id + ':seat');
    var scr = (h % 8) + 1;
    var row = ROWS_LET.charAt((h >> 3) % ROWS_LET.length);
    var seat = ((h >> 7) % 24) + 1;
    return 'SCREEN ' + scr + ' · ROW ' + row + ' · SEAT ' + seat;
  }

  function stockOf(genres) {
    var i, g;
    for (i = 0; i < genres.length; i++) {
      g = String(genres[i] || '').toLowerCase();
      if (/horror|thriller|mystery|crime/.test(g)) return STOCKS.rose;
      if (/sci-fi|science fiction|fantasy/.test(g)) return STOCKS.sky;
      if (/animation|documentary|history/.test(g)) return STOCKS.mint;
      if (/action|adventure|war|western/.test(g)) return STOCKS.amber;
      if (/comedy|family|music/.test(g)) return STOCKS.gold;
    }
    return STOCKS.classic;
  }

  function shortGenre(genres) {
    if (!genres || !genres.length) return '';
    var g = String(genres[0] || '');
    if (/science fiction/i.test(g)) return 'SCI-FI';
    return g.toUpperCase();
  }

  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }

  function clock12(d) {
    var h = d.getHours(), m = d.getMinutes();
    if (h === 0 && m === 0 && d.getSeconds() === 0) return '';
    var ap = h >= 12 ? 'PM' : 'AM';
    return (h % 12 || 12) + ':' + pad(m, 2) + ' ' + ap;
  }

  function filmFrom(item) {
    var ud = item.UserData || {};
    var played = ud.LastPlayedDate || '';
    var when = played ? new Date(played) : null;
    if (when && isNaN(when.getTime())) when = null;
    var ticks = item.RunTimeTicks || 0;
    var genres = item.Genres || [];
    var dText = 'DATE UNKNOWN';
    if (when) {
      var tm = clock12(when);
      dText = DAYS[when.getDay()] + ' ' + when.getDate() + ' ' + MONTHS[when.getMonth()] + ' ' + when.getFullYear() + (tm ? ' · ' + tm : '');
    }
    return {
      id: item.Id, raw: item, title: item.Name || '',
      year: item.ProductionYear ? String(item.ProductionYear) : '',
      rating: item.OfficialRating || '',
      favorite: !!ud.IsFavorite,
      playCount: ud.PlayCount || 0,
      played: when ? played : '', when: when,
      day: when ? dayKey(when) : '',
      dateText: dText,
      minutes: Math.floor(ticks / 600000000), ticks: ticks,
      genres: genres, genreTag: shortGenre(genres), stock: stockOf(genres),
      seat: seatOf(item.Id), serial: 0
    };
  }

  function lenText(min) {
    if (min <= 0) return '';
    return min >= 60 ? Math.floor(min / 60) + 'h ' + (min % 60) + 'm' : min + 'm';
  }

  /* films, hours, top genre of this year's stubs, and the longest run of days that each have a film */
  function recapOf(dated) {
    var year = new Date().getFullYear();
    var prefix = year + '-';
    var films = 0, ticks = 0, genreCount = {}, days = {};
    dated.forEach(function (f) {
      if (f.day.indexOf(prefix) !== 0) return;
      films++; ticks += f.ticks; days[f.day] = true;
      f.genres.forEach(function (g) { genreCount[g] = (genreCount[g] || 0) + 1; });
    });
    var topGenre = '';
    for (var g in genreCount) {
      if (!genreCount.hasOwnProperty(g)) continue;
      if (!topGenre || genreCount[g] > genreCount[topGenre] || (genreCount[g] === genreCount[topGenre] && g < topGenre)) topGenre = g;
    }
    var keys = Object.keys(days).sort();
    var best = 0, streak = 0, prev = null;
    keys.forEach(function (k) {
      var p = k.split('-');
      var secs = Date.UTC(+p[0], +p[1] - 1, +p[2]) / 1000;
      streak = prev !== null && secs - prev === 86400 ? streak + 1 : 1;
      if (streak > best) best = streak;
      prev = secs;
    });
    return { year: year, films: films, hours: ticks / 36000000000, topGenre: topGenre, longestStreak: best };
  }

  function oneDecimal(v) { var t = Math.floor(v * 10 + 0.5); return Math.floor(t / 10) + '.' + (t % 10); }

  function addBadge(val, lbl) {
    var b = el('div', 'st-badge');
    b.appendChild(el('b', '', val));
    b.appendChild(el('span', '', lbl));
    badgesEl.appendChild(b);
  }

  function showRecap(r, allCount) {
    heading.textContent = 'STUBS · ' + r.year;
    badgesEl.innerHTML = '';
    addBadge(String(r.films), r.films === 1 ? 'FILM' : 'FILMS');
    addBadge(oneDecimal(r.hours) + 'H', 'WATCHED');
    if (r.topGenre) addBadge(r.topGenre.toUpperCase(), 'TOP GENRE');
    if (r.longestStreak > 0) addBadge(r.longestStreak + (r.longestStreak === 1 ? ' DAY' : ' DAYS'), 'STREAK');
    addBadge(String(allCount), 'ALL TIME');
  }

  /* ---- ambient focused-film backdrop ---- */
  function syncBg() {
    clearTimeout(bgTimer);
    var f = stubs[index];
    if (!f) return;
    bgTimer = setTimeout(function () {
      if (dead) return;
      var url = Api.img(f.raw, 'backdrop', 1280, 720);
      if (url === bgShown) return;
      bgShown = url;
      bgImg.className = '';
      if (!url) { bgImg.removeAttribute('src'); return; }
      bgImg.onload = function () { if (!dead && bgShown === url) bgImg.className = 'ld'; };
      bgImg.onerror = function () { if (bgShown === url) bgImg.className = ''; };
      bgImg.src = url;
    }, 220);
  }

  /* ---- one stub ---- */
  function halves(cls) {
    var w = el('div', cls);
    w.appendChild(el('i', 'l'));
    w.appendChild(el('i', 'r'));
    return w;
  }

  function makeStub() {
    var c = el('div', 'stub');
    var tk = el('div', 'tk');
    var zz = el('div', 'zz');
    zz.appendChild(halves('shadow'));
    zz.appendChild(halves('edge'));
    zz.appendChild(halves('paper'));
    zz.appendChild(el('div', 'frame'));
    zz.appendChild(el('div', 'perf'));

    var pBox = el('div', 'poster');
    var pPh = el('div', 'p-ph');
    var pImg = el('img');
    pBox.appendChild(pPh); pBox.appendChild(pImg);

    var txt = el('div', 'txt');
    var topLine = el('div', 'admit');
    var admitTxt = el('span', 'admit-l', '★ ADMIT ONE ★');
    var genreTxt = el('span', 'admit-g');
    topLine.appendChild(admitTxt); topLine.appendChild(genreTxt);
    var ttl = el('div', 'ttl');
    var meta = el('div', 'meta');
    var dt = el('div', 'dt');
    var seat = el('div', 'seat');
    txt.appendChild(topLine); txt.appendChild(ttl); txt.appendChild(meta); txt.appendChild(dt); txt.appendChild(seat);

    var stamp = el('div', 'stamp');

    var serBox = el('div', 'ser-box');
    var ser = el('div', 'ser');
    var bar = el('div', 'barcode');
    serBox.appendChild(ser); serBox.appendChild(bar);

    zz.appendChild(pBox); zz.appendChild(txt); zz.appendChild(stamp); zz.appendChild(serBox);
    tk.appendChild(zz);
    c.appendChild(tk);
    c._tk = tk; c._pBox = pBox; c._pPh = pPh; c._pImg = pImg;
    c._genre = genreTxt; c._ttl = ttl; c._meta = meta; c._dt = dt; c._seat = seat;
    c._stamp = stamp; c._ser = ser; c._perf = zz.querySelector('.perf');
    return c;
  }

  function applyPose(c, focused) {
    c._tk.style.transform = focused ? 'rotate(0deg) scale(1.06)' : ('rotate(' + c._tilt.toFixed(2) + 'deg) scale(1)');
  }

  function fillStub(c, f, i) {
    var col = i % COLS, row = Math.floor(i / COLS);
    c.className = 'stub ' + f.stock.cls;
    c.style.transform = 'translate3d(' + (col * CELL_W) + 'px,' + (row * CELL_H) + 'px,0)';
    c._tilt = tiltOf(f.id);
    c._filmId = f.id;
    applyPose(c, i === index);

    c._genre.textContent = f.genreTag;
    c._ttl.textContent = f.title.toUpperCase();

    var m = [];
    if (f.year) m.push(f.year);
    if (f.rating) m.push(f.rating);
    var len = lenText(f.minutes);
    if (len) m.push(len);
    c._meta.textContent = m.join('  ·  ');

    c._dt.textContent = f.dateText;
    c._seat.textContent = f.seat;
    c._ser.textContent = f.serial > 0 ? 'NO. ' + pad(f.serial, 6) : 'STUB';
    c._perf.style.backgroundImage =
      'repeating-linear-gradient(to bottom,' + f.stock.trim + ' 0,' + f.stock.trim + ' 8px,transparent 8px,transparent 15px)';

    if (f.favorite && f.playCount > 1) {
      c._stamp.className = 'stamp fav on';
      c._stamp.textContent = '★ FAV · ' + f.playCount + '×';
    } else if (f.favorite) {
      c._stamp.className = 'stamp fav on';
      c._stamp.textContent = '★ FAVORITE';
    } else if (f.playCount > 1) {
      c._stamp.className = 'stamp seen on';
      c._stamp.textContent = 'SEEN ' + f.playCount + '×';
    } else {
      c._stamp.className = 'stamp';
      c._stamp.textContent = '';
    }

    var pUrl = Api.img(f.raw, 'poster', 140, 210);
    c._pImg.className = '';
    c._pPh.textContent = f.title ? f.title.charAt(0).toUpperCase() : '★';
    if (pUrl) {
      c._pBox.classList.remove('noimg');
      c._pImg.onload = function () { if (c._filmId === f.id) c._pImg.className = 'ld'; };
      c._pImg.onerror = function () { if (c._filmId === f.id) c._pBox.classList.add('noimg'); };
      c._pImg.src = pUrl;
    } else {
      c._pBox.classList.add('noimg');
      c._pImg.removeAttribute('src');
    }
  }

  /* ---- drawing the visible rows ---- */
  function layout() {
    var rows = Math.ceil(stubs.length / COLS);
    var lo = Math.max(0, firstRow - 1), hi = Math.min(rows - 1, firstRow + 4);
    var loIdx = lo * COLS, hiIdx = Math.min(stubs.length - 1, (hi + 1) * COLS - 1);
    strip.style.transform = 'translate3d(0,' + (-firstRow * CELL_H) + 'px,0)';
    var k, i;
    for (k in cards) {
      if (!cards.hasOwnProperty(k)) continue;
      i = +k;
      if (i < loIdx || i > hiIdx) { strip.removeChild(cards[k]); pool.push(cards[k]); delete cards[k]; }
    }
    for (i = loIdx; i <= hiIdx; i++) {
      var c = cards[i];
      if (!c) {
        c = pool.pop() || makeStub();
        fillStub(c, stubs[i], i);
        strip.appendChild(c);
        cards[i] = c;
      }
      var foc = i === index;
      c.classList.toggle('f', foc);
      applyPose(c, foc);
    }
    syncBg();
  }

  function moveTo(next) {
    next = clamp(next, 0, stubs.length - 1);
    if (next === index) return;
    var old = cards[index];
    if (old) { old.classList.remove('f'); applyPose(old, false); }
    index = next;
    var row = Math.floor(index / COLS);
    if (row < firstRow) firstRow = row;
    else if (row > firstRow + 2) firstRow = row - 2;
    layout();
  }

  /* ---- loading ---- */
  function load() {
    var p = Api.items({
      includeItemTypes: 'Movie', isPlayed: true, recursive: true, sortBy: 'DatePlayed', sortOrder: 'Descending',
      fields: 'Genres,ProductionYear,OfficialRating', enableImages: true, imageTypeLimit: 1,
      enableImageTypes: 'Primary,Backdrop', enableTotalRecordCount: false
    }).then(function (r) {
      if (dead) return;
      var films = ((r && r.Items) || []).map(filmFrom);
      var dated = films.filter(function (f) { return f.played; });
      var undated = films.filter(function (f) { return !f.played; });
      // oldest first for the numbering (ties by id); undated ones by title
      dated.sort(function (a, b) { var ka = a.played + '|' + a.id, kb = b.played + '|' + b.id; return ka < kb ? -1 : (ka > kb ? 1 : 0); });
      undated.sort(function (a, b) { var ta = a.title.toLowerCase(), tb = b.title.toLowerCase(); return ta < tb ? -1 : (ta > tb ? 1 : 0); });
      dated.forEach(function (f, i) { f.serial = i + 1; });
      stubs = dated.slice().reverse().concat(undated);
      showRecap(recapOf(dated), stubs.length);
      if (!stubs.length) { message.textContent = 'No films watched yet. Your first stub is waiting.'; return; }
      message.textContent = '';
      layout();
    }, function () {
      if (!dead) message.textContent = 'The stubs could not be loaded.';
    });
    App.wait(p);
  }

  me.onKey = function (code) {
    if (!stubs.length) return false;
    if (code === Keys.LEFT) { if (index % COLS > 0) moveTo(index - 1); }
    else if (code === Keys.RIGHT) { if (index % COLS < COLS - 1) moveTo(index + 1); }
    else if (code === Keys.UP) moveTo(index - COLS);
    else if (code === Keys.DOWN) { if (index + COLS < stubs.length) moveTo(index + COLS); else if (Math.floor(index / COLS) < Math.floor((stubs.length - 1) / COLS)) moveTo(stubs.length - 1); }
    else if (code === Keys.ENTER) App.push('detail', { id: stubs[index].id, type: 'Movie' });
    else return false;
    return true;
  };

  me.destroy = function () { dead = true; clearTimeout(bgTimer); };

  me.onShow = function () {
    load();
  };

  return me;
};

/* ---- the user menu: Ticket stubs, Change user, Change server, Sign out ---- */
var UserMenu = (function () {
  function leaveTo(mode) {
    var token = Api.state.token;
    if (token) Api.post('/Sessions/Logout', { noRedirect: true }).catch(function () { /* the token is dropped here anyway */ });
    Api.clearUser();
    App.reset('signin', { mode: mode });
  }

  function open() {
    var server = Api.state.server || '';
    App.menu({
      title: Api.state.userName || 'Account',
      items: [
        { label: 'Ticket stubs', hint: "Every film you've watched", run: function () { App.push('stubs'); } },
        { label: 'Change user', hint: 'Pick someone else, or sign in', run: function () { leaveTo('user'); } },
        { label: 'Change server', hint: server.replace(/^https?:\/\//, ''), run: function () { leaveTo('server'); } },
        { label: 'Sign out', hint: 'Requires sign-in on next use', run: confirmSignOut }
      ]
    });
    var panel = document.querySelector('#overlays .menu');
    if (panel) panel.classList.add('wide');
  }

  /* a question with answers; the first answer is where the focus starts (Cancel) */
  function confirm(title, message, answers, onAnswer) {
    App.menu({
      title: title,
      index: 0,
      items: answers.map(function (a, i) { return { label: a, run: function () { onAnswer(i); } }; })
    });
    var panel = document.querySelector('#overlays .menu');
    if (!panel) return;
    panel.classList.add('dialog');
    var t = panel.querySelector('.menu-title');
    if (message && t) {
      var m = el('div', 'menu-msg', message);
      panel.insertBefore(m, t.nextSibling);
    }
  }

  function confirmSignOut() {
    confirm('Sign out?', (Api.state.userName || 'This user') + ' will need to sign in again to watch on this TV.', ['Cancel', 'Sign out'], function (i) {
      if (i === 1) App.signOut();
    });
  }

  return { open: open, confirm: confirm };
})();
