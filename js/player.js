/* Player: AVPlay on the TV (it plays MKV, HEVC and AC3 natively), an HTML5 <video> in a desktop browser.
 * The server is asked what this TV can play (PlaybackInfo with the profile below): direct play when it
 * can, else the server's own transcode. Subtitles are fetched as WebVTT and drawn by the app.
 * Progress goes to Jellyfin when playback starts, every 10 seconds, on pause and seek, and at the end.
 *
 * The theatre bumper (pickBumper below, unreported) plays before a film that starts from 0:00 when
 * Settings > Bumper is on.
 *
 * Hooks for Roulette (all optional, params of App.push('player', ...)):
 *   bumper: false     no bumper for this one (Carry on, a channel's Previous); left out = the rule above
 *   onStop(note)      once per title when it stops: { id, type, name, positionMs, durationMs, finished
 *                     (played to the end), failed (couldn't be played) }
 *   queue             { next(), skip(), back(), canBack() }: each resolves the next step { itemId,
 *                     startTicks, bumper, label } or null. The end of a title (or one that can't play)
 *                     asks next(); null leaves. skip/back add Previous and Skip to the controls: Up from
 *                     the bar (via the skip pill when it shows). With a queue the channel decides what plays
 *                     next, so there is no next-episode card or Episodes strip (js/player-extras.js).
 * me.remote(cmd, ticks) takes the play commands of other devices (js/remote.js). */

/* what this TV plays: Samsung NU7100, Tizen 4 */
function tvDeviceProfile() {
  var cond = function (c, p, v) { return { Condition: c, Property: p, Value: v, IsRequired: false }; };
  return {
    Name: 'Admit One Samsung TV',
    MaxStreamingBitrate: 80000000,
    MaxStaticBitrate: 100000000,
    MusicStreamingTranscodingBitrate: 384000,
    DirectPlayProfiles: [{
      Type: 'Video',
      Container: 'mkv,mp4,m4v,mov,ts',
      VideoCodec: 'h264,hevc,mpeg4,vp9',
      AudioCodec: 'aac,mp3,ac3,eac3,opus,flac,vorbis,pcm,pcm_s16le,pcm_s24le'
    }],
    TranscodingProfiles: [{
      Type: 'Video', Container: 'ts', Protocol: 'hls', Context: 'Streaming',
      VideoCodec: 'h264', AudioCodec: 'aac,ac3', MaxAudioChannels: '6', MinSegments: 1, BreakOnNonKeyFrames: true
    }],
    CodecProfiles: [
      { Type: 'Video', Codec: 'h264', Conditions: [
        cond('EqualsAny', 'VideoProfile', 'high|main|baseline|constrained baseline'),
        cond('LessThanEqual', 'VideoLevel', '51'), cond('LessThanEqual', 'VideoBitDepth', '8')] },
      { Type: 'Video', Codec: 'hevc', Conditions: [
        cond('EqualsAny', 'VideoProfile', 'main|main 10'),
        cond('LessThanEqual', 'VideoLevel', '153'), cond('LessThanEqual', 'VideoBitDepth', '10')] },
      { Type: 'Video', Conditions: [cond('LessThanEqual', 'Width', '3840'), cond('LessThanEqual', 'Height', '2160')] }
    ],
    SubtitleProfiles: [
      { Format: 'srt', Method: 'External' }, { Format: 'subrip', Method: 'External' }, { Format: 'vtt', Method: 'External' },
      { Format: 'ass', Method: 'External' }, { Format: 'ssa', Method: 'External' }
    ]
  };
}

/* ---- engines: the same few verbs over AVPlay or <video> ---- */

function makeAvEngine() {
  var av = webapis.avplay;
  return {
    name: 'avplay',
    open: function (url, startMs, h, is4k) {
      return new Promise(function (resolve, reject) {
        try {
          try { av.close(); } catch (e) { /* nothing was open */ }
          av.open(url);
          av.setDisplayRect(0, 0, 1920, 1080);
          try { av.setDisplayMethod('PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO'); } catch (e) {
            try { av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); } catch (e2) { /* ignore */ }
          }
          try { av.setSilentSubtitle(true); } catch (e) { /* no built-in subtitles to silence */ }
          if (is4k) { try { av.setStreamingProperty('SET_MODE_4K', 'true'); } catch (e) { /* not a 4K set */ } }
          av.setListener({
            onbufferingstart: function () { h.buffer(true); },
            onbufferingprogress: function () {},
            onbufferingcomplete: function () { h.buffer(false); },
            oncurrentplaytime: function () {},
            onevent: function () {},
            onsubtitlechange: function () {},
            ondrmevent: function () {},
            onstreamcompleted: function () { h.ended(); },
            onerror: function (type) { h.error(type); }
          });
          av.prepareAsync(function () {
            var go = function () { try { av.play(); resolve(); } catch (e) { reject(e); } };
            if (startMs > 0) av.seekTo(startMs, go, go); else go();
          }, function (e) { reject(e); });
        } catch (e) { reject(e); }
      });
    },
    time: function () { try { return av.getCurrentTime(); } catch (e) { return 0; } },
    duration: function () { try { return av.getDuration(); } catch (e) { return 0; } },
    play: function () { try { av.play(); } catch (e) { /* ignore */ } },
    pause: function () { try { av.pause(); } catch (e) { /* ignore */ } },
    seek: function (ms, done) { try { av.seekTo(ms, done, done); } catch (e) { done(); } },
    audioCount: function () { return this.audioTracks().length; },
    audioTracks: function () {
      try { return av.getTotalTrackInfo().filter(function (t) { return t.type === 'AUDIO'; }); } catch (e) { return []; }
    },
    selectAudio: function (ordinal) {
      var t = this.audioTracks()[ordinal];
      if (!t) return false;
      try { av.setSelectTrack('AUDIO', t.index); return true; } catch (e) { return false; }
    },
    stop: function () { try { av.stop(); } catch (e) { /* ignore */ } try { av.close(); } catch (e) { /* ignore */ } }
  };
}

