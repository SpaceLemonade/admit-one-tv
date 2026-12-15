/* Search: a text box under the top bar (OK opens the TV keyboard, as on the sign-in page), results as you
 * type (400 ms after the last key), grouped in Row shelves (js/ui.js): Films, Shows, Episodes, People.
 * OK on a title opens Detail via openTitle (js/library.js); OK on a person shows their films and shows.
 * Answers from an older search are dropped via the `gen` counter. */
TopBar.routes.search = { screen: 'search' };

App.screens.search = function () {
  var DEBOUNCE = 400;
  var ROW_GAP = 20;
  var FIELDS = 'ProductionYear,OfficialRating,RunTimeTicks';
  var GROUPS = [
    { type: 'Movie', title: 'Films', kind: 'poster' },
    { type: 'Series', title: 'Shows', kind: 'poster' },
    { type: 'Episode', title: 'Episodes', kind: 'wide' },
    { type: 'Person', title: 'People', kind: 'person' }
  ];

  var screen = el('div', 'screen srch');
  var me = { el: screen };
  var bar = el('div', 'bar');
  var field = UI.field({ placeholder: 'Search films, shows and people' });
  field.classList.add('sr-field');
  var input = field.input;
  var view = el('div', 'sr-view');
  var page = el('div', 'sr-page');
  var msgEl = el('div', 'lg-msg');
  view.appendChild(page);
  [view, bar, field, msgEl].forEach(function (n) { screen.appendChild(n); });
  var tb = TopBar.create(bar, 'search');
  var barBtns = tb.btns, barAt = 0;
  barBtns.forEach(function (b, i) { if (b.act === 'search') barAt = i; });

  var zone = 'field';       // 'bar' | 'field' | 'rows'
  var rows = [];            // [{ row, top }] the rows on screen
  var rowAt = 0;
  var saved = null;         // the results, kept while a person's titles are shown
  var gen = 0, timer = null, lastQuery = '', dead = false;

  function setMessage(t) { msgEl.textContent = t || ''; msgEl.style.display = t ? 'block' : 'none'; }

  function paint() {
    barBtns.forEach(function (b, i) { b.el.classList.toggle('f', zone === 'bar' && i === barAt); });
    field.classList.toggle('f', zone === 'field');
    rows.forEach(function (r, i) { r.row.setFocus(zone === 'rows' && i === rowAt); });
    var y = rowAt > 0 && rows[rowAt] ? rows[rowAt].top : 0;
    page.style.transform = 'translate3d(0,' + (-y) + 'px,0)';
    rows.forEach(function (r, i) { r.row.setActive(Math.abs(i - rowAt) <= 1); });
  }

  /* put these rows on screen in place of the current ones; defs: [{ title, kind, items }] */
  function mount(defs) {
    rows.forEach(function (r) { r.row.destroy(); });
    rows = [];
    var y = 0;
    defs.forEach(function (d) {
      if (!d.items.length) return;
      var row = new Row({ kind: d.kind, title: d.title, items: d.items });
      page.appendChild(row.el);
      row.el.style.transform = 'translate3d(0,' + y + 'px,0)';
      rows.push({ row: row, top: y, person: d.kind === 'person' });
      y += row.height() + ROW_GAP;
    });
    rowAt = 0;
    if (zone === 'rows' && !rows.length) zone = 'field';
    paint();
  }

  function show(items) {
    var defs = GROUPS.map(function (g) {
      var list = items.filter(function (i) { return i.Type === g.type; });
      if (g.type === 'Person') {
        list.forEach(function (p) { p.PrimaryImageTag = p.ImageTags && p.ImageTags.Primary; p.Role = ' '; });
      }
      return { title: g.title, kind: g.kind, items: list };
    });
    mount(defs);
    setMessage(rows.length ? '' : 'Nothing found');
  }

  function runSearch() {
    clearTimeout(timer);
    var q = input.value.replace(/^\s+|\s+$/g, '');
    lastQuery = q;
    gen++;
    var my = gen;
    leavePerson();
    if (!q) { mount([]); setMessage('Search for films, shows, episodes and people.'); return; }
    Api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,Episode,Person', recursive: true, limit: 40, fields: FIELDS,
      imageTypeLimit: 1, enableImageTypes: 'Primary,Thumb,Backdrop' }).then(function (r) {
      if (dead || my !== gen) return;
      show((r && r.Items) || []);
    }, function () {
      if (dead || my !== gen) return;
      mount([]);
      setMessage('Search failed. Try again.');
    });
  }

  function typed() {
    clearTimeout(timer);
    timer = setTimeout(runSearch, DEBOUNCE);
  }
  input.addEventListener('input', typed);

  /* a person's films and shows, in place of the results */
  function showPerson(p) {
    App.wait(Api.items({ personIds: p.Id, includeItemTypes: 'Movie,Series', recursive: true, sortBy: 'PremiereDate', sortOrder: 'Descending',
      limit: 100, fields: FIELDS, imageTypeLimit: 1, enableImageTypes: 'Primary' })).then(function (r) {
      if (dead) return;
      var list = (r && r.Items) || [];
      var films = list.filter(function (i) { return i.Type === 'Movie'; });
      var shows = list.filter(function (i) { return i.Type === 'Series'; });
      if (!films.length && !shows.length) { App.toast('No films or shows found for ' + p.Name + '.', 3000); return; }
      saved = { rows: rows, at: rowAt };
      rows.forEach(function (r2) {
        if (r2.row.el.parentNode) r2.row.el.parentNode.removeChild(r2.row.el);
        r2.row.setActive(false);
      });
      rows = [];
      var mounted = [];
      var y = 0;
      [{ t: 'Films with ' + p.Name, l: films }, { t: 'Shows with ' + p.Name, l: shows }].forEach(function (d) {
        if (!d.l.length) return;
        var row = new Row({ kind: 'poster', title: d.t, items: d.l });
        page.appendChild(row.el);
        row.el.style.transform = 'translate3d(0,' + y + 'px,0)';
        mounted.push({ row: row, top: y });
        y += row.height() + ROW_GAP;
      });
      rows = mounted; rowAt = 0; zone = 'rows';
      paint();
    }, function (err) { App.toast(Api.friendly(err), 3500); });
  }

  /* back from a person's titles to the results */
  function leavePerson() {
    if (!saved) return false;
    rows.forEach(function (r) { r.row.destroy(); });
    rows = saved.rows; rowAt = saved.at; saved = null;
    rows.forEach(function (r) { page.appendChild(r.row.el); });
    paint();
    return true;
  }

  me.onInputDone = function () {
    // the keyboard closed: search for what is there now, at once
    if (input.value.replace(/^\s+|\s+$/g, '') !== lastQuery) runSearch();
    paint();
  };

  me.onKey = function (code) {
    if (zone === 'bar') {
      if (code === Keys.LEFT) barAt = Math.max(0, barAt - 1);
      else if (code === Keys.RIGHT) barAt = Math.min(barBtns.length - 1, barAt + 1);
      else if (code === Keys.DOWN) zone = 'field';
      else if (code === Keys.ENTER) { if (!TopBar.go(barBtns[barAt].act, 'search')) App.toast('Coming soon', 1800); }
      else return false;
      paint();
      return true;
    }
    if (zone === 'field') {
      if (code === Keys.UP) zone = 'bar';
      else if (code === Keys.DOWN) { if (rows.length) zone = 'rows'; }
      else if (code === Keys.ENTER) { App.focusInput(input); return true; }
      else return false;
      paint();
      return true;
    }
    var cur = rows[rowAt];
    if (code === Keys.LEFT) cur.row.move(-1);
    else if (code === Keys.RIGHT) cur.row.move(1);
    else if (code === Keys.DOWN) { if (rowAt < rows.length - 1) rowAt++; }
    else if (code === Keys.UP) { if (rowAt > 0) rowAt--; else zone = 'field'; }
    else if (code === Keys.ENTER) {
      var it = cur.row.selected();
      if (!it) return true;
      if (it.Type === 'Person') showPerson(it); else openTitle(it);
      return true;
    } else if (code === Keys.BACK) {
      if (leavePerson()) return true;
      zone = 'field'; paint();
      return true;
    } else return false;
    paint();
    return true;
  };

  me.destroy = function () {
    dead = true;
    clearTimeout(timer);
    clearInterval(tb.timer);
    rows.forEach(function (r) { r.row.destroy(); });
    if (saved) saved.rows.forEach(function (r) { r.row.destroy(); });
  };

  me.onShow = function () {
    setMessage('Search for films, shows, episodes and people.');
    paint();
  };

  return me;
};
