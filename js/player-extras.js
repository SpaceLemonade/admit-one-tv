/* Player extras, laid over js/player.js: the Skip intro / recap / credits pill, the small next-episode
 * card over an episode's credits, the Chapters and Episodes strips, and the Audio delay help.
 * The player hands attach() a few verbs (see the call in player.js) and calls back:
 *   tick(positionMs)  every 250 ms while playing
 *   onKey(code)       before its own keys (true = taken); the end-of-episode card comes first
 *   buttons()         extra buttons for the controls' second row: [{ btn, run }]
 *   destroy()         the player is closing
 * In a Roulette channel (p.queued) the channel decides what plays next: no next-episode card (the
 * credits get the Skip credits pill, which ends the episode and lets the channel move on) and no
 * Episodes strip.
 * Segments come from the server's media segments (Intro Skipper plugin, Jellyfin 10.10+).
 * Audio delay: AVPlay on Tizen 4 has no call that shifts the sound against the picture (none in the
 * AVPlay reference, setStreamingProperty or tvaudiocontrol), so the button explains the TV's own
 * settings instead of offering a slider that would do nothing. */
var PlayerExtras = (function () {
  var NEXT_SECONDS = 10;
  var SKIP_LABEL = { intro: 'Skip intro', recap: 'Skip recap', outro: 'Skip credits' };
  var STRIP_W = 320, STRIP_H = 180, STRIP_PITCH = 352, STRIP_VIEW = 1728;   // strip cards, constants (no layout reads)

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

    /* ---- the Chapters and Episodes strip over the bottom of the picture ---- */
    var strip = el('div', 'p-strip');
    var stripTitle = el('div', 'ps-title');
    var stripView = el('div', 'ps-view');
    var stripTrack = el('div', 'ps-track');
    stripView.appendChild(stripTrack);
    strip.appendChild(stripTitle);
    strip.appendChild(stripView);
    p.screen.appendChild(strip);
    var stripOn = null;       // { entries, index, pick }
    var stripCards = {}, stripPool = [];
    var chapters = [];
    var chaptersBtn = UI.button({ text: 'Chapters', icon: 'chapters' });
    var episodesBtn = UI.button({ text: 'Episodes', icon: 'episodes' });
    p.btnRow.appendChild(chaptersBtn);
    p.btnRow.appendChild(episodesBtn);

    /* ---- the audio delay help ---- */
    var delayBtn = UI.button({ text: 'Audio delay', icon: 'delay' });
    p.btnRow.appendChild(delayBtn);
    var help = el('div', 'p-help');
    help.appendChild(el('div', 'ph-title', 'Audio delay'));
    help.appendChild(el('div', 'ph-lead', "This TV can't move an app's sound against its picture, so the fix is in the TV's own settings: press Home, then Settings."));
    help.appendChild(el('div', 'ph-head', 'Sound comes after the picture'));
    help.appendChild(el('div', 'ph-step', 'Sound › Expert Settings › Digital Output Audio Format: choose PCM. The soundbar then skips its own Dolby decoding, which is often what makes it late (the sound becomes stereo).'));
    help.appendChild(el('div', 'ph-step', 'Sound › Expert Settings › Digital Output Audio Delay: set it to 0.'));
    help.appendChild(el('div', 'ph-step', "Look in the soundbar's own settings for AV sync or audio sync."));
    help.appendChild(el('div', 'ph-head', 'Sound comes before the picture'));
    help.appendChild(el('div', 'ph-step', 'Sound › Expert Settings › Digital Output Audio Delay: raise it until voices match lips.'));
    help.appendChild(el('div', 'ph-foot', 'These affect a soundbar on HDMI ARC or optical. Press OK or Back to close.'));
    p.screen.appendChild(help);
    var helpOn = false;
    function openHelp() {
      helpOn = true;
      p.screen.classList.add('x-open');
      help.classList.add('on');
    }
    function closeHelp(backToControls) {
      if (!helpOn) return;
      helpOn = false;
      help.classList.remove('on');
      p.screen.classList.remove('x-open');
      if (backToControls) p.showControls();
    }

    /* ---- loading what belongs to an item ---- */
    function reset(item) {
      gen++;
      itemId = item ? item.Id : '';
      segments = [];
      nextEp = null;
      offered = false;
      skipDismissed = null;
      chapters = [];
      hideCard();
      closeStrip(false);
      closeHelp(false);
      paintSkip(null);
      if (!item || p.trailer) return;
      var my = gen;
      Api.get('/Items/' + item.Id, { query: { fields: 'Chapters' } }).then(function (it) {
        if (my !== gen) return;
        chapters = (it && it.Chapters) || [];
      }, function () { /* no chapters: no button */ });
      Api.get('/MediaSegments/' + item.Id, { noUser: true }).then(function (r) {
        if (my !== gen) return;
        var list = (r && r.Items) || (Array.isArray(r) ? r : []);
        segments = list.map(function (x) {
          return { type: String(x.Type || '').toLowerCase(), s: ticksMs(x.StartTicks), e: ticksMs(x.EndTicks) };
        }).filter(function (x) { return SKIP_LABEL[x.type] && x.e > x.s; });
        segments.sort(function (a, b) { return a.s - b.s; });
      }, function () { /* no segments on this server (no plugin, or an older Jellyfin): nothing to skip */ });
      if (item.Type === 'Episode' && item.SeriesId && !p.queued) {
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
      var f = show && !busyElsewhere() && !stripOn && !helpOn && (p.controls() ? p.ctlFocus() === 'skip' : true);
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

    /* ---- strips: cards are placed at fixed x and only those near the view are in the page ---- */
    function makeStripCard() {
      var c = el('div', 'ps-card');
      var art = el('div', 'ps-art');
      var img = el('img');
      img.onload = function () { img.className = 'ld'; c.classList.add('ld'); };
      img.onerror = function () { img.className = ''; c.classList.remove('ld'); };
      var ph = el('div', 'ps-ph');
      var prog = el('div', 'ps-prog');
      var bar = el('i');
      prog.appendChild(bar);
      var tick = el('div', 'ps-tick');
      var now = el('div', 'ps-now', 'Now');
      art.appendChild(ph); art.appendChild(img); art.appendChild(prog); art.appendChild(tick); art.appendChild(now);
      var t = el('b'), sub = el('span');
      c.appendChild(art); c.appendChild(t); c.appendChild(sub);
      c._img = img; c._ph = ph; c._prog = prog; c._bar = bar; c._tick = tick; c._now = now; c._t = t; c._s = sub;
      return c;
    }
    function fillStripCard(c, e, i) {
      c.style.transform = 'translate3d(' + (i * STRIP_PITCH) + 'px,0,0)';
      c._t.textContent = e.title;
      c._s.textContent = e.sub;
      c._ph.textContent = e.title;
      c._tick.style.display = e.played ? 'block' : 'none';
      c._prog.style.display = e.pct > 0 ? 'block' : 'none';
      if (e.pct > 0) c._bar.style.width = Math.min(100, Math.round(e.pct)) + '%';
      c._now.style.display = e.now ? 'block' : 'none';
      c._img.className = '';
      c.classList.remove('ld');
      if (!e.img) c._img.removeAttribute('src');
      else if (c._img.getAttribute('src') !== e.img) c._img.src = e.img;
      else if (c._img.complete && c._img.naturalWidth) { c._img.className = 'ld'; c.classList.add('ld'); }
    }
    function layoutStrip() {
      var s = stripOn;
      var n = s.entries.length;
      var offset = clamp((s.index - 1) * STRIP_PITCH, 0, Math.max(0, n * STRIP_PITCH - (STRIP_PITCH - STRIP_W) - STRIP_VIEW));
      stripTrack.style.transform = 'translate3d(' + (-offset) + 'px,0,0)';
      var first = Math.floor(offset / STRIP_PITCH);
      var lo = Math.max(0, first - 1), hi = Math.min(n - 1, first + Math.ceil(STRIP_VIEW / STRIP_PITCH) + 1);
      var k, i;
      for (k in stripCards) {
        if (!stripCards.hasOwnProperty(k)) continue;
        i = +k;
        if (i < lo || i > hi) { stripTrack.removeChild(stripCards[k]); stripPool.push(stripCards[k]); delete stripCards[k]; }
      }
      for (i = lo; i <= hi; i++) {
        var c = stripCards[i];
        if (!c) {
          c = stripPool.pop() || makeStripCard();
          fillStripCard(c, s.entries[i], i);
          stripTrack.appendChild(c);
          stripCards[i] = c;
        }
        c.classList.toggle('f', i === s.index);
      }
    }
    function openStrip(title, entries, index, pick) {
      if (!entries.length) return;
      stripOn = { entries: entries, index: clamp(index, 0, entries.length - 1), pick: pick };
      stripTitle.textContent = title;
      p.screen.classList.add('x-open');
      strip.classList.add('on');
      layoutStrip();
    }
    function closeStrip(backToControls) {
      if (!stripOn) return;
      stripOn = null;
      for (var k in stripCards) {
        if (!stripCards.hasOwnProperty(k)) continue;
        stripTrack.removeChild(stripCards[k]);
        stripPool.push(stripCards[k]);
      }
      stripCards = {};
      strip.classList.remove('on');
      p.screen.classList.remove('x-open');
      if (backToControls) p.showControls();
    }
    function stripKey(code) {
      var s = stripOn;
      if (code === Keys.LEFT || code === Keys.RIGHT) {
        var to = clamp(s.index + (code === Keys.LEFT ? -1 : 1), 0, s.entries.length - 1);
        if (to !== s.index) { s.index = to; layoutStrip(); }
        return true;
      }
      if (code === Keys.ENTER) { var e = s.entries[s.index]; closeStrip(false); s.pick(e); return true; }
      if (code === Keys.BACK) { closeStrip(true); return true; }
      if (code === Keys.UP || code === Keys.DOWN) return true;
      return false;   // play, pause, stop and the rest still reach the player
    }

    function chapterImg(item, c, i) {
      if (!c.ImageTag) return '';
      return Api.state.server + '/Items/' + item.Id + '/Images/Chapter/' + i + '?maxWidth=' + STRIP_W + '&quality=85&tag=' + encodeURIComponent(c.ImageTag);
    }
    function openChapters() {
      var item = p.item();
      if (!item || !chapters.length) return;
      var pos = p.position();
      var at = 0;
      var entries = chapters.map(function (c, i) {
        var s = ticksMs(c.StartPositionTicks);
        if (s <= pos) at = i;
        return { title: c.Name || ('Chapter ' + (i + 1)), sub: Fmt.clock(s), img: chapterImg(item, c, i), ms: s };
      });
      entries[at].now = true;
      openStrip('Chapters', entries, at, function (e) { p.seekTo(e.ms); p.showControls(); });
    }
    function openEpisodes() {
      var item = p.item();
      if (!item || !item.SeriesId) return;
      var my = gen;
      var query = { fields: 'RunTimeTicks', enableUserData: true, imageTypeLimit: 1, enableImageTypes: 'Primary,Thumb,Backdrop' };
      if (item.SeasonId) query.seasonId = item.SeasonId;
      else if (item.ParentIndexNumber !== undefined && item.ParentIndexNumber !== null) query.season = item.ParentIndexNumber;
      App.wait(Api.get('/Shows/' + item.SeriesId + '/Episodes', { query: query })).then(function (r) {
        if (my !== gen || p.ended()) return;
        var list = (r && r.Items) || [];
        var at = 0;
        var entries = list.map(function (ep, i) {
          var cur = ep.Id === item.Id;
          if (cur) at = i;
          var no = ep.IndexNumber !== undefined && ep.IndexNumber !== null ? 'E' + ep.IndexNumber : '';
          return {
            title: [no, ep.Name].filter(Boolean).join(Fmt.SEP), sub: cur ? 'Playing now' : (ep.RunTimeTicks ? Fmt.runtime(ep.RunTimeTicks) : ''),
            img: Api.img(ep, 'wide', STRIP_W, STRIP_H), played: !!(ep.UserData && ep.UserData.Played), pct: cur ? 0 : Fmt.percent(ep), now: cur, ep: ep
          };
        });
        if (!entries.length) { App.toast("Couldn't find this season's episodes."); return; }
        openStrip('Episodes', entries, at, function (e) {
          if (e.ep.Id === item.Id) { p.showControls(); return; }
          p.playEpisode(e.ep, false);
        });
      }, function (err) { App.toast(Api.friendly(err)); });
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
      if (seg && seg.type === 'outro' && nextEp && !offered && !busyElsewhere() && !stripOn && !helpOn) showCard(seg);
      var pill = seg;
      if (pill && pill.type === 'outro' && nextEp) pill = null;          // the card has the credits instead
      if (pill && pos >= pill.e - 1000) pill = null;                     // gone one second before the end
      if (pill && pill === skipDismissed) pill = null;
      paintSkip(pill);
    };

    me.onKey = function (code) {
      if (helpOn) {
        if (code === Keys.ENTER || code === Keys.BACK) { closeHelp(true); return true; }
        return code === Keys.LEFT || code === Keys.RIGHT || code === Keys.UP || code === Keys.DOWN;
      }
      if (stripOn) return stripKey(code);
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

    me.buttons = function () {
      var item = p.item();
      var list = [];
      var hasCh = !p.trailer && chapters.length > 1;
      var hasEp = !p.trailer && !p.queued && !!(item && item.Type === 'Episode' && item.SeriesId);
      chaptersBtn.style.display = hasCh ? '' : 'none';
      episodesBtn.style.display = hasEp ? '' : 'none';
      if (hasCh) list.push({ btn: chaptersBtn, run: openChapters });
      if (hasEp) list.push({ btn: episodesBtn, run: openEpisodes });
      delayBtn.style.display = p.trailer ? 'none' : '';
      if (!p.trailer) list.push({ btn: delayBtn, run: openHelp });
      return list;
    };

    me.destroy = function () {
      gen++;
      hideCard();
      closeStrip(false);
      closeHelp(false);
    };

    return me;
  }

  return { attach: attach };
})();
