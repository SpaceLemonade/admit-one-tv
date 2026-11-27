/* Ticket stubs: every film this user has watched, as a cream ticket stub with a bite out of each
 * side, ADMIT ONE, the title, the day it was watched, a perforation and a serial number. Newest first;
 * the serial counts from the oldest, so a film keeps its number. Look and numbers follow the Roku
 * channel's AdmitStubs / AdmitStubCard. Rows of stubs are recycled and moved with one transform.
 * This file also holds the user menu (opened from the top bar's user icon), see UserMenu below. */
App.screens.stubs = function () {
  var COLS = 3;
  var CELL_W = 592, CELL_H = 260;     // a stub is 560 x 224; the rest is the gap shared round it
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var INK = '#2A2417';

  var screen = el('div', 'screen stubs');
  var me = { el: screen };
  var top = el('div', 'st-top');
  var heading = el('div', 'st-h', 'STUBS');
  var recapEl = el('div', 'st-recap');
  var allTime = el('div', 'st-all');
  top.appendChild(heading); top.appendChild(recapEl); top.appendChild(allTime);
  var view = el('div', 'st-view');
  var strip = el('div', 'st-strip');
  view.appendChild(strip);
  var message = el('div', 'st-msg', 'Finding your stubs…');
  screen.appendChild(top); screen.appendChild(view); screen.appendChild(message);

  var stubs = [];
  var index = 0, firstRow = 0;
  var cards = {};        // film index -> element
  var pool = [];
  var dead = false;
  var accentInk = INK;

  /* ---- numbers ---- */
  function pad(n, len) { var s = String(n); while (s.length < len) s = '0' + s; return s; }

  function luminance(hex) {
    var c = [1, 3, 5].map(function (i) {
      var x = parseInt(hex.substr(i, 2), 16) / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }

  function filmFrom(item) {
    var ud = item.UserData || {};
    var played = ud.LastPlayedDate || '';
    var when = played ? new Date(played) : null;
    if (when && isNaN(when.getTime())) when = null;
    var ticks = item.RunTimeTicks || 0;
    return {
      id: item.Id, title: item.Name || '', played: when ? played : '', when: when,
      day: when ? dayKey(when) : '',
      dateText: when ? DAYS[when.getDay()] + ' ' + when.getDate() + ' ' + MONTHS[when.getMonth()] + ' ' + when.getFullYear() : 'Date unknown',
      minutes: Math.floor(ticks / 600000000), ticks: ticks, genres: item.Genres || [], serial: 0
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

  function showRecap(r) {
    heading.textContent = 'STUBS · ' + r.year;
    var parts = [r.films === 1 ? '1 film' : r.films + ' films', oneDecimal(r.hours) + ' hours'];
    if (r.topGenre) parts.push('top genre ' + r.topGenre);
    if (r.longestStreak > 0) parts.push('longest streak ' + (r.longestStreak === 1 ? '1 day' : r.longestStreak + ' days'));
    recapEl.textContent = parts.join('  ·  ');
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
    zz.appendChild(halves('edge'));
    zz.appendChild(halves('paper'));
    zz.appendChild(el('div', 'perf'));
    var txt = el('div', 'txt');
    var admit = el('div', 'admit', 'ADMIT ONE');
    var ttl = el('div', 'ttl');
    var dt = el('div', 'dt');
    txt.appendChild(admit); txt.appendChild(ttl); txt.appendChild(dt);
    var ser = el('div', 'ser');
    zz.appendChild(txt); zz.appendChild(ser);
    tk.appendChild(zz);
    c.appendChild(tk);
    c._tk = tk; c._admit = admit; c._ttl = ttl; c._dt = dt; c._ser = ser;
    return c;
  }

  /* a small tilt, -2 to 2 degrees, the same for a film every time (from its id) */
  function tiltOf(id) {
    var hash = 0;
    for (var i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 65536;
    return hash / 65535 * 4 - 2;
  }

  function fillStub(c, f, i) {
    var col = i % COLS, row = Math.floor(i / COLS);
    c.style.transform = 'translate3d(' + (col * CELL_W) + 'px,' + (row * CELL_H) + 'px,0)';
    c._tk.style.transform = 'rotate(' + tiltOf(f.id).toFixed(2) + 'deg)';
    c._ttl.textContent = f.title.toUpperCase();
    var len = lenText(f.minutes);
    c._dt.textContent = len ? f.dateText + '  ·  ' + len : f.dateText;
    c._ser.textContent = f.serial > 0 ? 'No. ' + pad(f.serial, 6) : '';
    c._admit.style.color = accentInk;
    c._ser.style.color = accentInk;
    c.querySelector('.perf').style.backgroundImage =
      'repeating-linear-gradient(to bottom,' + accentInkPerf + ' 0,' + accentInkPerf + ' 9px,transparent 9px,transparent 16px)';
  }
  var accentInkPerf = '#F56E0F';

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
        c.className = 'stub';
        fillStub(c, stubs[i], i);
        strip.appendChild(c);
        cards[i] = c;
      }
      c.classList.toggle('f', i === index);
    }
  }

  function moveTo(next) {
    next = clamp(next, 0, stubs.length - 1);
    if (next === index) return;
    var old = cards[index];
    if (old) old.classList.remove('f');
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
      fields: 'Genres', enableImages: false, enableTotalRecordCount: false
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
      showRecap(recapOf(dated));
      allTime.textContent = stubs.length + ' all time';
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

  me.destroy = function () { dead = true; };

  me.onShow = function () {
    var pal = Theme.palette();
    // the accent as text on cream paper: a light accent is hard to read, so the ink takes over
    accentInk = luminance(pal.accent) > 0.3 ? INK : pal.accent;
    accentInkPerf = pal.accent;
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
