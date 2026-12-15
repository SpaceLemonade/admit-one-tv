/* Platform abstraction for Samsung Tizen, LG webOS, and desktop/TV browsers (strict ES5).
 * Loaded right before js/app.js in index.html and exposed as App.platform. */
var Platform = (function () {
  var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  var hasTizen = typeof tizen !== 'undefined';
  var hasWebOS = typeof window !== 'undefined' && (typeof window.webOS !== 'undefined' || typeof window.PalmSystem !== 'undefined');
  var isTizen = hasTizen || /tizen/i.test(ua);
  var isWebOS = !isTizen && (hasWebOS || /web0s|webos/i.test(ua));
  var isBrowser = !isTizen && !isWebOS;
  var name = isTizen ? 'tizen' : (isWebOS ? 'webos' : 'browser');

  var MEDIA_KEYS = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind'];

  function registerKeysIndividually(dev) {
    if (!dev || typeof dev.registerKey !== 'function') return;
    MEDIA_KEYS.forEach(function (k) {
      try { dev.registerKey(k); } catch (e) { /* key is not on this remote */ }
    });
  }

  function registerKeys() {
    if (typeof tizen === 'undefined' || !tizen.tvinputdevice) return;
    var dev = tizen.tvinputdevice;
    if (typeof dev.registerKeyBatch === 'function') {
      try {
        dev.registerKeyBatch(MEDIA_KEYS, function () {}, function () {
          registerKeysIndividually(dev);
        });
        return;
      } catch (e) { /* fall back to individual registration */ }
    }
    registerKeysIndividually(dev);
  }

  function exit() {
    if (typeof tizen !== 'undefined' && tizen.application) {
      try {
        tizen.application.getCurrentApplication().exit();
        return;
      } catch (e) { /* fall through */ }
    }
    if (isWebOS) {
      try {
        if (typeof window !== 'undefined' && typeof window.close === 'function') window.close();
        return;
      } catch (e) { /* fall through */ }
    }
    try {
      if (typeof window !== 'undefined' && window.history && typeof window.history.back === 'function') {
        window.history.back();
      }
    } catch (e) { /* ignore */ }
  }

  function supportsAVPlay() {
    return !!(typeof window !== 'undefined' && window.webapis && window.webapis.avplay);
  }

  return {
    name: name,
    isTizen: isTizen,
    isWebOS: isWebOS,
    isBrowser: isBrowser,
    registerKeys: registerKeys,
    exit: exit,
    supportsAVPlay: supportsAVPlay
  };
})();
