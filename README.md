# 🎟️ Admit One TV

**Your living room's private movie theater — built for your Jellyfin library.**

![Admit One TV — Cinema Home in Emerald Lounge](docs/screenshots/emerald-home.jpg)

**Admit One TV** turns your big screen into a sleek, remote-first cinema: spin **Roulette** by mood when you can't pick a movie, channel-surf simulated **24/7 Live Genre Channels** mid-broadcast, kick off a **Double Feature** with an optional lobby intermission, browse & **1-click request 1080p or 4K titles** via Seerr/Jellyseerr with a live media drive gauge, and collect vintage **Ticket Stubs** for every film you watch.

Zero build step, zero frameworks, pure ultra-snappy ES5 JavaScript running natively on **Samsung Tizen TVs**, **LG webOS TVs**, and **modern browsers** — paired seamlessly with [**Admit One Desktop**](https://github.com/SpaceLemonade/admit-one-desktop).

> **100% free & open source (GPL-3.0).** Connects directly to your own [Jellyfin](https://jellyfin.org) server — no cloud accounts, no tracking, no subscriptions.

---

## 📸 Screenshots *(Emerald Lounge)*

| **Explore & Media Drive Gauge** | **Spin Roulette & Mood Presets** |
| :---: | :---: |
| ![Explore with Seerr discovery and live media drive gauge](docs/screenshots/emerald-explore.jpg) | ![Spin Roulette with Mood Presets and ClearLogo hero card](docs/screenshots/emerald-roulette.jpg) |
| **24/7 Live Genre Channels** | **4K HDR10 Detail & Stream Quality Badge** |
| ![24/7 Live Genre Channels guide](docs/screenshots/emerald-channels.jpg) | ![Movie detail page with 4K HDR10 HEVC stream quality badge](docs/screenshots/emerald-detail.jpg) |
| **Collector's Ticket Stubs Wall** | **Cinema Home & Continue Watching** |
| ![Collector's Ticket Stubs Wall with stats badges](docs/screenshots/emerald-stubs.jpg) | ![Admit One TV Home screen](docs/screenshots/emerald-home.jpg) |

### 🎨 Theme Showcase

Switch between **14 built-in cinema themes**, synced automatically with your Jellyfin account:

| **Emerald Lounge** | **Ember** |
| :---: | :---: |
| ![Emerald Lounge theme](docs/screenshots/theme-emerald.jpg) | ![Ember theme](docs/screenshots/theme-ember.jpg) |
| **Sci-Fi Ice** | **Noir** |
| ![Sci-Fi Ice theme](docs/screenshots/theme-scifi.jpg) | ![Noir theme](docs/screenshots/theme-noir.jpg) |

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

### 🤖 Option 1: Set Up with an AI Coding Agent (Easiest)

Using an AI coding agent (**Google Antigravity**, **Claude Code**, **Codex**, **OpenCode**, or **Cursor**)? Paste this prompt and let your agent handle the entire install and TV setup for you:

```text
Clone https://github.com/SpaceLemonade/admit-one-tv.git and set up Admit One TV for me.
Ask me whether I'm installing on a Samsung Tizen TV, LG webOS TV, or desktop/TV browser,
walk me through enabling Developer Mode on my TV if needed, install and launch the app
(using TizenBrew/Docker, Tizen CLI, webOS CLI, or a local HTTP server), and help me link
my Jellyfin server and optional Seerr/Jellyseerr instance.
```

---

### 📺 Step-by-Step: Installing on Samsung Smart TV (Tizen)

Because Samsung's TV App Store doesn't host indie Jellyfin clients, you'll briefly turn on **Developer Mode** on your TV. It takes about 2 minutes:

#### Step 1 — Turn On Developer Mode on Your Samsung TV
1. Make sure your TV and computer/server are on the **same home Wi-Fi or Ethernet network**.
2. Press the **Home** button on your Samsung remote and open **Apps**.
3. On your remote, press **`1` `2` `3` `4` `5`** in sequence (if your remote has no number pad, press the `123` button to bring up the on-screen keypad).
4. A **Developer Mode** popup appears:
   - Flip **Developer Mode** to **ON**.
   - Enter the local IP address of your computer or server (for example `192.0.2.50`).
   - Click **OK**.
5. **Reboot the TV** completely: hold the **Power** button on the remote for ~3–5 seconds until the Samsung logo appears (or unplug power for 10 seconds).
6. Re-open **Apps** — you should now see **"Developer Mode"** in red at the top of the screen.

#### Step 2 — Choose Your Install Method

##### Option A: TizenBrew (Easiest — No Samsung Certificates Needed)
[TizenBrew](https://github.com/reisxd/TizenBrew) lets you load Admit One directly over your home network without setting up Tizen Studio certificates:
1. Install **TizenBrew** on your Samsung TV using the [TizenBrew install guide](https://github.com/reisxd/TizenBrew#installation).
2. Host Admit One on your NAS, Raspberry Pi, or computer with one Docker command:
   ```bash
   docker run -d --name admit-one-tv --restart unless-stopped -p 8080:80 -v "$PWD":/usr/share/nginx/html:ro nginx:alpine
   ```
   *(Unpack `admit-one-tv-web.zip` from [Releases](../../releases) into the mounted folder, or clone this repo.)*
3. Open **TizenBrew** on your TV, add `http://<HOST_IP>:8080`, and launch **Admit One**.

##### Option B: Direct `.wgt` Sideload (Native TV App Icon)
If you want **Admit One** pinned directly in your Samsung Apps row with zero extra server needed:
1. Download `admit-one-tv-tizen.zip` from [Releases](../../releases) and unzip it (or clone this repo).
2. Using **Tizen Studio** (or the `tizen` / `sdb` CLI tools) with a free Samsung certificate profile:
   ```bash
   tizen package -t wgt -s <YOUR_CERT_PROFILE> -- .
   sdb connect <TV_IP>:26101
   tizen install -n "Admit One.wgt" -t <TV_DEVICE_ID>
   ```
3. **Admit One** now appears right in your TV's **Apps** menu! Sign in with your Jellyfin URL (e.g. `http://jellyfin.local:8096`) or **Quick Connect**.

> **Tip:** Once installed, you can leave Developer Mode on for easy future updates, or turn it off anytime. If you use **Admit One Desktop** to link Seerr/Jellyseerr first, your TV picks up your Seerr connection and theme automatically when you sign in!

---

### 📺 Step-by-Step: Installing on LG Smart TV (webOS)

#### Option A: webOS Dev Manager (Easiest GUI — Windows / macOS / Linux)
1. On your LG TV, open the **LG Content Store** and install the official **Developer Mode** app.
2. Open **Developer Mode**, sign in with a free LG Developer account, turn **Dev Mode Status** **ON**, and turn **Key Server** **ON** (note your TV's IP address and passphrase).
3. On your computer, install **[webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases)**, add your TV using its IP and passphrase, and connect.
4. Download `admit-one-tv-web.zip` from [Releases](../../releases), unzip it, add a minimal `appinfo.json` (`id`, `version`, `type: "web"`, `main: "index.html"`, `resolution: "1920x1080"`), package with `ares-package`, and drop the `.ipk` into **webOS Dev Manager** to install.
   *(If your LG TV has the **Homebrew Channel** installed, you can install `.ipk` packages without needing to renew Developer Mode every 50 hours.)*

#### Option B: LG webOS CLI (`ares`)
```bash
ares-package /path/to/admit-one-tv
ares-install --device <YOUR_LG_TV> com.spacelemonade.admitone_1.0.0_all.ipk
```

---

### 🌐 Zero-Install: Browser Preview (Any TV, Laptop, or Fire TV Silk)

Want to try Admit One in 10 seconds without enabling Developer Mode on anything?

```bash
git clone https://github.com/SpaceLemonade/admit-one-tv.git
cd admit-one-tv
python3 -m http.server 8080
```

Or with Docker:

```bash
docker run --rm -p 8080:80 -v "$PWD":/usr/share/nginx/html:ro nginx:alpine
```

Open `http://<HOST_IP>:8080` in any modern browser, enter your Jellyfin server URL (for example `http://jellyfin.local:8096`), and sign in with **Quick Connect** or your Jellyfin username and password.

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
