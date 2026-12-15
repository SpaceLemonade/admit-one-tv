/* The top bar (logo, pills, user button, clock) shared by Home and the pages opened from it, plus the
 * routes the pills lead to. Home owns its pill list (BAR in home.js) and hands it to TopBar.create;
 * the other pages reuse the same list. A page below Home on the stack is replaced by popping it and
 * pushing the next one, so the stack never gets deeper than Home plus one page.
 * Each page file registers its pill: TopBar.routes.<act> = { screen: 'name', params: {...} }. */
var TopBar = (function () {
  var list = [];
  var routes = {};   // act -> { screen, params }; each page file registers its own

  function pillWanted(b) {
    // as on the Roku: no Collections pill once the last look found no collections
    if (b.act === 'collections' && typeof Collections !== 'undefined' && !Collections.pillWanted()) return false;
    if (b.act === 'explore' && typeof Seerr !== 'undefined' && Seerr.showExplore && !Seerr.showExplore()) return false;
    return true;
  }

  /* build the bar into `barEl`; cur = the act of the pill to light; returns { btns: [{ el, act }], timer } */
  function create(barEl, cur, pills) {
    if (pills) list = pills;
    var logo = el('div', 'logo');
    logo.appendChild(UI.marquee());
    barEl.appendChild(logo);
    var holder = el('div', 'pills');
    var btns = [];
    list.forEach(function (b) {
      if (!pillWanted(b)) return;
      var btn = UI.button({ text: b.label, icon: b.icon, round: b.round });
      if (b.act === cur) btn.classList.add('cur');
      holder.appendChild(btn);
      btns.push({ el: btn, act: b.act, label: b.label });
    });
    barEl.appendChild(holder);
    var userBtn = UI.button({ icon: 'user', round: true });
    userBtn.classList.add('usr');
    barEl.appendChild(userBtn);
    btns.push({ el: userBtn, act: 'user' });
    var gearBtn = UI.button({ icon: 'gear', round: true });
    gearBtn.classList.add('gearbtn');
    barEl.appendChild(gearBtn);
    btns.push({ el: gearBtn, act: 'settings' });
    var clock = el('div', 'clock');
    barEl.appendChild(clock);
    function tick() {
      var d = new Date();
      var h = d.getHours() % 12 || 12, m = d.getMinutes();
      clock.textContent = h + ':' + (m < 10 ? '0' : '') + m;
    }
    tick();
    return { btns: btns, timer: setInterval(tick, 20000) };
  }

  function userMenu() {
    // the full menu (Ticket stubs, Change user, Change server, Sign out) lives in js/stubs.js
    if (typeof UserMenu !== 'undefined') { UserMenu.open(); return; }
    App.menu({
      title: Api.state.userName || 'Account',
      items: [{ label: 'Sign out', run: function () { App.signOut(); } }, { label: 'Cancel' }]
    });
  }

  /* a pill was chosen on a page: `from` is that page's own act. true when handled. */
  function go(act, from) {
    if (act === 'user') { userMenu(); return true; }
    if (act === 'settings') { App.push('settings'); return true; }
    if (act === from) return true;
    var r = routes[act];
    if (act !== 'home' && !r) return false;
    App.pop();     // back to Home (does nothing when Home is the page asking)
    if (r) App.push(r.screen, r.params);
    return true;
  }

  return { create: create, go: go, routes: routes, userMenu: userMenu };
})();