function makeHtmlEngine(host) {
  var v = el('video');
  v.className = 'html-video';
  host.insertBefore(v, host.firstChild);
  var h = null;
  v.onended = function () { if (h) h.ended(); };
  v.onerror = function () { if (h) h.error('html'); };
  v.onwaiting = function () { if (h) h.buffer(true); };
  v.onplaying = function () { if (h) h.buffer(false); };
  v.oncanplay = v.onplaying;
  return {
    name: 'html',
    open: function (url, startMs, handlers) {
      h = handlers;
      return new Promise(function (resolve, reject) {
        v.onloadedmetadata = function () {
          v.onerror = fail;
          if (startMs > 0) v.currentTime = startMs / 1000;
          var p = v.play();
          if (p && p.catch) p.catch(function () { /* autoplay refused: the person can press play */ });
          resolve();
        };
        var fail = v.onerror;
        v.onerror = function () { v.onerror = fail; reject(new Error('html')); };
        v.src = url;
      });
    },
    time: function () { return v.currentTime * 1000; },
    duration: function () { return isFinite(v.duration) ? v.duration * 1000 : 0; },
    play: function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); },
    pause: function () { v.pause(); },
    seek: function (ms, done) { v.onseeked = function () { v.onseeked = null; done(); }; v.currentTime = ms / 1000; },
    audioCount: function () { return 0; },
    audioTracks: function () { return []; },
    selectAudio: function () { return false; },
    stop: function () { v.pause(); v.removeAttribute('src'); try { v.load(); } catch (e) { /* ignore */ } if (v.parentNode) v.parentNode.removeChild(v); }
  };
}

/* ---- subtitles: WebVTT or SRT text to cues ---- */

function parseCues(text) {
  var toMs = function (s) {
    var p = s.replace(',', '.').split(':');
    var sec = parseFloat(p.pop());
    var min = parseInt(p.pop(), 10);
    var hr = p.length ? parseInt(p.pop(), 10) : 0;
    return Math.round(((hr * 60 + min) * 60 + sec) * 1000);
  };
  var cues = [];
  text.replace(/\r/g, '').split(/\n\n+/).forEach(function (block) {
    var lines = block.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)/);
      if (!m) continue;
      var t = lines.slice(i + 1).join('\n').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/^\s+|\s+$/g, '');
      if (t) cues.push({ s: toMs(m[1]), e: toMs(m[2]), t: t });
      return;
    }
  });
  cues.sort(function (a, b) { return a.s - b.s; });
  return cues;
}

/* The theatre bumper (docs/admit-one-rules.md, "The theatre bumper", as the Roku, TCL and laptop apps do it):
 * one random video from the server's hidden library named "Intros". No such library = no bumper. */
var bumperLibrary;   // undefined = not looked yet; null = none on this server
function pickBumper() {
  var find = bumperLibrary !== undefined ? Promise.resolve(bumperLibrary) :
    Api.get('/UserViews', { query: { includeHidden: true }, timeout: 5000 }).then(function (r) {
      var lib = ((r && r.Items) || []).filter(function (v) { return String(v.Name || '').replace(/\s+/g, '').toLowerCase() === 'intros'; })[0];
      bumperLibrary = lib ? lib.Id : null;
      return bumperLibrary;
    });
  return find.then(function (libId) {
    if (!libId) return null;
    return Api.get('/Items', { query: { parentId: libId, recursive: true, includeItemTypes: 'Video,Movie', sortBy: 'Random', limit: 1, fields: 'MediaSources,MediaStreams,RunTimeTicks' }, timeout: 5000 })
      .then(function (r) { return ((r && r.Items) || [])[0] || null; });
  });
}

