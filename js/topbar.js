/* The top bar: the marquee logo, the page pills, the account button and the clock. Home builds it, and
 * pages that sit under it (Roulette) draw the same one. TopBar.items is the list Home last built with,
 * so another page shows the same pills without knowing what they do; it hands a press back to Home
 * (see Roulette's barPress). Nothing here listens for keys. */
var TopBar = {
  items: [],
  /* fill barEl; items [{ label, icon, act, round }]; current: the index lit as this page.
   * Returns { btns: [{ el, act, label }] (the user button last), destroy() } */
  build: function (barEl, items, current) {
    TopBar.items = items;
    var btns = [];
    var logo = el('div', 'logo');
    logo.appendChild(UI.marquee());
    barEl.appendChild(logo);
    var pills = el('div', 'pills');
    items.forEach(function (b, i) {
      var btn = UI.button({ text: b.label, icon: b.icon, round: b.round });
      if (i === current) btn.classList.add('cur');
      pills.appendChild(btn);
      btns.push({ el: btn, act: b.act, label: b.label });
    });
    barEl.appendChild(pills);
    var userBtn = UI.button({ icon: 'user', round: true });
    userBtn.classList.add('usr');
    barEl.appendChild(userBtn);
    btns.push({ el: userBtn, act: 'user' });
    var clockEl = el('div', 'clock');
    barEl.appendChild(clockEl);
    function tick() {
      var d = new Date();
      var h = d.getHours() % 12 || 12, m = d.getMinutes();
      clockEl.textContent = h + ':' + (m < 10 ? '0' : '') + m;
    }
    tick();
    var timer = setInterval(tick, 20000);
    return { btns: btns, destroy: function () { clearInterval(timer); } };
  },
  userMenu: function () {
    App.menu({
      title: Api.state.userName || 'Account',
      items: [{ label: 'Sign out', run: function () { App.signOut(); } }, { label: 'Cancel' }]
    });
  }
};
