/* Theme: one palette, held as CSS custom properties on <html>. Read from the server exactly as the
 * other Admit One apps do (DisplayPreferences "admitone", client "admitone", CustomPrefs theme / themeMain /
 * themeAccent). It is written only by the picker in Settings (js/settings.js), never anywhere else. The maths is Palette.from of the desktop and TV apps. */
var Theme = (function () {
  var SAVED = 'admitone.theme';

  function ember() {
    return {
      ground: '#2F3128', groundDeep: '#1C1D17', raised: '#3D4034', line: '#565948',
      accent: '#F56E0F', onAccent: '#1C1D17', text: '#E4E6D6', muted: '#A9AC98'
    };
  }

  var PRESETS = {
    ember: ['#2F3128', '#F56E0F'],
    velvet: ['#2B1A1E', '#E8B04A'],
    'drive-in': ['#161B2E', '#FF4F9A'],
    matinee: ['#1E2B2C', '#F2C94C'],
    noir: ['#1C1C1E', '#E0313E'],
    arcade: ['#1F1633', '#2EE6D6'],
    forest: ['#1B2A20', '#FF9F1C'],
    'rental-night': ['#14204F', '#F7C600'],
    cyberpunk: ['#111328', '#FCEE0A'],
    'midnight-gold': ['#0E1525', '#E6B84C'],
    'vhs-sunset': ['#22132B', '#FF6B4A'],
    'scifi-ice': ['#101E28', '#38BDF8'],
    'crimson-cinema': ['#240E14', '#FF3B5C'],
    'emerald-lounge': ['#0F211B', '#34D399']
  };

  function isHex(v) { return typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function hexToRgb(hex) {
    return [parseInt(hex.substr(1, 2), 16), parseInt(hex.substr(3, 2), 16), parseInt(hex.substr(5, 2), 16)];
  }

  function toHex(n) {
    n = Math.round(clamp(n, 0, 255));
    return (n < 16 ? '0' : '') + n.toString(16).toUpperCase();
  }

  function rgbToHsl(rgb) {
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var l = (mx + mn) / 2, d = mx - mn, h = 0, s = 0;
    if (d > 0.00001) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) { h = (g - b) / d + (g < b ? 6 : 0); }
      else if (mx === g) { h = (b - r) / d + 2; }
      else { h = (r - g) / d + 4; }
      h *= 60;
    }
    return [h, s, l];
  }

  function hue(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 0.5) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToHex(h, s, l) {
    if (s <= 0.00001) { var v = Math.round(l * 255); return '#' + toHex(v) + toHex(v) + toHex(v); }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q, hk = h / 360;
    return '#' + toHex(hue(p, q, hk + 1 / 3) * 255) + toHex(hue(p, q, hk) * 255) + toHex(hue(p, q, hk - 1 / 3) * 255);
  }

  function luminance(hex) {
    var c = hexToRgb(hex).map(function (x) {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function paletteFrom(main, accent) {
    if (main.toUpperCase() === '#2F3128' && accent.toUpperCase() === '#F56E0F') return ember();
    var hsl = rgbToHsl(hexToRgb(main));
    var h = hsl[0], s = hsl[1], l = clamp(hsl[2], 0.06, 0.22);
    var deep = hslToHex(h, s, l * 0.57);
    var p = ember();
    p.ground = hslToHex(h, s, l);
    p.groundDeep = deep;
    p.raised = hslToHex(h, s, l + 0.052);
    p.line = hslToHex(h, s, l + 0.141);
    p.text = hslToHex(h, clamp(s * 2.35, 0, 0.24), 0.87);
    p.muted = hslToHex(h, clamp(s, 0, 0.15), 0.635);
    p.accent = accent.toUpperCase();
    p.onAccent = luminance(accent) > 0.3 ? deep : '#FFFFFF';
    return p;
  }

  function apply(p) {
    var s = document.documentElement.style;
    var rgb = hexToRgb(p.accent);
    s.setProperty('--ground', p.ground);
    s.setProperty('--ground-deep', p.groundDeep);
    s.setProperty('--raised', p.raised);
    s.setProperty('--line', p.line);
    s.setProperty('--accent', p.accent);
    s.setProperty('--accent-rgb', rgb[0] + ',' + rgb[1] + ',' + rgb[2]);
    s.setProperty('--on-accent', p.onAccent);
    s.setProperty('--text', p.text);
    s.setProperty('--muted', p.muted);
  }

  var cur = ember();       // the palette on screen
  var curId = 'ember';     // the preset it came from ('custom' for a hand-made one)

  function pref(prefs, name) {
    var want = name.toLowerCase();
    for (var k in prefs) if (prefs.hasOwnProperty(k) && k.toLowerCase() === want) return prefs[k];
    return undefined;
  }

  return {
    ember: ember,
    /* for the Settings picker (the writing itself lives in js/settings.js) */
    presets: function () { return PRESETS; },
    paletteFor: paletteFrom,
    palette: function () { return cur; },
    currentId: function () { return curId; },
    /* show a preset at once and remember it on this TV */
    use: function (id) {
      if (!PRESETS[id]) return;
      cur = paletteFrom(PRESETS[id][0], PRESETS[id][1]);
      curId = id;
      apply(cur);
      Api.lsSet(SAVED, JSON.stringify(cur));
    },
    /* the last theme this TV wore, so the sign-in screens and the first paint match */
    loadSaved: function () {
      var p = ember();
      try {
        var saved = JSON.parse(Api.lsGet(SAVED));
        if (saved) for (var k in p) if (isHex(saved[k])) p[k] = saved[k];
      } catch (e) { /* none saved: Ember */ }
      cur = p;
      apply(p);
    },
    /* read-only: GET the shared record, apply it, remember it. Failure keeps whatever is showing. */
    loadFromServer: function () {
      return Api.get('/DisplayPreferences/admitone', { query: { client: 'admitone' }, noRedirect: true }).then(function (json) {
        var p = ember();
        var id = 'ember';
        var prefs = json && json.CustomPrefs;
        if (prefs) {
          id = String(pref(prefs, 'theme') || 'ember').toLowerCase();
          if (id === 'custom') {
            var m = pref(prefs, 'themeMain'), a = pref(prefs, 'themeAccent');
            if (isHex(m) && isHex(a)) p = paletteFrom(m, a);
          } else if (PRESETS[id]) {
            p = paletteFrom(PRESETS[id][0], PRESETS[id][1]);
          }
        }
        curId = PRESETS[id] ? id : (id === 'custom' ? 'custom' : 'ember');
        cur = p;
        apply(p);
        Api.lsSet(SAVED, JSON.stringify(p));
      }).catch(function () { /* keep the current look */ });
    }
  };
})();
