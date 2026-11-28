# Rules for agents building Admit One for Samsung (Tizen)

- Work ONLY in ~/projects/admit-one/admit-one-samsung (git repo, branch main unless told).
  Never contact the TV, the Pi, the Roku or any server; never run `tizen install`/`sdb`. The lead tests on the TV.
- Target: Samsung UN55NU7100, Tizen 4.0, web engine ~Chromium 56, armv7, 1920x1080 app canvas.
  Allowed: ES2015 + async/await, fetch, Promise, flexbox, CSS transforms/transitions, requestAnimationFrame.
  NOT available: ES modules (`import`), optional chaining `?.`, `??`, object spread `{...x}`, CSS Grid,
  `gap` on flexbox, CSS custom properties are OK (Chrome 49+), `position: sticky` OK.
  No build step and no npm dependencies: plain .js files loaded by <script> tags in index.html, in order.
- Smoothness rules (measured 60 fps on transforms, the CPU is weak):
  - move rows and grids with `transform: translate3d(...)` and CSS transitions; never animate left/top/width.
  - keep the DOM small: rows render only the cards near the viewport (recycle), images requested at the
    displayed size via Jellyfin `maxWidth`/`maxHeight`/`quality=85`.
  - no layout reads (offsetWidth, getBoundingClientRect) in key handlers or loops; card sizes are constants.
  - one keydown listener in app.js routes keys to the current screen; screens never add global listeners.
- Remote keys (Tizen keyCodes): Left 37, Up 38, Right 39, Down 40, Enter 13, Back 10009, Play 415,
  Pause 19, PlayPause 10252, Stop 413, FastForward 417, Rewind 412, Exit 10182. Media keys must be
  registered with `tizen.tvinputdevice.registerKey(name)` (guard with `typeof tizen !== 'undefined'`
  so the app also runs in a desktop browser for development; map Backspace/Escape to Back there).
- Video: Samsung's AVPlay API (`webapis.avplay`, loaded by `<script src="$WEBAPIS/webapis/webapis.js">`)
  plays MKV/HEVC/AC3 natively; use it on the TV, with an HTML5 <video> fallback when `webapis` is absent.
- Desktop browser tests: ALWAYS start Chromium with --mute-audio, and make test videos silent (ffmpeg anullsrc or -an). A tone-bearing test video once played through the owner's laptop speakers. Close the browser when done.
- Never log tokens or URLs that contain them. The token lives in localStorage only.
- User-facing text: plain English, sentence case.
- Commit per feature: `git -c user.name=SpaceLemonade -c user.email=242429668+SpaceLemonade@users.noreply.github.com commit -m "<what the person sees>" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`
- Behaviour reference: ~/projects/admit-one/admit-one-roku/docs/admit-one-rules.md (the owner's
  rules for home rows, Roulette, Double feature, Channels) and the Roku channel's components/admitone/*
  (look, geometry, wording). The Roku channel is the closest model: same 1080p TV canvas, same remote.
