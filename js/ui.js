/* Shared pieces the screens build with: key codes, text formatting, buttons, text fields and the
 * horizontal Row of cards (recycled, scrolled with transforms). Nothing here listens for keys: the
 * screens call row.move() and friends from their own onKey. */
var Keys = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009,
  PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, STOP: 413, FF: 417, RW: 412, EXIT: 10182,
  IME_DONE: 65376, IME_CANCEL: 65385
};

function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

var Fmt = {
  SEP: ' · ',
  runtime: function (ticks) {
    var m = Math.round(ticks / 600000000);
    if (m < 1) return '';
    return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
  },
  clock: function (ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    return (h > 0 ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
  },
  /* year, age rating, length: the line under a title */
  meta: function (item, withRuntime) {
    var parts = [];
    if (item.ProductionYear) parts.push(String(item.ProductionYear));
    if (item.OfficialRating) parts.push(item.OfficialRating);
    if (withRuntime !== false && item.RunTimeTicks) {
      var r = Fmt.runtime(item.RunTimeTicks);
      if (r) parts.push(r);
    }
    return parts.join(Fmt.SEP);
  },
  episodeNo: function (item) {
    var s = '';
    if (item.ParentIndexNumber !== undefined && item.ParentIndexNumber !== null) s += 'S' + item.ParentIndexNumber + ' ';
    if (item.IndexNumber !== undefined && item.IndexNumber !== null) s += 'E' + item.IndexNumber;
    return s.trim();
  },
  percent: function (item) {
    var ud = item.UserData;
    if (!ud || ud.Played) return 0;
    if (ud.PlayedPercentage > 0) return ud.PlayedPercentage;
    if (ud.PlaybackPositionTicks > 0 && item.RunTimeTicks) return ud.PlaybackPositionTicks * 100 / item.RunTimeTicks;
    return 0;
  },
  quality: function (source, isTranscode, audioIndex) {
    if (!source) return null;
    if (source.MediaSources && source.MediaSources.length) source = source.MediaSources[0];
    var streams = source.MediaStreams || [];
    if (!streams.length) return null;
    var video = null, audioStream = null, firstAudio = null, i, s;
    var wantAudio = (audioIndex !== undefined && audioIndex !== null && audioIndex >= 0)
      ? audioIndex
      : (source.DefaultAudioStreamIndex !== undefined && source.DefaultAudioStreamIndex !== null && source.DefaultAudioStreamIndex >= 0 ? source.DefaultAudioStreamIndex : -1);
    for (i = 0; i < streams.length; i++) {
      s = streams[i];
      if (!video && s.Type === 'Video') video = s;
      else if (s.Type === 'Audio') {
        if (!firstAudio) firstAudio = s;
        if (wantAudio >= 0 && s.Index === wantAudio) audioStream = s;
      }
    }
    if (!video) return null;
    if (!audioStream) audioStream = firstAudio;

    var w = video.Width || 0, h = video.Height || 0;
    var res = '';
    if (w > 0 || h > 0) {
      if (h >= 1600 || w >= 3000) res = '4K';
      else if (h >= 900 || w >= 1800) res = '1080p';
      else if (h >= 600 || w >= 1200) res = '720p';
      else res = 'SD';
    }

    var vrt = String(video.VideoRangeType || '').toUpperCase();
    var vr = String(video.VideoRange || '').toUpperCase();
    var hdr = '';
    if (vrt && vrt !== 'SDR') {
      if (vrt.indexOf('DOVI') >= 0 || vrt.indexOf('DOLBY') >= 0) hdr = 'Dolby Vision';
      else if (vrt.indexOf('HDR10PLUS') >= 0 || vrt.indexOf('HDR10+') >= 0) hdr = 'HDR10+';
      else if (vrt.indexOf('HDR10') >= 0) hdr = 'HDR10';
      else if (vrt.indexOf('HLG') >= 0) hdr = 'HLG';
      else if (vrt.indexOf('HDR') >= 0) hdr = 'HDR';
    } else if (vr && vr !== 'SDR') {
      if (vr.indexOf('DOVI') >= 0 || vr.indexOf('DOLBY') >= 0) hdr = 'Dolby Vision';
      else if (vr.indexOf('HDR') >= 0) hdr = 'HDR';
    }

    var CODEC_MAP = {
      hevc: 'HEVC', h265: 'HEVC', x265: 'HEVC',
      h264: 'H.264', avc: 'H.264', avc1: 'H.264', x264: 'H.264',
      av1: 'AV1', vp9: 'VP9', vp8: 'VP8', vc1: 'VC-1',
      mpeg2video: 'MPEG2', mpeg2: 'MPEG2', mpeg4: 'MPEG4'
    };
    var rawCodec = String(video.Codec || '').toLowerCase();
    var codec = rawCodec ? (CODEC_MAP[rawCodec] || rawCodec.toUpperCase()) : '';

    var audio = '';
    if (audioStream) {
      var prof = String(audioStream.Profile || '').toLowerCase();
      var ch = audioStream.Channels || 0;
      var layout = String(audioStream.ChannelLayout || '').toLowerCase();
      if (prof.indexOf('atmos') >= 0) audio = 'Atmos';
      else if (ch >= 8 || layout.indexOf('7.1') >= 0) audio = '7.1';
      else if (ch >= 6 || layout.indexOf('5.1') >= 0) audio = '5.1';
      else if (ch === 2 || layout === 'stereo' || layout === '2.0') audio = 'Stereo';
      else if (ch === 1 || layout === 'mono') audio = 'Mono';
      else if (ch > 2) audio = ch + 'ch';
    }

    var parts = [];
    var videoHead = [res, hdr].filter(Boolean).join(' ');
    if (videoHead) parts.push(videoHead);
    if (codec) parts.push(codec);
    if (audio) parts.push(audio);

    var mode = '';
    if (isTranscode === true) mode = 'Transcode';
    else if (isTranscode === false) mode = 'Direct Play';
    if (mode) parts.push(mode);

    if (!parts.length) return null;
    return {
      res: res,
      hdr: hdr,
      codec: codec,
      audio: audio,
      mode: mode,
      is4k: res === '4K',
      isTranscode: isTranscode === true,
      text: parts.join(Fmt.SEP)
    };
  }
};

var UI = {
  /* a pill button; opts: text, icon (css class of a 36px glyph), round */
  button: function (opts) {
    var b = el('div', 'btn' + (opts.round ? ' round' : ''));
    if (opts.icon) b.appendChild(el('i', 'ico ' + opts.icon));
    if (opts.text) b.appendChild(el('span', '', opts.text));
    return b;
  },
  setIcon: function (btn, icon) {
    var i = btn.firstChild;
    if (i && i.className.indexOf('ico') === 0) i.className = 'ico ' + icon;
  },
  setLabel: function (btn, text) {
    var s = btn.querySelector('span');
    if (s) s.textContent = text;
  },
  /* a native text box: Enter on it opens the TV keyboard (see App.focusInput) */
  field: function (opts) {
    var f = el('div', 'field');
    var input = el('input');
    input.type = opts.password ? 'password' : 'text';
    input.value = opts.value || '';
    input.placeholder = opts.placeholder || '';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('spellcheck', 'false');
    f.appendChild(input);
    f.input = input;
    return f;
  },
  marquee: function () {
    var m = el('div', 'marq');
    ['fill', 'ring', 'bulbs', 'words'].forEach(function (c) { m.appendChild(el('i', c)); });
    return m;
  }
};

/* ---- Rows of cards ---- */

var ROW_LABEL = 58;      // the row title's line
var CARD_TOP = 24;       // room above the art for the grown, ringed card
var CARD_CAPTION = 112;  // room under the art for the caption
var ROW_LEFT = 96;       // where the first card starts
var VIEW_W = 1824;       // card area, from ROW_LEFT to the screen edge

var KINDS = {
  wide:    { w: 390, h: 220, gap: 40, art: 'wide' },
  episode: { w: 390, h: 220, gap: 40, art: 'wide' },
  poster:  { w: 169, h: 254, gap: 30, art: 'poster' },
  season:  { w: 169, h: 254, gap: 30, art: 'poster' },
  person:  { w: 169, h: 254, gap: 30, art: 'person' }
};

function cardInfo(item, kind) {
  var d = KINDS[kind];
  var info = { title: item.Name || '', sub: '', img: '', pct: 0, played: false };
  var ud = item.UserData;
  info.played = !!(ud && ud.Played);
  info.img = Api.img(item, d.art, d.w, d.h);
  if (kind === 'person') {
    info.sub = item.Role || item.Type || '';
  } else if (kind === 'season') {
    info.sub = item.ChildCount ? item.ChildCount + (item.ChildCount === 1 ? ' episode' : ' episodes') : '';
  } else if (kind === 'episode') {
    var no = item.IndexNumber !== undefined && item.IndexNumber !== null ? 'E' + item.IndexNumber : '';
    var len = item.RunTimeTicks ? Fmt.runtime(item.RunTimeTicks) : '';
    info.sub = [no, len].filter(Boolean).join(Fmt.SEP);
    info.pct = Fmt.percent(item);
  } else if (item.Type === 'Episode') {
    info.title = item.SeriesName || item.Name;
    info.sub = [Fmt.episodeNo(item), item.Name].filter(Boolean).join(Fmt.SEP);
    info.pct = Fmt.percent(item);
  } else {
    info.sub = Fmt.meta(item, false);
    info.pct = Fmt.percent(item);
  }
  return info;
}

function makeCard() {
  var c = el('div', 'card');
  var art = el('div', 'art');
  var img = el('img');
  img.onload = function () { img.className = 'ld'; };
  img.onerror = function () { img.className = ''; c.classList.add('noimg'); };
  var ph = el('div', 'ph');
  var prog = el('div', 'prog');
  var bar = el('i');
  prog.appendChild(bar);
  var rem = el('div', 'rem');
  var tick = el('div', 'tick');
  var ring = el('div', 'ring');
  art.appendChild(ph); art.appendChild(img); art.appendChild(prog); art.appendChild(rem); art.appendChild(tick); art.appendChild(ring);
  var cap = el('div', 'cap');
  var t = el('b'), s = el('span');
  cap.appendChild(t); cap.appendChild(s);
  c.appendChild(art); c.appendChild(cap);
  c._img = img; c._ph = ph; c._prog = prog; c._bar = bar; c._rem = rem; c._tick = tick; c._t = t; c._s = s;
  return c;
}

function remText(item) {
  var ud = item && item.UserData;
  if (!ud || !ud.PlaybackPositionTicks || !item.RunTimeTicks) return '';
  var leftMin = Math.round((item.RunTimeTicks - ud.PlaybackPositionTicks) / 600000000);
  if (leftMin < 1) return '';
  return leftMin >= 60 ? Math.floor(leftMin / 60) + 'h ' + (leftMin % 60) + 'm left' : leftMin + 'm left';
}

function fillCard(c, item, kind, x) {
  var info = cardInfo(item, kind);
  c.style.transform = 'translate3d(' + x + 'px,0,0)';
  c.className = 'card';
  c._t.textContent = info.title;
  c._s.textContent = info.sub;
  c._ph.textContent = info.title;
  c._tick.style.display = info.played ? 'block' : 'none';
  c._prog.style.display = info.pct > 0 ? 'block' : 'none';
  if (info.pct > 0) c._bar.style.width = Math.min(100, Math.round(info.pct)) + '%';
  var rt = info.pct > 0 ? remText(item) : '';
  c._rem.style.display = rt ? 'block' : 'none';
  c._rem.textContent = rt;
  c._img.className = '';
  if (info.img) {
    if (c._img.getAttribute('src') !== info.img) c._img.src = info.img;
    else c._img.className = 'ld';
  } else {
    c._img.removeAttribute('src');
    c.classList.add('noimg');
  }
}

/* opts: kind, title, items (null while loading), onMore (called when focus nears the end), cls */
function Row(opts) {
  this.kind = opts.kind;
  this.d = KINDS[opts.kind];
  this.pitch = this.d.w + this.d.gap;
  this.items = opts.items || null;
  this.index = 0;
  this.active = false;
  this.focused = false;
  this.offset = 0;
  this.cards = {};
  this.pool = [];
  this.onMore = opts.onMore || null;
  this.el = el('div', 'row k-' + opts.kind + (opts.cls ? ' ' + opts.cls : ''));
  this.titleEl = el('div', 'row-title', opts.title);
  this.view = el('div', 'row-view');
  this.strip = el('div', 'row-strip');
  this.view.appendChild(this.strip);
  this.el.appendChild(this.titleEl);
  this.el.appendChild(this.view);
}

Row.prototype.height = function () {
  return ROW_LABEL + CARD_TOP + this.d.h + CARD_CAPTION;
};

Row.prototype.count = function () { return this.items ? this.items.length : 0; };

Row.prototype.selected = function () {
  return this.items && this.items[this.index] ? this.items[this.index] : null;
};

Row.prototype.setItems = function (items) {
  this.items = items;
  this.index = clamp(this.index, 0, Math.max(0, items.length - 1));
  this.releaseAll();
  this.offset = 0;
  if (this.active) this.layout();
};

Row.prototype.append = function (more) {
  for (var i = 0; i < more.length; i++) this.items.push(more[i]);
  if (this.active) this.layout();
};

Row.prototype.setActive = function (on) {
  if (this.active === on) return;
  this.active = on;
  if (on) this.layout(); else this.releaseAll();
};

Row.prototype.setFocus = function (on) {
  this.focused = on;
  this.el.classList.toggle('rf', on);
};

Row.prototype.releaseAll = function () {
  for (var k in this.cards) {
    if (!this.cards.hasOwnProperty(k)) continue;
    this.strip.removeChild(this.cards[k]);
    this.pool.push(this.cards[k]);
  }
  this.cards = {};
};

Row.prototype.layout = function () {
  var n = this.count();
  var lo, hi;
  if (!this.items) {
    // loading: a few quiet placeholders
    n = 9;
    for (var s = 0; s < n; s++) {
      if (this.cards[s]) continue;
      var sc = this.pool.pop() || makeCard();
      sc.className = 'card skel';
      sc.style.transform = 'translate3d(' + s * this.pitch + 'px,0,0)';
      this.strip.appendChild(sc);
      this.cards[s] = sc;
    }
    return;
  }
  var maxOffset = Math.max(0, n * this.pitch - this.d.gap - VIEW_W);
  this.offset = clamp((this.index - 1) * this.pitch, 0, maxOffset);
  this.strip.style.transform = 'translate3d(' + (-this.offset) + 'px,0,0)';
  var first = Math.floor(this.offset / this.pitch);
  var visible = Math.ceil(VIEW_W / this.pitch);
  lo = Math.max(0, first - 1);
  hi = Math.min(n - 1, first + visible + 1);
  var k, i;
  for (k in this.cards) {
    if (!this.cards.hasOwnProperty(k)) continue;
    i = +k;
    if (i < lo || i > hi || !this.items) {
      this.strip.removeChild(this.cards[k]);
      this.pool.push(this.cards[k]);
      delete this.cards[k];
    }
  }
  for (i = lo; i <= hi; i++) {
    var c = this.cards[i];
    if (!c) {
      c = this.pool.pop() || makeCard();
      fillCard(c, this.items[i], this.kind, i * this.pitch);
      this.strip.appendChild(c);
      this.cards[i] = c;
    }
    if (i === this.index) c.classList.add('f'); else c.classList.remove('f');
  }
};

/* move along the row; true when the focus moved */
Row.prototype.move = function (dx) {
  var n = this.count();
  if (!n) return false;
  var next = clamp(this.index + dx, 0, n - 1);
  if (next === this.index) return false;
  var old = this.cards[this.index];
  if (old) old.classList.remove('f');
  this.index = next;
  this.layout();
  if (this.onMore && n - next <= 6) this.onMore(this);
  return true;
};

/* repaint one card after its item changed (watched, progress) */
Row.prototype.refreshCard = function (i) {
  var c = this.cards[i];
  if (c) {
    fillCard(c, this.items[i], this.kind, i * this.pitch);
    if (i === this.index) c.classList.add('f');
  }
};

Row.prototype.destroy = function () {
  this.releaseAll();
  if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
};
