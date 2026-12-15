# Admit One TV

A theatre-inspired Jellyfin client built with zero dependencies for a 1920×1080 TV canvas — running natively on **Samsung Tizen**, **LG webOS**, and **modern browsers**.

No build step, no bundler, strict ES5 JavaScript (`var` / `function`) for maximum compatibility down to Samsung Tizen 4.0 (Chromium 56).

---

## Supported Platforms

Admit One detects the host environment automatically via [`js/platform.js`](js/platform.js) (`App.platform`):

| Platform | Detection | Video Playback | Remote & Exit |
| --- | --- | --- | --- |
| **Samsung Smart TV (Tizen 4.0+)** | `window.tizen` / Tizen UA | Native `webapis.avplay` (MKV, HEVC, AC3 direct play + HLS fallback) | `tizen.tvinputdevice.registerKeyBatch`, native `Back` (`10009`), Tizen app exit |
| **LG Smart TV (webOS)** | `window.webOS` / `PalmSystem` / `Web0S` UA | HTML5 `<video>` with Jellyfin HLS transcoding fallback | webOS `Back` (`461`) & media keys, `window.close()` exit |
| **Desktop & TV Browsers** | Fallback (`browser`) | HTML5 `<video>` with Jellyfin HLS transcoding fallback | Arrow keys, `Enter`, `Space` (play/pause), `Esc`/`Backspace` (back), auto-scaled 1080p canvas |

---

## Features

- **Home Spotlight & Cinema Hub**: Random library hero carousel with ClearLogos and cross-fading backdrops, Continue Watching, Next Up, My List, genre shelves, and remaining-time badges.
- **Spin Roulette**: Interactive poster reel with Mood Presets (*Quick watch*, *Unwatched*, *80s*, *90s*, *Top rated*, *Date night*, *Late-night*), Genre, and Length filters.
- **Double Feature**: Pairs two complementary films with an optional theatre bumper, lobby clip intermission, and carry-on resume support.
- **24/7 Genre Channels**: Deterministic wall-clock simulated broadcast guide per genre with live elapsed progress, *Up Next* preview, and channel queue controls (`Previous` / `Skip`).
- **Ticket Stubs**: Collector-style ticket stubs for watched films, plus quick account switching (*Change user*, *Change server*, *Sign out*).
- **Explore (Seerr / Jellyseerr)**: Browse trending, upcoming, and genre shelves; search TMDB; view a live media drive storage gauge; submit 1-click 1080p or 4K requests; and browse post-watch recommendations.
- **Library & Search**: Movies, Shows, Collections, and unified Search across films, episodes, series, and cast/crew.
- **TV Player**: Hardware-accelerated transforms, WebVTT/SRT subtitle rendering with size and background-box settings, multi-audio track switching, Intro/Credits skip pills, Next Episode countdown card, Chapters & Episodes strips, on-screen transport bar, and optional theatre bumpers from your Jellyfin `Intros` library.
- **Remote Control ("Play on...")**: Persistent Jellyfin WebSocket listener so other Jellyfin clients can cast titles and playback controls directly to the TV.
- **14 Theatre Themes & Backgrounds**: Synced across devices via Jellyfin `DisplayPreferences` (*Ember*, *Velvet*, *Drive-In*, *Matinee*, *Noir*, *Arcade*, *Forest*, *Rental Night*, *Cyberpunk*, *Midnight Gold*, *VHS Sunset*, *Sci-Fi Ice*, *Crimson Cinema*, *Emerald Lounge*).

---

## Quick Start

### Browser Preview

Serve the repository over any static HTTP server and open it in a browser:

```bash
git clone https://github.com/SpaceLemonade/admit-one-samsung.git
cd admit-one-samsung
python3 -m http.server 8080
```

Or with Docker:

```bash
docker run --rm -p 8080:80 -v "$PWD":/usr/share/nginx/html:ro nginx:alpine
```

Open `http://localhost:8080`, enter your Jellyfin server URL (for example `http://jellyfin.local:8096`), and sign in with Quick Connect or your Jellyfin username and password.

---

### Installing on Samsung Smart TV

#### Option A: TizenBrew (Frictionless — No Samsung Certificates Required)

