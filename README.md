# 🎟️ Admit One TV

**Your living room's private movie theater — built for your Jellyfin library.**

**Admit One TV** turns your big screen into a sleek, remote-first cinema: spin **Roulette** by mood when you can't pick a movie, channel-surf simulated **24/7 Live Genre Channels** mid-broadcast, kick off a **Double Feature** with an optional lobby intermission, browse & **1-click request 1080p or 4K titles** via Seerr/Jellyseerr with a live media drive gauge, and collect vintage **Ticket Stubs** for every film you watch.

Zero build step, zero frameworks, pure ultra-snappy ES5 JavaScript running natively on **Samsung Tizen TVs**, **LG webOS TVs**, and **modern browsers** — paired seamlessly with [**Admit One Desktop**](https://github.com/SpaceLemonade/admit-one-desktop).

> **100% free & open source (GPL-3.0).** Connects directly to your own [Jellyfin](https://jellyfin.org) server — no cloud accounts, no tracking, no subscriptions.

---

## Supported Platforms

Admit One detects your TV or browser automatically via [`js/platform.js`](js/platform.js) (`App.platform`):

| Platform | Detection | Video Playback | Remote & Exit |
| --- | --- | --- | --- |
| **Samsung Smart TV (Tizen 4.0+)** | `window.tizen` / Tizen UA | Native `webapis.avplay` (MKV, HEVC, 4K HDR, AC3 direct play + HLS fallback) | `tizen.tvinputdevice.registerKeyBatch`, native `Back` (`10009`), Tizen app exit |
| **LG Smart TV (webOS)** | `window.webOS` / `PalmSystem` / `Web0S` UA | HTML5 `<video>` with Jellyfin HLS transcoding fallback | webOS `Back` (`461`) & media keys, `window.close()` exit |
| **Desktop & TV Browsers** | Fallback (`browser`) | HTML5 `<video>` with Jellyfin HLS transcoding fallback | Arrow keys, `Enter`, `Space` (play/pause), `Esc`/`Backspace` (back), auto-scaled 1080p canvas |

---

## ✨ Features

- **🎬 Cinema Home & Spotlight Carousel**: rotating ClearLogo hero banner, flat dark-glass **Cinema Hub Tiles**, Continue Watching, Next Up, My List, and smooth genre shelves.
- **🟢 Live Stream Quality Badge**: frosted-glass quality chips on detail pages (`4K HDR10 · HEVC`) and the player OSD (`4K HDR10 · HEVC · Direct Play` with a green dot, or amber for `Transcode`).
- **🎰 Spin Roulette & Mood Presets**: filter by Genre, Length, or one-click Moods (*Quick watch*, *Unwatched*, *80s*, *90s*, *Top rated*, *Date night*, *Late-night*) and spin the poster reel.
- **🍿 Double Feature**: pairs two complementary films with optional theater bumpers from your `Intros` library, a classic lobby intermission, and carry-on resume.
- **📺 24/7 Live Genre Channels**: deterministic wall-clock broadcast guide per genre with live elapsed progress, *Up Next* preview, and instant mid-movie tune-in — zero Pi/server CPU overhead.
- **🔍 Explore (Seerr / Jellyseerr) & Drive Gauge**: browse 11 curated shelves, search TMDB, watch your live media drive free space, submit 1-click **1080p** or **4K** requests (or upgrade existing movies to 4K), and discover post-watch recommendations.
- **🎫 Collector's Ticket Stubs**: vintage ticket stubs for every watched movie, plus quick user/server switching.
- **🎨 14 Cinema Themes**: *Ember*, *Velvet*, *Drive-In*, *Matinee*, *Noir*, *Arcade*, *Forest*, *Rental Night*, *Cyberpunk*, *Midnight Gold*, *VHS Sunset*, *Sci-Fi Ice*, *Crimson Cinema*, and *Emerald Lounge* — synced with your Jellyfin account.
- **📡 Remote Control ("Play on...")**: persistent Jellyfin WebSocket listener so you can cast straight from your phone or laptop.

---

## Quick Start

### Browser Preview

Serve the repository over any static HTTP server and open it in a browser:

```bash
git clone https://github.com/SpaceLemonade/admit-one-tv.git
cd admit-one-tv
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
