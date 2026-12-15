/* Seerr + Jellyfin Storage client and shared Request Modal for Admit One TV (strict ES5).
 * Auto-derives Seerr's URL from the active Jellyfin server (:5055 on LAN/VPN, :8443 on HTTPS),
 * loads the Seerr API key from the signed-in user's Jellyfin DisplayPreferences ("admitone" record,
 * cached in localStorage — never hardcoded in source), and provides:
 *   - Browse / Search / Recommendations / Request endpoints
 *   - Live media drive usage via Jellyfin's /System/Info/Storage
 *   - Reusable Drive Storage Gauge widget (Seerr.buildStorageBar)
 *   - Reusable interactive Request / Preview overlay (Seerr.openModal) for Explore, Detail & Post-Watch */
var Seerr = (function () {
  var CACHE_KEY = 'admitone.seerr';
  var TIMEOUT = 12000;
  var cfg = { url: '', apiKey: '', radarrKey: '', showExplore: true, userId: '', loaded: false };
  var storageCache = { data: null, at: 0 };
  var radarrCache = null;
  var initInFlight = null;

  function trimStr(s) {
    return String(s || '').replace(/^\s+|\s+$/g, '');
  }

  function loadLocal() {
    try {
      var raw = Api.lsGet(CACHE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && o.url) cfg.url = o.url;
        if (o && o.apiKey) cfg.apiKey = o.apiKey;
        if (o && o.radarrKey) cfg.radarrKey = o.radarrKey;
        if (o && typeof o.showExplore === 'boolean') cfg.showExplore = o.showExplore;
        else if (o && o.showExplore === 'false') cfg.showExplore = false;
        if (o && o.userId) cfg.userId = o.userId;
      }
    } catch (e) { /* ignore */ }
  }
  loadLocal();

  function saveLocal() {
    Api.lsSet(CACHE_KEY, JSON.stringify({
      url: cfg.url,
      apiKey: cfg.apiKey,
      radarrKey: cfg.radarrKey,
      showExplore: cfg.showExplore,
      userId: cfg.userId
    }));
  }

  function syncUser() {
    var uid = (Api.state && Api.state.userId) || '';
    if (cfg.userId && uid && cfg.userId !== uid) {
      cfg.url = '';
      cfg.apiKey = '';
      cfg.radarrKey = '';
      cfg.showExplore = true;
      cfg.loaded = false;
      cfg.userId = uid;
      radarrCache = null;
      initInFlight = null;
      saveLocal();
    } else if (!cfg.userId && uid) {
      cfg.userId = uid;
    }
  }

  function isConfigured() {
    return !!trimStr(cfg.apiKey);
  }

  function normalizeUrl(raw) {
    var s = trimStr(raw);
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) {
      var local = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/|$)/.test(s) ||
        /^localhost(:\d+)?(\/|$)/i.test(s) ||
        /^[^\/]+\.local(:\d+)?(\/|$)/i.test(s);
      s = (local ? 'http://' : 'https://') + s;
    }
    s = s.replace(/\/+$/, '');
    if (!/^https?:\/\/[^\/\s]+/i.test(s)) return '';
    return s;
  }

  function activeServer() {
    return (Api.server ? Api.server() : (Api.state && Api.state.server)) || '';
  }

  function deriveRadarrUrl() {
    var srv = activeServer();
    if (!srv) return '';
    // Radarr is not exposed on public Funnel
    if (/^https:\/\//i.test(srv) && !/:\d+$/.test(srv)) return '';
    if (/:8096(\/|$)/.test(srv)) return srv.replace(/:8096(\/|$)/, ':7878$1').replace(/\/+$/, '');
    return srv.replace(/:\d+$/, '').replace(/\/+$/, '') + ':7878';
  }

  function defaultDerivedUrl() {
    var srv = activeServer();
    if (!srv) return '';
    // Tailscale Funnel (https without explicit port) serves Seerr on :8443
    if (/^https:\/\//i.test(srv) && !/:\d+$/.test(srv)) return srv.replace(/\/+$/, '') + ':8443';
    // LAN or Tailscale IP with :8096 -> swap to :5055
    if (/:8096(\/|$)/.test(srv)) return srv.replace(/:8096(\/|$)/, ':5055$1').replace(/\/+$/, '');
    return srv.replace(/:\d+$/, '').replace(/\/+$/, '') + ':5055';
  }

  function deriveUrl() {
    if (cfg.url) return cfg.url.replace(/\/+$/, '');
    return defaultDerivedUrl();
  }

  function init(force) {
    syncUser();
    if (!force && cfg.loaded) return Promise.resolve(isConfigured());
    if (!force && initInFlight) return initInFlight;
    if (!Api.signedIn()) return Promise.resolve(isConfigured());
    var p = Api.get('/DisplayPreferences/admitone', { query: { client: 'admitone' }, noRedirect: true })
      .then(function (rec) {
        initInFlight = null;
        cfg.loaded = true;
        cfg.userId = (Api.state && Api.state.userId) || cfg.userId;
        var prefs = (rec && rec.CustomPrefs) || {};
        cfg.apiKey = (typeof prefs.seerrKey === 'string') ? trimStr(prefs.seerrKey) : '';
        cfg.url = (typeof prefs.seerrUrl === 'string') ? trimStr(prefs.seerrUrl).replace(/\/+$/, '') : '';
        cfg.radarrKey = (typeof prefs.radarrKey === 'string') ? trimStr(prefs.radarrKey) : '';
        if (prefs.showExplore !== undefined && prefs.showExplore !== null) {
          cfg.showExplore = (String(prefs.showExplore).toLowerCase() !== 'false');
        } else {
          cfg.showExplore = true;
        }
        saveLocal();
        return isConfigured();
      }, function () {
        initInFlight = null;
        cfg.loaded = true;
        return isConfigured();
      });
    initInFlight = p;
    return p;
  }

  function jsonXhr(url, base, method, apiKey, body, label, parseMsg, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = opts.timeout || TIMEOUT;
      if (opts.withCredentials) xhr.withCredentials = true;
      if (apiKey) xhr.setRequestHeader('X-Api-Key', apiKey);
      xhr.setRequestHeader('Accept', 'application/json');
      var payload = null;
      if (body !== undefined) {
        xhr.setRequestHeader('Content-Type', 'application/json');
        payload = JSON.stringify(body);
      }
      xhr.onload = function () {
        var s = xhr.status;
        if (s >= 200 && s < 300) {
          if (!xhr.responseText) { resolve(null); return; }
          try { resolve(JSON.parse(xhr.responseText)); }
          catch (e) { reject({ kind: 'data', status: s, message: 'Unexpected ' + label + ' response.' }); }
        } else {
          var msg = label + ' error (' + s + ')';
          if (parseMsg) {
            try {
              var j = JSON.parse(xhr.responseText);
              if (j && (j.message || j.error)) msg = j.message || j.error;
            } catch (e2) { /* keep default */ }
          }
          reject({ kind: 'http', status: s, message: msg });
        }
      };
      xhr.onerror = function () { reject({ kind: 'network', status: 0, message: "Can't reach " + label + ' at ' + base }); };
      xhr.ontimeout = function () { reject({ kind: 'timeout', status: 0, message: label + ' took too long to answer.' }); };
      xhr.send(payload);
    });
  }

  function withCb(promise, cb) {
    if (typeof cb === 'function') {
      promise.then(
        function (res) { cb(null, res); },
        function (err) { cb(err); }
      );
    }
    return promise;
  }

  function updateDisplayPreferences(mutate) {
    var path = '/DisplayPreferences/admitone';
    return Api.get(path, { query: { client: 'admitone' }, noRedirect: true })
      .catch(function (err) {
        if (err && err.status === 404) return null;
        throw err;
      })
      .then(function (record) {
        if (!record || typeof record !== 'object') {
          record = { Id: 'admitone', Client: 'admitone', SortBy: 'SortName', SortOrder: 'Ascending' };
        }
        if (!record.Id) record.Id = 'admitone';
        if (!record.Client) record.Client = 'admitone';
        if (!record.SortBy) record.SortBy = 'SortName';
        if (!record.SortOrder) record.SortOrder = 'Ascending';
        if (!record.CustomPrefs || typeof record.CustomPrefs !== 'object') record.CustomPrefs = {};
        mutate(record.CustomPrefs);
        return Api.post(path, { query: { client: 'admitone' }, body: record, noRedirect: true });
      });
  }

  function probe(url, cb) {
    if (typeof url === 'function') { cb = url; url = ''; }
    var target = normalizeUrl(url || deriveUrl());
    var p;
    if (!target) {
      p = Promise.resolve({ ok: false, version: '', url: '' });
    } else {
      p = jsonXhr(target + '/api/v1/status', target, 'GET', '', undefined, 'Seerr', false, { timeout: 5000 })
        .then(function (j) {
          var ok = !!(j && typeof j === 'object' && !Array.isArray(j));
          return { ok: ok, version: (ok && j.version) ? String(j.version) : '', url: target };
        }, function () {
          return { ok: false, version: '', url: target };
        });
    }
    if (typeof cb === 'function') {
      p.then(function (res) { cb(res); });
    }
    return p;
  }

  function testAndSave(url, apiKey, cb) {
    if (typeof apiKey === 'function') { cb = apiKey; apiKey = url; url = ''; }
    var cleanUrl = normalizeUrl(url || deriveUrl());
    var cleanKey = trimStr(apiKey);
    var p;
    if (!cleanUrl) {
      p = Promise.reject({ kind: 'config', message: 'Enter a valid Seerr / Jellyseerr URL (e.g. http://192.168.0.10:5055).' });
      return withCb(p, cb);
    }
    if (!cleanKey) {
      p = Promise.reject({ kind: 'config', message: 'Enter your Seerr API key.' });
      return withCb(p, cb);
    }
    p = jsonXhr(cleanUrl + '/api/v1/discover/movies?page=1', cleanUrl, 'GET', cleanKey, undefined, 'Seerr', true)
      .then(function (res) {
        if (!res || typeof res !== 'object' || Array.isArray(res)) {
          return Promise.reject({ kind: 'data', message: 'Unexpected response from ' + cleanUrl + ' — check the URL.' });
        }
        var defUrl = defaultDerivedUrl();
        var custom = (cleanUrl && cleanUrl !== defUrl) ? cleanUrl : '';
        var saveP = Api.signedIn() ? updateDisplayPreferences(function (prefs) {
          if (custom) prefs.seerrUrl = custom;
          else delete prefs.seerrUrl;
          prefs.seerrKey = cleanKey;
        }) : Promise.resolve();
        return saveP.then(function () {
          cfg.apiKey = cleanKey;
          cfg.url = custom;
          cfg.loaded = true;
          cfg.userId = (Api.state && Api.state.userId) || cfg.userId;
          radarrCache = null;
          saveLocal();
          return { ok: true };
        }, function () {
          return Promise.reject({ kind: 'jellyfin', message: "Connected to Seerr, but couldn't save settings to Jellyfin." });
        });
      }, function (err) {
        if (err && (err.status === 401 || err.status === 403)) {
          return Promise.reject({ kind: 'auth', status: err.status, message: 'Invalid Seerr API key (check Seerr → Settings → General → API Key).' });
        }
        if (err && err.status === 404) {
          return Promise.reject({ kind: 'http', status: 404, message: 'Seerr API not found at ' + cleanUrl + ' — check the URL.' });
        }
        return Promise.reject(err && err.message ? err : { kind: 'network', message: "Can't reach Seerr at " + cleanUrl });
      });
    return withCb(p, cb);
  }

  function signInWithJellyfin(url, password, cb) {
    if (typeof password === 'function') { cb = password; password = url; url = ''; }
    var cleanUrl = normalizeUrl(url || deriveUrl());
    var user = (Api.userName ? Api.userName() : (Api.state && Api.state.userName)) || '';
    var pw = password !== undefined && password !== null ? String(password) : '';
    var p;
    if (!cleanUrl) {
      p = Promise.reject({ kind: 'config', message: 'Enter a valid Seerr / Jellyseerr URL first.' });
      return withCb(p, cb);
    }
    if (!user) {
      p = Promise.reject({ kind: 'auth', message: 'Sign in to Jellyfin first.' });
      return withCb(p, cb);
    }
    if (!pw) {
      p = Promise.reject({ kind: 'config', message: 'Enter your Jellyfin password to sign in to Seerr.' });
      return withCb(p, cb);
    }
    var srv = activeServer();
    var m = String(srv || '').match(/^(https?):\/\/([^\/:?#]+)(?::(\d+))?(\/[^?#]*)?/i);
    var host = m ? m[2] : srv;
    var scheme = m ? m[1].toLowerCase() : 'http';
    var port = (m && m[3]) ? parseInt(m[3], 10) : (scheme === 'https' ? 443 : 80);
    var authBody = {
      username: user,
      password: pw,
      hostname: host,
      port: port,
      useSsl: scheme === 'https'
    };
    if (m && m[4] && m[4] !== '/') authBody.urlBase = m[4].replace(/\/+$/, '');

    function postJellyfinAuth(body) {
      return jsonXhr(cleanUrl + '/api/v1/auth/jellyfin', cleanUrl, 'POST', '', body, 'Seerr', true, { withCredentials: true });
    }

    p = postJellyfinAuth(authBody)
      .catch(function (err) {
        // Seerr / Jellyseerr rejects `hostname` with 500 once Jellyfin is already configured on the server;
        // retry with username + password only in that case.
        if (err && err.status === 500 && /already configured|hostname/i.test(err.message || '')) {
          return postJellyfinAuth({ username: user, password: pw });
        }
        return Promise.reject(err);
      })
      .then(function () {
        return jsonXhr(cleanUrl + '/api/v1/settings/main', cleanUrl, 'GET', '', undefined, 'Seerr', true, { withCredentials: true })
          .then(function (settings) {
            var key = settings && typeof settings.apiKey === 'string' ? trimStr(settings.apiKey) : '';
            if (!key) {
              return Promise.reject({
                kind: 'auth',
                message: 'Signed in, but your Seerr API key could not be retrieved automatically. Please enter your Seerr API key instead.'
              });
            }
            return testAndSave(cleanUrl, key);
          }, function (err) {
            if (err && (err.status === 401 || err.status === 403)) {
              return Promise.reject({
                kind: 'auth',
                status: err.status,
                message: 'Your Jellyfin account cannot read Seerr settings (non-admin or session cookie blocked). Enter your Seerr API key instead.'
              });
            }
            return Promise.reject({
              kind: 'network',
              message: 'Could not retrieve Seerr API key automatically (CORS or cookie blocked). Enter your Seerr API key instead.'
            });
          });
      }, function (err) {
        if (err && (err.status === 401 || err.status === 403)) {
          return Promise.reject({ kind: 'auth', status: err.status, message: 'Jellyfin username or password was not accepted by Seerr.' });
        }
        if (err && err.status === 404) {
          return Promise.reject({ kind: 'http', status: 404, message: 'Seerr Jellyfin sign-in endpoint not found at ' + cleanUrl + ' — enter your API key instead.' });
        }
        if (err && err.kind === 'network') {
          return Promise.reject({ kind: 'network', message: 'Browser sign-in was blocked or Seerr is unreachable at ' + cleanUrl + '. Enter your Seerr API key instead.' });
        }
        return Promise.reject(err && err.message ? err : { kind: 'auth', message: 'Sign-in failed — enter your Seerr API key instead.' });
      });
    return withCb(p, cb);
  }

  function disconnect(cb) {
    var saveP = Api.signedIn() ? updateDisplayPreferences(function (prefs) {
      delete prefs.seerrKey;
      delete prefs.seerrUrl;
    }) : Promise.resolve();
    var p = saveP.then(function () {
      cfg.apiKey = '';
      cfg.url = '';
      cfg.loaded = true;
      radarrCache = null;
      saveLocal();
      return { ok: true };
    });
    return withCb(p, cb);
  }

  function showExplore() {
    syncUser();
    return cfg.showExplore !== false;
  }

  function setShowExplore(val, cb) {
    syncUser();
    var show = val !== false && val !== 'false';
    cfg.showExplore = show;
    saveLocal();
    var saveP = Api.signedIn() ? updateDisplayPreferences(function (prefs) {
      prefs.showExplore = show ? 'true' : 'false';
    }) : Promise.resolve();
    var p = saveP.then(function () { return { showExplore: show }; });
    return withCb(p, cb);
  }

  function req(method, path, body) {
    return init().then(function () {
      var base = deriveUrl();
      if (!base) return Promise.reject({ kind: 'config', message: 'No server configured.' });
      if (!cfg.apiKey) return Promise.reject({ kind: 'config', message: 'Seerr key not configured.' });
      return jsonXhr(base + '/api/v1' + path, base, method, cfg.apiKey, body, 'Seerr', true);
    });
  }

  function posterUrl(path) { return path ? 'https://image.tmdb.org/t/p/w342' + path : ''; }
  function backdropUrl(path) { return path ? 'https://image.tmdb.org/t/p/w1280' + path : ''; }

  function normItem(x, fallbackType) {
    if (!x) return null;
    var type = x.mediaType || fallbackType || (x.title ? 'movie' : 'tv');
    if (type !== 'movie' && type !== 'tv') return null;
    var date = x.releaseDate || x.firstAirDate || '';
    var year = date ? date.slice(0, 4) : '';
    var mi = x.mediaInfo || null;
    return {
      tmdbId: x.id,
      mediaType: type,
      title: x.title || x.name || x.originalTitle || x.originalName || 'Untitled',
      year: year,
      overview: x.overview || '',
      rating: x.voteAverage ? Math.round(x.voteAverage * 10) / 10 : 0,
      poster: posterUrl(x.posterPath),
      backdrop: backdropUrl(x.backdropPath),
      mediaInfo: mi,
      status: mi ? (mi.status || 0) : 0,
      jellyfinId: mi ? (mi.jellyfinMediaId || '') : ''
    };
  }

  function statusMeta(status) {
    // Seerr MediaStatus: 1=UNKNOWN, 2=PENDING, 3=PROCESSING (requested/in Radarr/Sonarr), 4=PARTIALLY_AVAILABLE, 5=AVAILABLE
    if (status === 5) return { text: 'In Library', cls: 'st-avail' };
    if (status === 4) return { text: 'Partial', cls: 'st-part' };
    if (status === 3) return { text: 'Requested', cls: 'st-proc' };
    if (status === 2) return { text: 'Pending', cls: 'st-pend' };
    return null;
  }

  function formatBytes(b) {
    if (!b || b < 0) return '0 GB';
    var tb = b / 1099511627776;
    if (tb >= 1) return tb.toFixed(2) + ' TB';
    return Math.round(b / 1073741824) + ' GB';
  }

  function storage(force) {
    var now = Date.now();
    if (!force && storageCache.data && (now - storageCache.at) < 30000) {
      return Promise.resolve(storageCache.data);
    }
    return Api.get('/System/Info/Storage', { noUser: true, noRedirect: true }).then(function (d) {
      if (!d) return null;
      var folder = null;
      var libs = d.Libraries || [];
      for (var i = 0; i < libs.length; i++) {
        var fs = libs[i].Folders || [];
        for (var j = 0; j < fs.length; j++) {
          if (fs[j].FreeSpace !== undefined && fs[j].UsedSpace !== undefined) {
            folder = fs[j];
            break;
          }
        }
        if (folder) break;
      }
      if (!folder && d.TranscodingTempFolder && d.TranscodingTempFolder.UsedSpace !== undefined) {
        folder = d.TranscodingTempFolder;
      }
      if (!folder) return null;
      var used = folder.UsedSpace || 0;
      var free = folder.FreeSpace || 0;
      var total = used + free;
      var pct = total > 0 ? Math.round((used / total) * 1000) / 10 : 0;
      var res = {
        used: used, free: free, total: total, pct: pct,
        usedText: formatBytes(used), freeText: formatBytes(free), totalText: formatBytes(total),
        level: pct >= 92 ? 'crit' : (pct >= 82 ? 'warn' : 'ok')
      };
      storageCache = { data: res, at: now };
      return res;
    }, function () { return null; });
  }

  function buildStorageBar() {
    var wrap = el('div', 'drive-gauge');
    var top = el('div', 'dg-top');
    var lbl = el('span', 'dg-lbl', 'MEDIA DRIVE');
    var stats = el('span', 'dg-stats', 'Checking storage…');
    top.appendChild(lbl);
    top.appendChild(stats);
    var track = el('div', 'dg-track');
    var fill = el('div', 'dg-fill');
    track.appendChild(fill);
    wrap.appendChild(top);
    wrap.appendChild(track);
    wrap.refresh = function (force) {
      return storage(force).then(function (s) {
        if (!s) { wrap.style.display = 'none'; return; }
        wrap.style.display = '';
        wrap.classList.remove('ok', 'warn', 'crit');
        wrap.classList.add(s.level);
        stats.textContent = s.freeText + ' free  ·  ' + s.usedText + ' / ' + s.totalText + ' (' + Math.round(s.pct) + '%)';
        fill.style.width = Math.min(100, Math.max(2, s.pct)) + '%';
      });
    };
    return wrap;
  }

  function listNorm(path, fallbackType) {
    return req('GET', path).then(function (d) {
      var arr = (d && d.results) || [];
      return arr.map(function (x) { return normItem(x, fallbackType); }).filter(Boolean);
    });
  }

  function requests() {
    return req('GET', '/request?take=20&skip=0&sort=added').then(function (d) {
      var arr = (d && d.results) || [];
      var seen = {};
      var jobs = arr.filter(function (r) {
        var m = r.media;
        if (!m || !m.tmdbId) return false;
        var k = m.mediaType + ':' + m.tmdbId;
        if (seen[k]) return false;
        seen[k] = true;
        return true;
      }).slice(0, 12).map(function (r) {
        var m = r.media;
        return req('GET', '/' + m.mediaType + '/' + m.tmdbId).then(function (det) {
          return normItem(det, m.mediaType);
        }, function () { return null; });
      });
      return Promise.all(jobs).then(function (items) { return items.filter(Boolean); });
    });
  }

  function search(query) {
    var q = encodeURIComponent(String(query || '').trim());
    if (!q) return Promise.resolve([]);
    return listNorm('/search?query=' + q + '&page=1');
  }

  function details(mediaType, tmdbId) {
    return req('GET', '/' + mediaType + '/' + tmdbId);
  }

  function recommendations(mediaType, tmdbId) {
    return listNorm('/' + mediaType + '/' + tmdbId + '/recommendations?page=1', mediaType);
  }

  function radarrInfo() {
    if (radarrCache) return Promise.resolve(radarrCache);
    return req('GET', '/service/radarr').then(function (list) {
      var srv = (Array.isArray(list) && list.length) ? (list.filter(function (s) { return s.isDefault; })[0] || list[0]) : null;
      if (!srv) return null;
      return req('GET', '/service/radarr/' + srv.id).then(function (det) {
        var profs = (det && det.profiles) || [];
        var p4k = null;
        for (var i = 0; i < profs.length; i++) {
          if (/4k|2160/i.test(profs[i].name || '')) { p4k = profs[i]; break; }
        }
        radarrCache = {
          serverId: srv.id,
          rootFolder: (det && det.server && det.server.activeDirectory) || '/data/media/movies',
          defaultProfileId: (det && det.server && det.server.activeProfileId) || 4,
          profile4kId: p4k ? p4k.id : null,
          profile4kName: p4k ? p4k.name : ''
        };
        return radarrCache;
      });
    }, function () { return null; });
  }

  function requestMovie(tmdbId, profileId, serverId, rootFolder) {
    var body = { mediaType: 'movie', mediaId: Number(tmdbId) };
    if (profileId) body.profileId = Number(profileId);
    if (serverId !== undefined && serverId !== null) body.serverId = Number(serverId);
    if (rootFolder) body.rootFolder = rootFolder;
    return req('POST', '/request', body);
  }

  function radarrReq(method, path, body) {
    return init().then(function () {
      var base = deriveRadarrUrl();
      if (!base) return Promise.reject({ kind: 'config', message: 'Radarr is only reachable on your home network or VPN.' });
      if (!cfg.radarrKey) return Promise.reject({ kind: 'config', message: 'Radarr key not configured.' });
      return jsonXhr(base + '/api/v3' + path, base, method, cfg.radarrKey, body, 'Radarr', false);
    });
  }

  function canUpgrade4k() {
    return !!(cfg.radarrKey && deriveRadarrUrl());
  }

  function upgradeTo4k(tmdbId) {
    return radarrInfo().then(function (ri) {
      var p4k = ri && ri.profile4kId;
      if (!p4k) return Promise.reject({ kind: 'config', message: 'No 4K quality profile found in Radarr.' });
      return radarrReq('GET', '/movie?tmdbId=' + encodeURIComponent(tmdbId)).then(function (list) {
        var m = Array.isArray(list) && list.length ? list[0] : null;
        if (!m || !m.id) return Promise.reject({ kind: 'notfound', message: 'Movie not found in Radarr.' });
        var already = (m.qualityProfileId === p4k);
        var saveP = already ? Promise.resolve(m) : (function () {
          m.qualityProfileId = p4k;
          m.monitored = true;
          return radarrReq('PUT', '/movie/' + m.id, m);
        })();
        return saveP.then(function () {
          return radarrReq('POST', '/command', { name: 'MoviesSearch', movieIds: [m.id] }).then(function () {
            return { title: m.title || '', already4k: already, profileName: ri.profile4kName || '4K' };
          });
        });
      });
    });
  }

  function requestTv(tmdbId, seasons) {
    return req('POST', '/request', { mediaType: 'tv', mediaId: Number(tmdbId), seasons: seasons });
  }

  /* ---- Interactive Request / Preview Modal ----
   * Opens over any screen (Explore, Detail, Post-Watch) using App's scrim/overlay layer so D-pad
   * navigation stays isolated cleanly. */
  function openModal(item, opts) {
    opts = opts || {};
    var overlays = document.getElementById('overlays');
    if (!overlays) return;

    var scrim = el('div', 'scrim seerr-scrim');
    var modal = el('div', 'sm-modal');

    var hero = el('div', 'sm-hero');
    var bdImg = el('img', 'sm-bd');
    bdImg.onload = function () { bdImg.className = 'sm-bd ld'; };
    if (item.backdrop) bdImg.src = item.backdrop;
    hero.appendChild(bdImg);
    hero.appendChild(el('div', 'sm-hero-fade'));

    var body = el('div', 'sm-body');
    var posterBox = el('div', 'sm-poster');
    if (item.poster) {
      var pImg = el('img');
      pImg.onload = function () { pImg.className = 'ld'; };
      pImg.src = item.poster;
      posterBox.appendChild(pImg);
    }
    var info = el('div', 'sm-info');
    var badgeRow = el('div', 'sm-badges');
    var typePill = el('span', 'sm-type', item.mediaType === 'tv' ? 'TV SERIES' : 'MOVIE');
    badgeRow.appendChild(typePill);
    var statusEl = el('span', 'sm-status');
    badgeRow.appendChild(statusEl);
    var titleEl = el('div', 'sm-title', item.title);
    var metaEl = el('div', 'sm-meta');
    var ovEl = el('div', 'sm-ov', item.overview || 'Loading details…');
    var seasonsWrap = el('div', 'sm-seasons');
    var actionsEl = el('div', 'sm-actions');
    var driveNote = el('div', 'sm-drive');

    [badgeRow, titleEl, metaEl, ovEl, seasonsWrap, actionsEl, driveNote].forEach(function (n) { info.appendChild(n); });
    body.appendChild(posterBox);
    body.appendChild(info);
    modal.appendChild(hero);
    modal.appendChild(body);
    scrim.appendChild(modal);
    overlays.appendChild(scrim);

    var dead = false;
    var detailData = null;
    var radarrData = radarrCache;
    var seasonList = [];     // [{ num, name, epCount, selected, existing }]
    var btns = [];           // [{ el, run }]
    var zone = 'actions';    // 'seasons' | 'actions'
    var sIdx = 0, aIdx = 0;
    var requesting = false;

    function paintStatus(st) {
      var sm = statusMeta(st);
      if (sm) {
        statusEl.textContent = sm.text;
        statusEl.className = 'sm-status ' + sm.cls;
        statusEl.style.display = '';
      } else {
        statusEl.style.display = 'none';
      }
    }

    function paintMeta(d) {
      var parts = [];
      if (item.year) parts.push(item.year);
      if (item.rating) parts.push('★ ' + item.rating.toFixed(1));
      if (d && d.runtime) parts.push(d.runtime + ' min');
      if (d && d.numberOfSeasons) parts.push(d.numberOfSeasons + (d.numberOfSeasons === 1 ? ' Season' : ' Seasons'));
      if (d && d.genres && d.genres.length) {
        parts.push(d.genres.slice(0, 3).map(function (g) { return g.name; }).join(', '));
      }
      metaEl.textContent = parts.join('  ·  ');
    }

    function paintFocus() {
      seasonList.forEach(function (s, i) {
        if (s.el) s.el.classList.toggle('f', zone === 'seasons' && i === sIdx);
      });
      btns.forEach(function (b, i) {
        b.el.classList.toggle('f', zone === 'actions' && i === aIdx);
      });
    }

    function close() {
      if (dead) return;
      dead = true;
      document.removeEventListener('keydown', onKey, true);
      if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
      if (opts.onClose) opts.onClose();
    }

    function buildActions() {
      actionsEl.innerHTML = '';
      btns = [];
      var st = (detailData && detailData.mediaInfo && detailData.mediaInfo.status) || item.status || 0;
      var jfId = (detailData && detailData.mediaInfo && detailData.mediaInfo.jellyfinMediaId) || item.jellyfinId || '';
      paintStatus(st);

      if (jfId && (st === 5 || st === 4)) {
        var watchBtn = UI.button({ text: 'Open in Library', icon: 'play' });
        watchBtn.classList.add('primary');
        actionsEl.appendChild(watchBtn);
        btns.push({
          el: watchBtn,
          run: function () {
            close();
            App.push('detail', { id: jfId });
          }
        });
      }

      if (item.mediaType === 'movie' && st === 5 && canUpgrade4k() && radarrData && radarrData.profile4kId) {
        var upBtn = UI.button({ text: 'Upgrade to 4K', icon: 'plus' });
        actionsEl.appendChild(upBtn);
        btns.push({
          el: upBtn,
          run: function () {
            if (requesting) return;
            requesting = true;
            UI.setLabel(upBtn, 'Searching 4K…');
            upgradeTo4k(item.tmdbId).then(function () {
              requesting = false;
              App.toast('Searching Radarr for a 4K copy of "' + item.title + '"!', 3600);
              close();
            }, function (err) {
              requesting = false;
              UI.setLabel(upBtn, 'Upgrade to 4K');
              App.toast((err && err.message) || '4K upgrade failed.', 3600);
            });
          }
        });
      }

      var canRequest = (item.mediaType === 'tv') ? (st !== 5) : (st !== 5 && st !== 3 && st !== 2);
      if (canRequest) {
        if (item.mediaType === 'tv') {
          var reqTvBtn = UI.button({ text: 'Request Selected Seasons', icon: 'plus' });
          if (!btns.length) reqTvBtn.classList.add('primary');
          actionsEl.appendChild(reqTvBtn);
          btns.push({
            el: reqTvBtn,
            run: function () { doRequest(reqTvBtn, null); }
          });
        } else {
          var has4k = !!(radarrData && radarrData.profile4kId);
          var req1080 = UI.button({ text: has4k ? 'Request 1080p' : 'Request Movie', icon: 'plus' });
          if (!btns.length) req1080.classList.add('primary');
          actionsEl.appendChild(req1080);
          btns.push({
            el: req1080,
            run: function () {
              doRequest(req1080, has4k ? { profileId: radarrData.defaultProfileId, serverId: radarrData.serverId, rootFolder: radarrData.rootFolder, label: '1080p' } : null);
            }
          });
          if (has4k) {
            var req4k = UI.button({ text: 'Request 4K', icon: 'plus' });
            actionsEl.appendChild(req4k);
            btns.push({
              el: req4k,
              run: function () {
                doRequest(req4k, { profileId: radarrData.profile4kId, serverId: radarrData.serverId, rootFolder: radarrData.rootFolder, label: '4K' });
              }
            });
          }
        }
      }

      var closeBtn = UI.button({ text: 'Close' });
      actionsEl.appendChild(closeBtn);
      btns.push({ el: closeBtn, run: close });

      aIdx = 0;
      zone = 'actions';
      paintFocus();
    }

    function buildSeasons(d) {
      seasonsWrap.innerHTML = '';
      seasonList = [];
      if (item.mediaType !== 'tv' || !d || !d.seasons) return;
      var existing = {};
      if (d.mediaInfo && d.mediaInfo.seasons) {
        d.mediaInfo.seasons.forEach(function (ms) {
          if (ms.status >= 2) existing[ms.seasonNumber] = ms.status;
        });
      }
      var valid = d.seasons.filter(function (s) { return s.seasonNumber > 0; });
      if (!valid.length) return;
      var lbl = el('div', 'sm-s-lbl', 'SELECT SEASONS TO REQUEST');
      var row = el('div', 'sm-s-row');
      seasonsWrap.appendChild(lbl);
      seasonsWrap.appendChild(row);
      valid.forEach(function (s) {
        var ex = existing[s.seasonNumber] || 0;
        var chip = el('div', 'sm-schip' + (ex ? ' done' : ' sel'));
        chip.textContent = 'S' + s.seasonNumber + (ex === 5 ? ' ✓' : (ex ? ' …' : ''));
        row.appendChild(chip);
        seasonList.push({ num: s.seasonNumber, selected: !ex, existing: !!ex, el: chip });
      });
    }

    function doRequest(btn, qualityOpt) {
      if (requesting) return;
      var origLabel = btn.querySelector('span') ? btn.querySelector('span').textContent : 'Request';
      var p;
      if (item.mediaType === 'tv') {
        var chosen = seasonList.filter(function (s) { return s.selected && !s.existing; }).map(function (s) { return s.num; });
        if (!chosen.length) {
          App.toast('Pick at least one new season first.', 2400);
          return;
        }
        requesting = true;
        UI.setLabel(btn, 'Requesting…');
        p = requestTv(item.tmdbId, chosen);
      } else {
        requesting = true;
        UI.setLabel(btn, 'Requesting…');
        p = qualityOpt
          ? requestMovie(item.tmdbId, qualityOpt.profileId, qualityOpt.serverId, qualityOpt.rootFolder)
          : requestMovie(item.tmdbId);
      }
      p.then(function () {
        requesting = false;
        item.status = 3;
        if (detailData) {
          detailData.mediaInfo = detailData.mediaInfo || {};
          detailData.mediaInfo.status = 3;
        }
        var tag = (qualityOpt && qualityOpt.label) ? (' (' + qualityOpt.label + ')') : '';
        App.toast('Requested "' + item.title + '"' + tag + ' — added to Radarr/Sonarr!', 3400);
        if (opts.onRequested) opts.onRequested(item);
        close();
      }, function (err) {
        requesting = false;
        UI.setLabel(btn, origLabel);
        App.toast((err && err.message) || 'Request failed.', 3600);
      });
    }

    function onKey(e) {
      var code = e.keyCode;
      if (code === Keys.EXIT) { close(); App.exit(); return; }
      code = (typeof App !== 'undefined' && App.normaliseKey) ? App.normaliseKey(code) : (code === 8 || code === 27 || code === 461 ? Keys.BACK : code);
      e.preventDefault();
      e.stopPropagation();
      if (code === Keys.BACK) { close(); return; }
      if (code === Keys.UP && zone === 'actions' && seasonList.length) {
        zone = 'seasons';
        paintFocus();
        return;
      }
      if (code === Keys.DOWN && zone === 'seasons') {
        zone = 'actions';
        paintFocus();
        return;
      }
      if (zone === 'seasons') {
        if (code === Keys.LEFT) sIdx = Math.max(0, sIdx - 1);
        else if (code === Keys.RIGHT) sIdx = Math.min(seasonList.length - 1, sIdx + 1);
        else if (code === Keys.ENTER) {
          var s = seasonList[sIdx];
          if (s && !s.existing) {
            s.selected = !s.selected;
            s.el.classList.toggle('sel', s.selected);
          }
        }
        paintFocus();
      } else {
        if (code === Keys.LEFT) aIdx = Math.max(0, aIdx - 1);
        else if (code === Keys.RIGHT) aIdx = Math.min(btns.length - 1, aIdx + 1);
        else if (code === Keys.ENTER && btns[aIdx]) btns[aIdx].run();
        paintFocus();
      }
    }

    document.addEventListener('keydown', onKey, true);
    paintMeta(null);
    buildActions();

    storage().then(function (s) {
      if (dead || !s) return;
      driveNote.textContent = 'Media drive: ' + s.freeText + ' free (' + Math.round(s.pct) + '% used)';
      driveNote.className = 'sm-drive ' + s.level;
    });

    if (item.mediaType === 'movie' && !radarrData) {
      radarrInfo().then(function (ri) {
        if (dead || !ri) return;
        radarrData = ri;
        buildActions();
      });
    }

    details(item.mediaType, item.tmdbId).then(function (d) {
      if (dead || !d) return;
      detailData = d;
      if (d.overview) ovEl.textContent = d.overview;
      if (d.backdropPath && !item.backdrop) bdImg.src = backdropUrl(d.backdropPath);
      if (d.mediaInfo) {
        item.status = d.mediaInfo.status || item.status;
        item.jellyfinId = d.mediaInfo.jellyfinMediaId || item.jellyfinId;
      }
      paintMeta(d);
      buildSeasons(d);
      buildActions();
    }, function () { /* keep basic item info */ });
  }

  return {
    init: init,
    configured: isConfigured,
    isConfigured: isConfigured,
    customUrl: function () { return cfg.url; },
    deriveUrl: deriveUrl,
    defaultDerivedUrl: defaultDerivedUrl,
    normalizeUrl: normalizeUrl,
    probe: probe,
    testAndSave: testAndSave,
    signInWithJellyfin: signInWithJellyfin,
    disconnect: disconnect,
    showExplore: showExplore,
    setShowExplore: setShowExplore,
    trending: function () { return listNorm('/discover/trending?page=1'); },
    movies: function () { return listNorm('/discover/movies?page=1', 'movie'); },
    tv: function () { return listNorm('/discover/tv?page=1', 'tv'); },
    movieGenre: function (id) { return listNorm('/discover/movies/genre/' + id + '?page=1', 'movie'); },
    tvGenre: function (id) { return listNorm('/discover/tv/genre/' + id + '?page=1', 'tv'); },
    upcoming: function () { return listNorm('/discover/movies/upcoming?page=1', 'movie'); },
    requests: requests,
    search: search,
    details: details,
    recommendations: recommendations,
    requestMovie: requestMovie,
    requestTv: requestTv,
    canUpgrade4k: canUpgrade4k,
    upgradeTo4k: upgradeTo4k,
    storage: storage,
    statusMeta: statusMeta,
    buildStorageBar: buildStorageBar,
    openModal: openModal
  };
})();