[TizenBrew](https://github.com/reisxd/TizenBrew) lets you run Admit One on Samsung Tizen TVs without creating Tizen Studio certificates or re-signing `.wgt` packages:

1. Install **TizenBrew** on your Samsung TV following the TizenBrew setup guide.
2. Serve Admit One on your LAN or NAS using the Docker one-liner:
   ```bash
   docker run -d --name admit-one-tv --restart unless-stopped -p 8080:80 -v "$PWD":/usr/share/nginx/html:ro nginx:alpine
   ```
   *(You can also unpack `admit-one-tv-web.zip` from the [Releases](../../releases) page into the mounted folder.)*
3. Point TizenBrew at `http://<HOST_IP>:8080` and launch **Admit One**.

#### Option B: Tizen Studio / CLI Package (`.wgt`)

1. On your Samsung TV, open **Apps**, enter `12345` on the remote, enable **Developer Mode**, enter your computer's `<HOST_IP>`, and reboot the TV.
2. Download `admit-one-tv-tizen.zip` from [Releases](../../releases) (or clone this repo), then package, sign with your Tizen certificate profile, and install to `<TV_IP>`:
   ```bash
   tizen package -t wgt -s <YOUR_CERT_PROFILE> -- .
   sdb connect <TV_IP>:26101
   tizen install -n "Admit One.wgt" -t <TV_DEVICE_ID>
   ```

---

### Installing on LG webOS

Download `admit-one-tv-web.zip` from [Releases](../../releases), add a standard webOS `appinfo.json` manifest (with `id`, `version`, `type: "web"`, `main: "index.html"`, `resolution: "1920x1080"`), and package/install with the LG webOS CLI (`ares-package` / `ares-install`).

---

## Seerr / Jellyseerr Integration

Admit One integrates with **Seerr / Jellyseerr** (and optionally **Radarr**) without storing any API keys in source code:

1. **Automatic URL Discovery**: `js/seerr.js` derives the Seerr URL from your signed-in Jellyfin server address:
   - Explicit port `:8096` (LAN / VPN) → swaps to `:5055` (e.g., `http://jellyfin.local:8096` → `http://jellyfin.local:5055`)
   - HTTPS host without an explicit port → appends `:8443`
   - Or uses an explicit `seerrUrl` preference if provided.
2. **Configuration via Jellyfin `DisplayPreferences`**:
   On sign-in, Admit One reads the signed-in user's Jellyfin `DisplayPreferences` record (`id: "admitone"`, `client: "admitone"`) `CustomPrefs` for:
   - `seerrKey`: Your Seerr / Jellyseerr API key
   - `seerrUrl` *(optional)*: Custom Seerr base URL override
   - `radarrKey` *(optional)*: Radarr API key for 1-click *Upgrade to 4K* on LAN (`:7878`)
3. **Media Drive Gauge**: Queries Jellyfin's `/System/Info/Storage` endpoint to display live used/free library disk capacity right inside the **Explore** and **Post-Watch** views.

---

## Architecture

Plain `<script>` tags loaded in order by [`index.html`](index.html) — zero build tools, zero npm runtime dependencies:

- `js/api.js` — Jellyfin `XMLHttpRequest` client, auth headers, image/stream URL helpers, `localStorage` session
- `js/theme.js` — Palette generator (`CSS` custom properties) & Jellyfin `DisplayPreferences` theme sync
- `js/ui.js` — Key codes, formatters, buttons/inputs, and recycled horizontal `Row` cards
- `js/platform.js` — `App.platform` abstraction (`tizen` / `webos` / `browser`)
- `js/app.js` — Screen stack, single global `keydown` router, overlays, spinner, toasts
- `js/player.js` / `js/player-extras.js` — AVPlay + HTML5 `<video>` engines, WebVTT/SRT subtitles, chapters, episodes, skip segments
- `js/seerr.js` / `js/explore.js` — Seerr discovery, search, storage gauge, request modal, post-watch recommendations
- `js/roulette.js` / `js/channels.js` / `js/evening.js` — Spin Roulette, 24/7 live channels, Double Feature queue
- `js/remote.js` — Jellyfin WebSocket remote-control receiver

---

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