App.screens.player = function (params) {
  var HIDE_AFTER = 5000;
  var REPORT_EVERY = 10000;
  var NEXT_SECONDS = 10;

  var screen = el('div', 'screen player');
  var me = { el: screen };

  /* the surface, subtitles and controls */
  var subsEl = el('div', 'subs');
  var subsText = el('span');
  subsEl.appendChild(subsText);
  subsEl.style.display = 'none';
  Settings.styleSubs(subsEl);   // Settings: subtitle size and background box
  var buffering = el('div', 'p-buffer');
  buffering.appendChild(el('i'));
  var pauseMark = el('div', 'p-pause');
  pauseMark.appendChild(el('i'));
  pauseMark.appendChild(el('i'));
  var seekBadge = el('div', 'p-seek-badge');
  var ctl = el('div', 'ctl');
  var ctlTop = el('div', 'ctl-top');
  var qualEl = el('div', 'ctl-qual');
  qualEl.style.display = 'none';
  ctlTop.appendChild(qualEl);
  ctl.appendChild(ctlTop);
  ctl.appendChild(el('div', 'ctl-bot'));
  var nameEl = el('div', 'ctl-name');
  var subNameEl = el('div', 'ctl-sub');
  var tCur = el('div', 'ctl-t cur', '0:00');
  var tEnd = el('div', 'ctl-t end', '0:00');
  var tFin = el('div', 'ctl-t fin', '');
  var track = el('div', 'ctl-track');
  var fill = el('i', 'fill');
  var knob = el('i', 'knob');
  track.appendChild(fill);
  track.appendChild(knob);

  /* transport controls row: Restart, -30s, -10s, Play/Pause, +10s, +30s, Skip +5m */
  var transRow = el('div', 'ctl-trans');
  function makeTransBtn(cls, icon, label) {
    var b = el('div', 'btn tbtn ' + cls);
    if (icon) b.appendChild(el('i', 'ico ' + icon));
    if (label) b.appendChild(el('span', 'tlbl', label));
    transRow.appendChild(b);
    return b;
  }
  var tRestart = makeTransBtn('round', 'restart', '');
  var tRw30 = makeTransBtn('step', 'rw', '30');
  var tRw10 = makeTransBtn('step', 'rw', '10');
  var tPlay = makeTransBtn('round primary playbtn', 'pause', '');
  var tPlayIco = tPlay.querySelector('.ico');
  var tFf10 = makeTransBtn('step', 'ff', '10');
  var tFf30 = makeTransBtn('step', 'ff', '30');
  var tSkip = makeTransBtn('step', 'skipfwd', '5m');
  var transBtns = [
    { btn: tRestart, run: function () { flashSeek('Restart'); seekTo(0); } },
    { btn: tRw30,    run: function () { jumpMs(-30000, '« 30s'); } },
    { btn: tRw10,    run: function () { jumpMs(-10000, '« 10s'); } },
    { btn: tPlay,    run: function () { setPaused(!paused); } },
    { btn: tFf10,    run: function () { jumpMs(10000, '10s »'); } },
    { btn: tFf30,    run: function () { jumpMs(30000, '30s »'); } },
    { btn: tSkip,    run: function () { if (hasChan()) advance('skip'); else jumpMs(300000, '5m »'); } }
  ];

  var btnRow = el('div', 'ctl-btns');
  var audioBtn = UI.button({ text: 'Audio', icon: 'audio' });
  var subBtn = UI.button({ text: 'Subtitles', icon: 'cc' });
  btnRow.appendChild(audioBtn);
  btnRow.appendChild(subBtn);
  // a channel's Previous and Skip (params.queue), top right, reached with Up
  var chanRow = el('div', 'ctl-chan');
  var prevBtn = UI.button({ text: 'Previous' });
  var skipBtn = UI.button({ text: 'Skip' });
  chanRow.appendChild(prevBtn);
  chanRow.appendChild(skipBtn);
  [nameEl, subNameEl, tCur, tEnd, tFin, track, transRow, btnRow, chanRow].forEach(function (n) { ctl.appendChild(n); });
  var msg = el('div', 'p-msg');
  var next = el('div', 'p-next');
  var nextImg = el('img');
  var nextBox = el('div', 'nx-text');
  var nextHead = el('div', 'nx-head', 'Next episode');
  var nextName = el('div', 'nx-name');
  var nextCount = el('div', 'nx-count');
  var nextBtns = el('div', 'nx-btns');
  var nextPlay = UI.button({ text: 'Play now' });
  var nextCancel = UI.button({ text: 'Cancel' });
  nextBtns.appendChild(nextPlay);
  nextBtns.appendChild(nextCancel);
  [nextHead, nextName, nextCount, nextBtns].forEach(function (n) { nextBox.appendChild(n); });
  next.appendChild(nextImg);
  next.appendChild(nextBox);
  [subsEl, buffering, pauseMark, seekBadge, ctl, msg, next].forEach(function (n) { screen.appendChild(n); });

  /* state */
  var engine = null;
  var item = null, src = null;
  var playSession = '', playMethod = 'DirectPlay';
  var audioStreams = [], subStreams = [];
  var audioIndex = -1, subIndex = -1;
  var cues = [], cueAt = -1;
  var durationMs = 0, positionMs = 0;
  var paused = false, started = false, ended = false, stoppedSent = false, dead = false, forcedTranscode = false;
  var controls = false, ctlFocus = 'trans', transIdx = 3, ctlBtn = 0, hideTimer = null, badgeTimer = null;
  var pendingSeek = null, seekTimer = null, seeking = false, lastSeekKey = 0, streak = 0;
  var tickTimer = null, lastReport = 0;
  var nextItem = null, nextTimer = null, nextLeft = 0, nextFocus = 0;
  var gen = 0;
  var subTouched = false;
  var inBumper = false, mainItem = null,   // the bumper plays while mainItem (the title) waits
      step = null, noted = false, chanBtn = 1, advancing = false;

  /* skip intro / credits, the next-episode card over the credits, chapters, episodes and the audio
   * delay help live in js/player-extras.js; it sees the player only through these few verbs */
  var extras = PlayerExtras.attach({
    screen: screen,
    btnRow: btnRow,
    trailer: !!params.trailer,
    // a channel or a double feature (params.queue) decides what plays next, not the credits card
    queued: !!params.queue,
    item: function () { return item; },
    position: function () { return pendingSeek !== null ? pendingSeek : positionMs; },
    duration: function () { return durationMs; },
    paused: function () { return paused; },
    ended: function () { return ended || dead; },
    controls: function () { return controls; },
    ctlFocus: function () { return ctlFocus; },
    setCtlFocus: function (f) { ctlFocus = f; paintCtl(); },
    showControls: function () { showControls(); },
    hideControls: function () { clearTimeout(hideTimer); controls = false; ctlFocus = 'trans'; transIdx = 3; ctl.classList.remove('on'); subsEl.classList.remove('up'); paintCtl(); },
    seekTo: function (ms) { seekTo(ms); },
    finish: function () { onEnded(); },
    playEpisode: function (ep, finished) { playEpisode(ep, finished); }
  });

  /* ---- reporting to Jellyfin ---- */
  function body() {
    return {
      ItemId: item.Id, MediaSourceId: src.Id, PlaySessionId: playSession, PlayMethod: playMethod,
      PositionTicks: Math.round(positionMs * 10000), IsPaused: paused, CanSeek: true, IsMuted: false, VolumeLevel: 100,
      AudioStreamIndex: audioIndex >= 0 ? audioIndex : undefined, SubtitleStreamIndex: subIndex >= 0 ? subIndex : undefined,
      RepeatMode: 'RepeatNone'
    };
  }
  function report(kind) {
    if (!item || !src || params.trailer || inBumper) return;
    var path = kind === 'start' ? '/Sessions/Playing' : kind === 'stop' ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress';
    Api.post(path, { body: body(), noRedirect: true }).catch(function () { /* a missed report is not worth interrupting a film for */ });
    lastReport = Date.now();
  }

  /* ---- controls ---- */
  function showControls(stay) {
    controls = true;
    ctl.classList.add('on');
    subsEl.classList.add('up');
    paintCtl();
    clearTimeout(hideTimer);
    if (!stay && !paused) hideTimer = setTimeout(hideControls, HIDE_AFTER);
  }
  function hideControls() {
    if (paused || App.hasOverlay()) return;
    controls = false;
    ctlFocus = 'trans';
    transIdx = 3;
    ctl.classList.remove('on');
    subsEl.classList.remove('up');
    paintCtl();
  }
  function endsAtText(remMs) {
    if (!remMs || remMs <= 0) return '';
    var d = new Date(Date.now() + remMs);
    var h = d.getHours(), m = d.getMinutes();
    var ap = h >= 12 ? 'PM' : 'AM';
    return 'Ends at ' + (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }
  function flashSeek(label) {
    seekBadge.textContent = label;
    seekBadge.classList.add('on');
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(function () { seekBadge.classList.remove('on'); }, 900);
  }
  function updateQuality() {
    var q = src ? App.formatQuality(src, playMethod !== 'DirectPlay', audioIndex) : null;
    if (!q) {
      qualEl.style.display = 'none';
      qualEl.textContent = '';
      qualEl.className = 'ctl-qual';
      return;
    }
    qualEl.textContent = q.text;
    qualEl.className = 'ctl-qual ' + (q.isTranscode ? 'is-tc' : 'is-dp');
    qualEl.style.display = '';
  }
  function hasPickers() { return ctlButtons().length > 0; }
  function paintCtl() {
    var shown = pendingSeek !== null ? pendingSeek : positionMs;
    var d = durationMs || 1;
    tCur.textContent = Fmt.clock(shown);
    tEnd.textContent = Fmt.clock(durationMs);
    tFin.textContent = durationMs > 0 ? endsAtText(Math.max(0, durationMs - shown)) : '';
    var pct = clamp(shown / d, 0, 1) * 100;
    fill.style.width = pct + '%';
    knob.style.left = pct + '%';
    track.classList.toggle('f', ctlFocus === 'bar' && controls);
    tPlayIco.className = 'ico ' + (paused ? 'play' : 'pause');
    tSkip.querySelector('.tlbl').textContent = hasChan() ? 'Next' : '5m';
    transBtns.forEach(function (b, i) { b.btn.classList.toggle('f', ctlFocus === 'trans' && transIdx === i && controls); });
    audioBtn.style.display = audioStreams.length > 1 ? '' : 'none';
    subBtn.style.display = subStreams.length ? '' : 'none';
    var btns = ctlButtons();
    btnRow.style.display = btns.length ? '' : 'none';
    btns.forEach(function (b, i) { b.btn.classList.toggle('f', ctlFocus === 'btns' && ctlBtn === i && controls); });
    pauseMark.classList.toggle('on', paused && !ended);
    var chan = hasChan();
    chanRow.style.display = chan ? '' : 'none';
    ctl.classList.toggle('chan', chan);   // the title makes room for the buttons
    if (chan) {
      var back = canBack();
      prevBtn.style.display = back ? '' : 'none';
      if (!back) chanBtn = 1;
      prevBtn.classList.toggle('f', ctlFocus === 'chan' && chanBtn === 0);
      skipBtn.classList.toggle('f', ctlFocus === 'chan' && chanBtn === 1);
    }
  }
  function hasChan() { return !!(params.queue && params.queue.skip); }
  function canBack() { return !!(params.queue && params.queue.canBack && params.queue.canBack()); }

  /* ---- subtitles ---- */
  function showCue() {
    if (!cues.length) { if (cueAt !== -2) { subsText.textContent = ''; subsEl.style.display = 'none'; cueAt = -2; } return; }
    var lo = 0, hi = cues.length - 1, found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (cues[mid].s <= positionMs) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (found >= 0 && positionMs >= cues[found].e) found = -1;
    if (found === cueAt) return;
    cueAt = found;
    if (found < 0) { subsText.textContent = ''; subsEl.style.display = 'none'; }
    else { subsText.textContent = cues[found].t; subsEl.style.display = ''; }
  }

  function subUrl(s) {
    return '/Videos/' + item.Id + '/' + src.Id + '/Subtitles/' + s.Index + '/0/Stream.vtt';
  }

  function chooseSub(index) {
    subIndex = index;
    cues = []; cueAt = -3;
    if (index < 0) { showCue(); report('progress'); return Promise.resolve(); }
    var s = subStreams.filter(function (x) { return x.Index === index; })[0];
    if (!s) return Promise.resolve();
    return Api.get(subUrl(s), { text: true, noUser: true }).then(function (txt) {
      if (dead || subIndex !== index) return;
      cues = parseCues(txt);
      cueAt = -3;
      showCue();
      report('progress');
    }, function () {
      if (!dead) { subIndex = -1; App.toast("Couldn't load those subtitles."); }
    });
  }

  /* ---- pickers ---- */
  function audioMenu() {
    var items = audioStreams.map(function (a, i) {
      return { label: streamName(a, i), on: a.Index === audioIndex, run: function () { chooseAudio(a, i); } };
    });
    pickerMenu('Audio', items, function (it) { return it.on; });
  }
  function subMenu() {
    var items = [{ label: 'Off', on: subIndex < 0, run: function () { subTouched = true; chooseSub(-1); } }];
    subStreams.forEach(function (s, i) {
      items.push({ label: streamName(s, i), on: s.Index === subIndex, run: function () { subTouched = true; App.wait(chooseSub(s.Index)); } });
    });
    pickerMenu('Subtitles', items, function (it) { return it.on; });
  }
  function pickerMenu(title, items, isOn) {
    var at = 0;
    items.forEach(function (it, i) { if (isOn(it)) at = i; });
    clearTimeout(hideTimer);
    App.menu({ title: title, items: items, index: at, onClose: function () { showControls(); } });
  }
  function streamName(s, i) {
    var n = s.DisplayTitle || s.Language || ('Track ' + (i + 1));
    return n.length > 44 ? n.substr(0, 43) + '…' : n;
  }
  function chooseAudio(a, ordinal) {
    if (playMethod === 'Transcode' || playMethod === 'DirectStream') {
      // the server mixes this stream: ask for it again from where we are
      begin(positionMs, { audioIndex: a.Index });
      return;
    }
    if (engine.selectAudio(ordinal)) { audioIndex = a.Index; updateQuality(); report('progress'); }
    else App.toast("This TV couldn't switch the audio.");
    showControls();
  }

  /* ---- starting a stream ---- */
  function streamUrlFor(source, forceTranscode) {
    if (source.SupportsDirectPlay && !forceTranscode) {
      playMethod = 'DirectPlay';
      return Api.streamUrl('/Videos/' + item.Id + '/stream', { static: true, mediaSourceId: source.Id, PlaySessionId: playSession, Tag: source.ETag });
    }
    if (source.TranscodingUrl) {
      playMethod = source.SupportsDirectStream && !forceTranscode ? 'DirectStream' : 'Transcode';
      var u = source.TranscodingUrl.replace(/([?&])api_key=[^&]*&?/i, '$1').replace(/[?&]$/, '');
      if (!/[?&]ApiKey=/i.test(u)) u += (u.indexOf('?') < 0 ? '?' : '&') + 'ApiKey=' + encodeURIComponent(Api.state.token);
      return Api.state.server + u;
    }
    return '';
  }

  function fail(text) {
    if (dead) return;
    App.busy(false);
    // a bumper that won't play is passed over
    if (inBumper) { playMain(); return; }
    msg.textContent = text;
    msg.classList.add('on');
    noteStop(false, true);
    var my = gen;
    setTimeout(function () {
      if (dead || my !== gen) return;
      // on a channel, a title that can't play is skipped
      if (params.queue) advance('next'); else leave();
    }, 3500);
  }

  /* open the item and play it. startMs: where to begin; opts: audioIndex, transcode */
  function begin(startMs, opts) {
    opts = opts || {};
    var my = ++gen;
    stopEngine();
    msg.classList.remove('on');
    App.busy(true);
    var reqBody = {
      UserId: Api.state.userId, DeviceProfile: tvDeviceProfile(), MaxStreamingBitrate: 80000000,
      StartTimeTicks: Math.round(startMs * 10000), AutoOpenLiveStream: false,
      EnableDirectPlay: !(opts.transcode || forcedTranscode), EnableDirectStream: !(opts.transcode || forcedTranscode), EnableTranscoding: true
    };
    if (opts.audioIndex !== undefined) reqBody.AudioStreamIndex = opts.audioIndex;
    if (src) reqBody.MediaSourceId = src.Id;
    Api.post('/Items/' + item.Id + '/PlaybackInfo', { body: reqBody }).then(function (info) {
      if (my !== gen || dead) return null;
      var source = info && info.MediaSources && info.MediaSources[0];
      if (!source || info.ErrorCode) { fail("This TV can't play that title."); return null; }
      src = source;
      playSession = info.PlaySessionId || source.PlaySessionId || '';
      var url = streamUrlFor(source, opts.transcode || forcedTranscode);
      if (!url) { fail("This TV can't play that title."); return null; }
      var streams = source.MediaStreams || [];
      audioStreams = streams.filter(function (s) { return s.Type === 'Audio'; });
      subStreams = streams.filter(function (s) {
        return s.Type === 'Subtitle' && (s.IsTextSubtitleStream || /^(srt|subrip|ass|ssa|vtt|webvtt|mov_text|text)$/i.test(s.Codec || ''));
      });
      audioIndex = opts.audioIndex !== undefined ? opts.audioIndex : (source.DefaultAudioStreamIndex !== undefined ? source.DefaultAudioStreamIndex : (audioStreams[0] ? audioStreams[0].Index : -1));
      updateQuality();
      var video = streams.filter(function (s) { return s.Type === 'Video'; })[0];
      durationMs = source.RunTimeTicks ? source.RunTimeTicks / 10000 : (item.RunTimeTicks ? item.RunTimeTicks / 10000 : 0);
      var handlers = {
        buffer: function (on) { buffering.classList.toggle('on', on); },
        ended: function () { onEnded(); },
        error: function () { onError(); }
      };
      var go = function () {
        return engine.open(url, startMs, handlers, !!(video && video.Width > 1920));
      };
      return go().then(function () {
        if (my !== gen || dead) return;
        App.busy(false);
        positionMs = startMs;
        paused = false;
        if (!started) { started = true; report('start'); } else { report('progress'); }
        if (subIndex < 0 && !subTouched && source.DefaultSubtitleStreamIndex >= 0) {
          var d = source.DefaultSubtitleStreamIndex;
          if (subStreams.some(function (s) { return s.Index === d; })) chooseSub(d);
        }
        showControls();
        startTick();
      });
    }).catch(function (err) {
      if (my !== gen || dead) return;
      App.busy(false);
      if (err && err.kind) fail(Api.friendly(err)); else retryAsTranscode(startMs);
    });
  }

  function retryAsTranscode(startMs) {
    if (forcedTranscode || !src || !src.TranscodingUrl && !src.SupportsTranscoding) { fail("This TV couldn't play that. The file may be in a format it doesn't support."); return; }
    forcedTranscode = true;
    App.toast('Trying another way to play this…', 2500);
    begin(startMs, { transcode: true });
  }

  function onError() {
    if (dead || ended) return;
    if (inBumper) { playMain(); return; }
    if (!forcedTranscode && playMethod !== 'Transcode') { retryAsTranscode(positionMs); return; }
    fail('Playback stopped because of an error.');
  }

  function stopEngine() {
    clearInterval(tickTimer);
    tickTimer = null;
    if (engine) { try { engine.stop(); } catch (e) { /* ignore */ } engine = null; }
    var host = screen;
    var useAv = (typeof App !== 'undefined' && App.platform && App.platform.supportsAVPlay)
      ? App.platform.supportsAVPlay()
      : (typeof webapis !== 'undefined' && !!webapis.avplay);
    engine = useAv ? makeAvEngine() : makeHtmlEngine(host);
  }

  function startTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(function () {
      if (dead || !engine || ended) return;
      if (!seeking && pendingSeek === null) positionMs = engine.time();
      if (!durationMs || engine.duration()) durationMs = engine.duration() || durationMs;
      showCue();
      extras.tick(positionMs);
      if (controls) paintCtl();
      if (!paused && Date.now() - lastReport >= REPORT_EVERY) report('progress');
    }, 250);
  }

  /* ---- seeking and pausing ---- */
  function jumpMs(deltaMs, label) {
    var base = pendingSeek !== null ? pendingSeek : positionMs;
    pendingSeek = clamp(base + deltaMs, 0, Math.max(0, durationMs - 1000));
    if (label) flashSeek(label);
    showControls(true);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(commitSeek, 350);
  }
  function seekBy(sign) {
    var now = Date.now();
    streak = now - lastSeekKey < 350 ? streak + 1 : 0;
    lastSeekKey = now;
    var step = streak < 4 ? 10000 : (streak < 12 ? 30000 : 60000);
    var delta = sign * step;
    var sec = Math.abs(Math.round(delta / 1000));
    var lbl = delta < 0 ? ('« ' + sec + 's') : (sec + 's »');
    var base = pendingSeek !== null ? pendingSeek : positionMs;
    pendingSeek = clamp(base + delta, 0, Math.max(0, durationMs - 1000));
    flashSeek(lbl);
    showControls(true);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(commitSeek, 450);
  }
  function commitSeek() {
    if (pendingSeek === null || !engine) return;
    var to = pendingSeek;
    seeking = true;
    pendingSeek = null;
    positionMs = to;
    cueAt = -3;
    engine.seek(to, function () {
      seeking = false;
      positionMs = engine ? engine.time() : to;
      report('progress');
    });
    if (!paused) hideTimer = setTimeout(hideControls, HIDE_AFTER);
  }
  /* jump straight to a place (skip, chapters) */
  function seekTo(ms) {
    if (!engine || ended) return;
    clearTimeout(seekTimer);
    clearTimeout(hideTimer);
    pendingSeek = clamp(ms, 0, Math.max(0, durationMs - 1000));
    commitSeek();
  }
  function setPaused(p) {
    if (!engine || ended) return;
    paused = p;
    if (p) engine.pause(); else engine.play();
    report('progress');
    if (p) { clearTimeout(hideTimer); showControls(true); } else showControls();
    paintCtl();
  }

  /* ---- the end of a film or an episode ---- */
  function leaveWithPostWatch(finishedItem) {
    if (typeof Seerr === 'undefined' || !finishedItem || params.trailer) { leave(); return; }
    var lookupId = (finishedItem.Type === 'Episode' && finishedItem.SeriesId) ? finishedItem.SeriesId : finishedItem.Id;
    var mediaType = finishedItem.Type === 'Episode' ? 'tv' : 'movie';
    var title = (finishedItem.Type === 'Episode' && finishedItem.SeriesName) ? finishedItem.SeriesName : finishedItem.Name;
    var bd = Api.img(finishedItem, 'backdrop', 1920, 1080);
    leave();
    Api.get('/Items/' + lookupId, { query: { fields: 'ProviderIds' }, noRedirect: true }).then(function (full) {
      var pids = (full && full.ProviderIds) || {};
      var tmdbId = pids.Tmdb || pids.tmdb;
      if (!tmdbId) return;
      Seerr.init().then(function (ok) {
        if (!ok) return;
        App.push('postwatch', { title: title, mediaType: mediaType, tmdbId: tmdbId, backdrop: bd });
      });
    }, function () { /* stay on previous screen */ });
  }

  function onEnded() {
    if (dead || ended) return;
    ended = true;
    positionMs = durationMs || positionMs;
    clearInterval(tickTimer);
    if (inBumper) { playMain(); return; }
    sendStop();
    noteStop(true);
    if (params.queue) { advance('next'); return; }
    if (params.trailer) { leave(); return; }
    if (item.Type !== 'Episode' || !item.SeriesId) { leaveWithPostWatch(item); return; }
    Api.get('/Shows/' + item.SeriesId + '/Episodes', {
      query: { startItemId: item.Id, limit: 2, fields: 'RunTimeTicks', imageTypeLimit: 1, enableImageTypes: 'Primary,Thumb,Backdrop' }
    }).then(function (r) {
      var list = (r && r.Items) || [];
      var after = null;
      list.forEach(function (e, i) { if (list[i - 1] && list[i - 1].Id === item.Id) after = e; });
      if (dead) return;
      if (!after) { leaveWithPostWatch(item); return; }
      showNext(after);
    }, function () { leave(); });
  }

  function showNext(ep) {
    nextItem = ep;
    controls = false;
    ctl.classList.remove('on');
    subsEl.style.display = 'none';
    nextName.textContent = [Fmt.episodeNo(ep), ep.Name].filter(Boolean).join(Fmt.SEP);
    var pic = Api.img(ep, 'wide', 360, 203);
    if (pic) nextImg.src = pic; else nextImg.removeAttribute('src');
    next.classList.add('on');
    nextFocus = 0;
    nextLeft = NEXT_SECONDS;
    paintNext();
    nextTimer = setInterval(function () {
      nextLeft--;
      if (nextLeft <= 0) { playNext(); return; }
      paintNext();
    }, 1000);
  }
  function paintNext() {
    nextCount.textContent = 'Starting in ' + nextLeft + (nextLeft === 1 ? ' second' : ' seconds');
    nextPlay.classList.toggle('f', nextFocus === 0);
    nextCancel.classList.toggle('f', nextFocus === 1);
  }
  function playNext() {
    clearInterval(nextTimer);
    nextTimer = null;
    next.classList.remove('on');
    var ep = nextItem;
    nextItem = null;
    if (!ep) return;
    // a fresh run for the next episode
    freshRun();
    item = ep; mainItem = ep; noted = false;
    setTitles();
    begin(backedUp(ep.UserData && ep.UserData.PlaybackPositionTicks ? ep.UserData.PlaybackPositionTicks / 10000 : 0));
  }

  /* Settings > Resume pre-roll: back up a few seconds when picking a film up again */
  function backedUp(ms) { return ms > 0 ? Math.max(0, ms - Settings.preroll() * 1000) : 0; }
  /* leave this episode for another (the credits card, the episode list) through the next-episode path;
   * finished: report it as watched to the end */
  function playEpisode(ep, finished) {
    if (!ep || dead) return;
    clearTimeout(seekTimer);
    pendingSeek = null;
    if (finished) positionMs = durationMs || positionMs;
    sendStop();
    nextItem = ep;
    playNext();
  }

  /* the second row of the controls: Audio, Subtitles, then the extras' buttons */
  function ctlButtons() {
    var list = [];
    if (audioStreams.length > 1) list.push({ btn: audioBtn, run: audioMenu });
    if (subStreams.length) list.push({ btn: subBtn, run: subMenu });
    return list.concat(extras.buttons());
  }

  function sendStop() {
    if (stoppedSent || !started) return;
    stoppedSent = true;
    report('stop');
  }

  function setTitles() {
    if (item.Type === 'Episode') {
      nameEl.textContent = item.SeriesName || item.Name;
      subNameEl.textContent = [Fmt.episodeNo(item), item.Name].filter(Boolean).join(Fmt.SEP);
    } else {
      nameEl.textContent = item.Name;
      subNameEl.textContent = Fmt.meta(item, false);
    }
  }

  /* ---- a title's run: the bumper, the stop note, Roulette's queue ---- */
  function freshRun() {
    src = null; updateQuality(); started = false; ended = false; stoppedSent = false; forcedTranscode = false;
    subIndex = -1; subTouched = false; cues = []; cueAt = -3; positionMs = 0; durationMs = 0; paused = false;
    pendingSeek = null; msg.classList.remove('on');
  }

  /* where the title stopped, once (a bumper is not the title and notes nothing) */
  function noteStop(finished, failed) {
    if (noted || !step || !params.onStop) return;
    noted = true;
    var m = mainItem || { Id: step.itemId };
    var pos = inBumper || !started ? (step.startTicks ? step.startTicks / 10000 : 0) : positionMs;
    try {
      params.onStop({ id: m.Id, type: m.Type, name: m.Name, positionMs: pos,
        durationMs: m.RunTimeTicks ? m.RunTimeTicks / 10000 : durationMs, finished: !!finished, failed: !!failed });
    } catch (e) { /* the page's note is not worth breaking playback */ }
  }

  /* open a step: fetch the title, play the bumper first (a film from 0:00, Settings > Bumper on, the
   * step not saying bumper: false), then the title */
  function openStep(st) {
    step = st;
    noted = false;
    inBumper = false;
    mainItem = null;
    var my = ++gen;
    stopEngine();
    freshRun();
    App.busy(true);
    Api.get('/Items/' + st.itemId, { query: { fields: 'RunTimeTicks,MediaSources' } }).then(function (it) {
      if (dead || my !== gen) { App.busy(false); return null; }
      mainItem = it;
      item = it;
      setTitles();
      if (st.bumper === false || st.startTicks > 0 || it.Type !== 'Movie' || !Settings.bumper()) { App.busy(false); playMain(); return null; }
      return pickBumper().then(function (b) {
        App.busy(false);
        if (dead || my !== gen) return;
        if (!b) { playMain(); return; }
        inBumper = true;
        item = b;
        setTitles();
        begin(0);
      }, function () {
        // no answer about the Intros library: the film without a bumper
        App.busy(false);
        if (!dead && my === gen) playMain();
      });
    }, function (err) {
      App.busy(false);
      if (dead || my !== gen) return;
      fail(Api.friendly(err));
    });
  }

  function playMain() {
    inBumper = false;
    freshRun();
    item = mainItem;
    setTitles();
    var startTicks = step && step.startTicks || 0;
    var start = startTicks / 10000;
    // a film that was nearly finished starts again from the top
    if (item.RunTimeTicks && startTicks > item.RunTimeTicks * 0.95) start = 0;
    begin(backedUp(start));   // Settings > Resume pre-roll
  }

  /* on along the queue: 'next' (the end of a title), 'skip' or 'back' (the channel buttons) */
  function advance(kind) {
    var fn = params.queue && params.queue[kind];
    if (!fn || advancing) { if (!fn) leave(); return; }
    if (!ended) sendStop();
    noteStop(false);
    advancing = true;
    var my = ++gen;
    clearInterval(tickTimer);
    if (engine) { try { engine.stop(); } catch (e) { /* ignore */ } engine = null; }
    App.busy(true);
    Promise.resolve(fn()).then(function (next) {
      advancing = false;
      App.busy(false);
      if (dead || my !== gen) return;
      if (!next) { leave(); return; }
      ctlFocus = 'bar';
      openStep(next);
    }, function () {
      advancing = false;
      App.busy(false);
      if (!dead && my === gen) leave();
    });
  }

  function leave() {
    if (dead) return;
    noteStop(false);
    cleanup();
    App.pop();
  }

  function cleanup() {
    if (dead) return;
    if (!ended) sendStop();
    dead = true;
    gen++;
    clearTimeout(hideTimer); clearTimeout(seekTimer); clearTimeout(badgeTimer); clearInterval(tickTimer); clearInterval(nextTimer);
    extras.destroy();
    if (engine) { try { engine.stop(); } catch (e) { /* ignore */ } engine = null; }
    App.busy(false);
    document.body.classList.remove('playing');
  }

  /* ---- keys ---- */
  me.onKey = function (code) {
    if (next.classList.contains('on')) {
      if (code === Keys.LEFT) nextFocus = 0;
      else if (code === Keys.RIGHT) nextFocus = 1;
      else if (code === Keys.ENTER) { if (nextFocus === 0) playNext(); else { clearInterval(nextTimer); leave(); } return true; }
      else if (code === Keys.BACK) { clearInterval(nextTimer); leave(); return true; }
      paintNext();
      return true;
    }
    if (extras.onKey(code)) return true;
    if (code === Keys.BACK || code === Keys.STOP) { leave(); return true; }
    // a channel's Previous and Skip, top right: Up from the bar (or from the skip pill, which sits
    // between them), Down back to the bar; the media keys still play, pause and seek
    if (controls && ctlFocus === 'chan' && (code === Keys.LEFT || code === Keys.RIGHT || code === Keys.UP || code === Keys.DOWN || code === Keys.ENTER)) {
      if (code === Keys.LEFT && canBack()) chanBtn = 0;
      else if (code === Keys.RIGHT) chanBtn = 1;
      else if (code === Keys.DOWN) ctlFocus = 'bar';
      else if (code === Keys.ENTER) { advance(chanBtn === 0 ? 'back' : 'skip'); return true; }
      showControls();
      return true;
    }
    if (!engine || !started) {
      if (hasChan() && (code === Keys.UP || code === Keys.DOWN || code === Keys.ENTER)) showControls();
      return true;
    }
    switch (code) {
      case Keys.PLAY: setPaused(false); break;
      case Keys.PAUSE: setPaused(true); break;
      case Keys.PLAYPAUSE: setPaused(!paused); break;
      case Keys.FF: seekBy(3); break;
      case Keys.RW: seekBy(-3); break;
      case Keys.LEFT:
        if (controls && ctlFocus === 'trans') { if (transIdx > 0) transIdx--; showControls(); }
        else if (controls && ctlFocus === 'btns') { if (ctlBtn > 0) ctlBtn--; showControls(); }
        else seekBy(-1);
        break;
      case Keys.RIGHT:
        if (controls && ctlFocus === 'trans') { if (transIdx < transBtns.length - 1) transIdx++; showControls(); }
        else if (controls && ctlFocus === 'btns') { if (ctlBtn < ctlButtons().length - 1) ctlBtn++; showControls(); }
        else seekBy(1);
        break;
      case Keys.UP:
        if (!controls) { ctlFocus = 'trans'; transIdx = 3; showControls(); }
        else if (ctlFocus === 'btns') { ctlFocus = 'trans'; showControls(); }
        else if (ctlFocus === 'trans') { ctlFocus = 'bar'; showControls(); }
        else if ((ctlFocus === 'bar' || ctlFocus === 'skip') && hasChan()) { ctlFocus = 'chan'; chanBtn = 1; showControls(true); }
        else { ctlFocus = 'bar'; showControls(); }
        break;
      case Keys.DOWN:
        if (!controls) { ctlFocus = 'trans'; transIdx = 3; showControls(); }
        else if (ctlFocus === 'bar') { ctlFocus = 'trans'; showControls(); }
        else if (ctlFocus === 'trans' && hasPickers()) { ctlFocus = 'btns'; ctlBtn = 0; showControls(); }
        else showControls();
        break;
      case Keys.ENTER:
        if (controls && ctlFocus === 'trans') { transBtns[transIdx].run(); }
        else if (controls && ctlFocus === 'btns') { var b = ctlButtons()[ctlBtn]; if (b) b.run(); }
        else if (!controls && !paused) { ctlFocus = 'trans'; transIdx = 3; setPaused(true); }
        else setPaused(!paused);
        break;
    }
    return true;
  };

  /* commands from another device (js/remote.js): Pause, Unpause, PlayPause, Stop, Seek (ticks),
   * NextTrack and PreviousTrack (a channel's Skip and Previous); anything else is ignored */
  me.remote = function (cmd, ticks) {
    if (dead) return;
    if (cmd === 'Stop') { leave(); return; }
    if (cmd === 'NextTrack' && hasChan()) { advance('skip'); return; }
    if (cmd === 'PreviousTrack' && canBack()) { advance('back'); return; }
    if (!engine || !started || inBumper) return;
    if (cmd === 'Pause') setPaused(true);
    else if (cmd === 'Unpause') setPaused(false);
    else if (cmd === 'PlayPause') setPaused(!paused);
    else if (cmd === 'Seek') seekTo(ticks / 10000);
  };

  me.destroy = function () { cleanup(); };

  me.onShow = function () {
    document.body.classList.add('playing');
    engine = null;
    paintCtl();
    openStep({ itemId: params.itemId, startTicks: params.startTicks || 0, bumper: params.trailer ? false : params.bumper });
  };

  return me;
};
