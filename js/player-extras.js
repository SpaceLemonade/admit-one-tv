/* Player extras, laid over js/player.js: the Skip intro / recap / credits pill, the small next-episode
 * card over an episode's credits, the Chapters and Episodes strips, and the Audio delay help.
 * The player hands attach() a few verbs (see the call in player.js) and calls back:
 *   tick(positionMs)  every 250 ms while playing
 *   onKey(code)       before its own keys (true = taken); the end-of-episode card comes first
 *   buttons()         extra buttons for the controls' second row: [{ btn, run }]
 *   destroy()         the player is closing
 * Segments come from the server's media segments (Intro Skipper plugin, Jellyfin 10.10+). */
var PlayerExtras = (function () {
  var NEXT_SECONDS = 10;
  var SKIP_LABEL = { intro: 'Skip intro', recap: 'Skip recap', outro: 'Skip credits' };

  function ticksMs(t) { return t ? t / 10000 : 0; }

  function episodeLabel(ep) {
    var no = [];
    if (ep.ParentIndexNumber !== undefined && ep.ParentIndexNumber !== null) no.push('S' + ep.ParentIndexNumber);
    if (ep.IndexNumber !== undefined && ep.IndexNumber !== null) no.push('E' + ep.IndexNumber);
    var name = (ep.Name || '').trim();
    return [no.join(' '), name].filter(Boolean).join(Fmt.SEP);
  }

  function attach(p) {
    var me = {};
    var itemId = '';          // the item the state below belongs to
    var gen = 0;              // bumps on every item change, so late answers are dropped
    var segments = [];        // [{ type: 'intro' | 'recap' | 'outro', s, e }] in ms
    var nextEp = null;        // the episode after this one, if any
    var offered = false;      // the credits card was offered for this item

    /* ---- the skip pill ---- */
    var skip = el('div', 'btn p-skip');
    var skipText = el('span', '', '');
    skip.appendChild(skipText);
    p.screen.appendChild(skip);
    var skipSeg = null, skipShown = false, skipFocused = false, skipDismissed = null;

    /* ---- the next-episode card ---- */
    var card = el('div', 'p-upnext');
    var cardHead = el('div', 'un-head', 'Next episode');
    var cardName = el('div', 'un-name');
    var cardFoot = el('div', 'un-foot');
    var cardCount = el('div', 'un-count');
    var cardPlay = UI.button({ text: 'Play now' });
    var cardWatch = UI.button({ text: 'Watch credits' });
    cardFoot.appendChild(cardCount);
    cardFoot.appendChild(cardPlay);
    cardFoot.appendChild(cardWatch);
    [cardHead, cardName, cardFoot].forEach(function (n) { card.appendChild(n); });
    p.screen.appendChild(card);
    var cardOn = false, cardSeg = null, cardFocus = 0, cardLeft = 0, cardTimer = null;

    /* ---- loading what belongs to an item ---- */
    function reset(item) {
      gen++;
      itemId = item ? item.Id : '';
      segments = [];
      nextEp = null;
      offered = false;
      skipDismissed = null;
      hideCard();
      paintSkip(null);
      if (!item || p.trailer) return;
      var my = gen;
      Api.get('/MediaSegments/' + item.Id, { noUser: true }).then(function (r) {
        if (my !== gen) return;
        var list = (r && r.Items) || (Array.isArray(r) ? r : []);
        segments = list.map(function (x) {
          return { type: String(x.Type || '').toLowerCase(), s: ticksMs(x.StartTicks), e: ticksMs(x.EndTicks) };
        }).filter(function (x) { return SKIP_LABEL[x.type] && x.e > x.s; });
        segments.sort(function (a, b) { return a.s - b.s; });
      }, function () { /* no segments on this server (no plugin, or an older Jellyfin): nothing to skip */ });
      if (item.Type === 'Episode' && item.SeriesId) {
        Api.get('/Shows/' + item.SeriesId + '/Episodes', {
          query: { startItemId: item.Id, limit: 2, fields: 'RunTimeTicks', imageTypeLimit: 1, enableImageTypes: 'Primary,Thumb,Backdrop' }
        }).then(function (r) {
          if (my !== gen) return;
          var list = (r && r.Items) || [];
          list.forEach(function (e, i) { if (list[i - 1] && list[i - 1].Id === item.Id && e.Type === 'Episode') nextEp = e; });
        }, function () { /* the end-of-episode card still looks again at the end */ });
      }
    }

    function segmentAt(pos) {
      for (var i = 0; i < segments.length; i++) {
        if (pos >= segments[i].s && pos < segments[i].e) return segments[i];
      }
      return null;
    }

    /* something else has the keys: a menu, the end-of-episode card */
    function busyElsewhere() { return App.hasOverlay() || p.ended(); }

    /* ---- skip pill ---- */
    function paintSkip(seg) {
      var show = !!seg;
      if (show !== skipShown) { skipShown = show; skip.classList.toggle('on', show); }
      if (show && seg !== skipSeg) skipText.textContent = SKIP_LABEL[seg.type];
      skipSeg = seg;
      // the pill has the focus whenever the controls are away; with them up, only after Up from the bar
      var f = show && !busyElsewhere() && (p.controls() ? p.ctlFocus() === 'skip' : true);
      if (f !== skipFocused) { skipFocused = f; skip.classList.toggle('f', f); }
      if (!show && p.ctlFocus() === 'skip') p.setCtlFocus('bar');
    }

    function doSkip() {
      var seg = skipSeg;
      if (!seg) return;
      paintSkip(null);
      if (p.ctlFocus() === 'skip') p.setCtlFocus('bar');
      // credits that run to the very end: finish the item as if it played out
      if (p.duration() && seg.e >= p.duration() - 2000) p.finish();
      else p.seekTo(seg.e);
    }

    /* ---- next-episode card ---- */
    function showCard(seg) {
      offered = true;
      cardOn = true;
      cardSeg = seg;
      cardName.textContent = episodeLabel(nextEp);
      cardFocus = 0;
      cardLeft = NEXT_SECONDS;
      p.hideControls();
      card.classList.add('on');
      paintCard();
      clearInterval(cardTimer);
      cardTimer = setInterval(function () {
        if (p.ended()) { hideCard(); return; }
        if (p.paused()) return;   // a pause holds the countdown
        cardLeft = Math.max(0, cardLeft - 1);
        paintCard();
        if (cardLeft === 0) playNow();
      }, 1000);
    }
    function paintCard() {
      cardCount.textContent = 'Starts in ' + cardLeft;
      cardPlay.classList.toggle('f', cardFocus === 0);
      cardWatch.classList.toggle('f', cardFocus === 1);
    }
    function hideCard() {
      clearInterval(cardTimer);
      cardTimer = null;
      if (!cardOn) return;
      cardOn = false;
      cardSeg = null;
      card.classList.remove('on');
    }
    function playNow() {
      var ep = nextEp;
      hideCard();
      if (ep && !p.ended()) p.playEpisode(ep, true);
    }
    function cardKey(code) {
      if (code === Keys.LEFT) cardFocus = 0;
      else if (code === Keys.RIGHT) cardFocus = 1;
      else if (code === Keys.ENTER) { if (cardFocus === 0) playNow(); else hideCard(); return true; }
      else if (code === Keys.BACK) { hideCard(); return true; }
      else if (code !== Keys.UP && code !== Keys.DOWN) return false;   // media keys still reach the player
      paintCard();
      return true;
    }

    /* ---- the player's calls ---- */
    me.tick = function (pos) {
      var item = p.item();
      if (!item) return;
      if (item.Id !== itemId) reset(item);
      var seg = segmentAt(pos);
      if (skipDismissed && seg !== skipDismissed) skipDismissed = null;
      // the credits card: an episode with another after it, offered once
      if (cardOn && (!seg || seg !== cardSeg)) hideCard();
      if (seg && seg.type === 'outro' && nextEp && !offered && !busyElsewhere()) showCard(seg);
      var pill = seg;
      if (pill && pill.type === 'outro' && nextEp) pill = null;          // the card has the credits instead
      if (pill && pos >= pill.e - 1000) pill = null;                     // gone one second before the end
      if (pill && pill === skipDismissed) pill = null;
      paintSkip(pill);
    };

    me.onKey = function (code) {
      if (cardOn) return cardKey(code);
      if (skipFocused) {
        if (code === Keys.ENTER) { doSkip(); return true; }
        if (code === Keys.BACK) { skipDismissed = skipSeg; paintSkip(null); return true; }
        if (code === Keys.DOWN && p.controls()) { p.setCtlFocus('bar'); p.showControls(); paintSkip(skipSeg); return true; }
        return false;
      }
      if (skipShown && code === Keys.UP && p.controls() && p.ctlFocus() === 'bar') {
        p.setCtlFocus('skip');
        p.showControls();
        paintSkip(skipSeg);
        return true;
      }
      return false;
    };

    me.buttons = function () { return []; };

    me.destroy = function () {
      gen++;
      hideCard();
    };

    return me;
  }

  return { attach: attach };
})();
