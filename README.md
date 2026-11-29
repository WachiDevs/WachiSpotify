<p align="center">
  <img src="assets/active2-round/icon.png" alt="WachiMusic Logo" width="128" height="128" />
</p>

<h1 align="center">WachiMusic</h1>

<p align="center">
  <strong>Spotify controller, queue manager, and library browser for Amazfit Active 2 (Round) — Zepp OS 3.0+</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.es.md">Español</a>
</p>

---

## Overview

**WachiMusic** is a Zepp OS 3.0+ Mini Program designed specifically for the **Amazfit Active 2 (Round)** (`466 × 466 px` circular AMOLED display). It connects to the **Spotify Web API** through the Zepp App Side Service so you can view track info, control playback, browse your upcoming queue, and play playlists, liked songs, or saved albums directly from your wrist—without leaving the app.

---

## Features

- **Now Playing (`page/index.js`)**:
  - Displays track title, artist, album name, elapsed/total time, and a **360° bezel progress ring** (`widget.ARC`).
  - Playback controls (`Previous`, `Play / Pause`, `Next`) with subtle haptic feedback (`@zos/sensor` Vibrator).
  - Full-screen artwork background with dark scrim overlay for AMOLED legibility.
  - Fast startup detection (adaptive polling + automatic OAuth token refresh) and optional **Wake Phone Webhook** (MacroDroid / Tasker) if Android suspends Spotify completely.
- **Up Next Queue (`page/cola.js`)**:
  - Extends beyond Spotify's 20-track `/me/player/queue` limit, showing up to **120 tracks** from the active playlist, album, or Liked Songs context.
  - Tap any track to jump directly without breaking `repeat: context`.
- **Library (`page/playlists.js`)**:
  - Segmented Control switching cleanly between **Playlists** and **Albums**.
  - **Playlists**: Includes *Liked Songs* and all your public, private, and collaborative playlists (full pagination).
  - **Albums**: Grouped alphabetically by **Artist (A–Z)** with local initial avatars (`A–Z`, `#`). Tapping an artist expands their saved albums sorted **newest to oldest** (`release_date` descending).

---

## Architecture

```mermaid
flowchart LR
  W["Watch App (Zepp OS 3.0+)\npage/index.js · cola.js · playlists.js"] -- "BLE RPC (ZML)" --> S["Side Service (Zepp App)\napp-side/index.js"]
  S -- "HTTPS fetch" --> API["Spotify Web API\n/me/player · /playlists · /albums"]
  S -- "TransferFile (BLE)" --> W
  CFG["Settings App (Zepp App)\nsetting/index.js"] -- "settingsStorage" --> S
  S -. "Optional HTTP GET" .-> WH["MacroDroid / Tasker\nWake Webhook"]
```

### Project Structure

```text
WachiSpotify/
├── app.json                 # Zepp OS v3 manifest, permissions, target deviceSources
├── app.js                   # BaseApp entry point & global TransferFile receiver
├── app-side/
│   └── index.js             # Side Service: Spotify OAuth, Web API, queue, image transfer
├── setting/
│   └── index.js             # Zepp App settings screen (Spotify credentials & webhook)
├── page/
│   ├── index.js             # Main player screen
│   ├── cola.js              # Up Next queue screen
│   └── playlists.js         # Library screen (Playlists & Artists -> Albums)
├── utils/
│   ├── archivos.js          # Local cache index, file transfer subscriber & initial avatars
│   ├── formato.js           # Time and text formatting helpers
│   └── vibracion.js         # Haptic feedback helper
└── assets/
    └── active2-round/       # 466x466 round AMOLED icons, avatars (av_a..z) & artwork
```

---

## Requirements

- **Watch**: Amazfit Active 2 (Round) running **Zepp OS 3.0+** (`apiVersion: 3.0.0`, target `3.6.0`).
- **Phone**: **Zepp App** with **Developer Mode** enabled (`Profile → Settings → About → tap Zepp icon 7 times`).
- **Spotify Account**: A Spotify Developer application (free to create). **Spotify Premium** is required by Spotify's Web API to control playback (`play`, `pause`, `next`, `previous`, selecting playlists/albums/queue tracks).
- **Computer**: **Node.js** (v18+ recommended) and **Zeus CLI** (`@zeppos/zeus-cli`).

---

## Permissions & Scopes

### 1. Zepp OS Manifest Permissions (`app.json`)

| Permission | Purpose |
| :--- | :--- |
| `data:os.device.info` | Reads screen dimensions (`466 × 466`) to scale UI widgets cleanly. |
| `device:os.local_storage` | Stores cached cover indices on the watch (`@zos/storage`). |
| `device:os.ble` | Enables Bluetooth communication (`ZML` RPC and `TransferFile`) with the Zepp App Side Service. |

### 2. Spotify Web API OAuth Scopes

All six scopes below are required when generating your `refresh_token`:

| Scope | Purpose |
| :--- | :--- |
| `user-read-currently-playing` | Reads the currently playing track or podcast episode. |
| `user-read-playback-state` | Reads active device, play/pause state, progress, repeat mode, and context. |
| `user-modify-playback-state` | Controls play/pause, next/previous, queue jumps, and starts playlists/albums. |
| `playlist-read-private` | Lists your private playlists in **Library → Playlists**. |
| `playlist-read-collaborative` | Lists your collaborative playlists. |
| `user-library-read` | Loads **Liked Songs** and saved **Albums** grouped by Artist. |

---

## Installation & Setup

### Step 1: Install Zeus CLI & Project Dependencies

```powershell
# Install Zeus CLI globally (if not already installed)
npm install -g @zeppos/zeus-cli

# Enter the project directory and install dependencies
cd WachiSpotify
npm install
```

### Step 2: Configure Your Zepp `appId`

1. Sign in to the [Zepp Developer Console](https://console.zepp.com/) and create a Mini Program (or use an existing one).
2. Open `app.json` and set your own `app.appId` (numeric ID).

### Step 3: Create a Spotify App & Generate a Refresh Token

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and click **Create app**.
2. Add a Redirect URI (for example):
   ```text
   http://127.0.0.1:8888/callback
   ```
3. Copy your **Client ID** and **Client Secret**.
4. Open the following URL in your browser (replace `YOUR_CLIENT_ID` with your actual Client ID):
   ```text
   https://accounts.spotify.com/authorize?client_id=YOUR_CLIENT_ID&response_type=code&redirect_uri=http://127.0.0.1:8888/callback&scope=user-read-currently-playing%20user-read-playback-state%20user-modify-playback-state%20playlist-read-private%20playlist-read-collaborative%20user-library-read&show_dialog=true
   ```
5. Authorize your account. Your browser will redirect to `http://127.0.0.1:8888/callback?code=...` (it is normal for the page not to load). Copy the value after `code=`.
6. Exchange the `code` for a `refresh_token`:

   **Windows (PowerShell):**
   ```powershell
   curl.exe -X POST "https://accounts.spotify.com/api/token" `
     -u "YOUR_CLIENT_ID:YOUR_CLIENT_SECRET" `
     -d "grant_type=authorization_code" `
     -d "code=YOUR_CODE" `
     -d "redirect_uri=http://127.0.0.1:8888/callback"
   ```

   **macOS / Linux (Bash):**
   ```bash
   curl -X POST "https://accounts.spotify.com/api/token" \
     -u "YOUR_CLIENT_ID:YOUR_CLIENT_SECRET" \
     -d "grant_type=authorization_code" \
     -d "code=YOUR_CODE" \
     -d "redirect_uri=http://127.0.0.1:8888/callback"
   ```

7. Save the **`refresh_token`** returned in the JSON response.

### Step 4: Build & Install on Your Watch

```powershell
# 1. Log in to your Zepp Developer account (first time only)
zeus login

# 2. Preview and install directly on your watch via QR code in Zepp App
zeus preview
```

In the **Zepp App** on your phone:
1. Go to **Profile → Amazfit Active 2 → Developer Mode → Mini Program → Scan**.
2. Scan the QR code generated by `zeus preview`.

### Step 5: Configure Credentials in Zepp App

1. In **Zepp App**, open **Profile → Amazfit Active 2 → App Settings → WachiMusic** (or from **Developer Mode → Mini Program → WachiMusic → Settings**).
2. Paste:
   - **Client ID**
   - **Client Secret**
   - **Refresh Token**
   - **Webhook URL** *(Optional)*: A MacroDroid / Tasker HTTP trigger URL that launches Spotify and sends a media Play action if Android kills Spotify in the background.

---

## Useful Commands

| Command | Description |
| :--- | :--- |
| `npm install` | Installs `@zeppos/zml`, `jpeg-js`, and `@zeppos/device-types`. |
| `zeus login` | Authenticates the Zeus CLI with your Zepp Developer account. |
| `zeus dev` | Runs the app in the Zepp OS Simulator with hot reload. |
| `zeus preview` | Bundles the app and generates a QR code to install on a real watch. |
| `zeus build` | Compiles a production `.zab` package inside `dist/`. |

---

## Watch Navigation & Gestures

| Screen | Gesture / Button | Action |
| :--- | :--- | :--- |
| **Player** | Tap `<<` / `> \|\|` / `>>` | Previous track, Play/Pause, Next track |
| **Player** | Swipe **Down** or tap `Library` | Open **Library** (Playlists & Albums) |
| **Player** | Swipe **Up** or tap `Up Next` | Open **Up Next** queue |
| **Library** | Tap `Playlists` / `Albums` | Switch library section |
| **Library (Albums)** | Tap an Artist | Expand artist's saved albums (newest first) |
| **Library (Artist)** | Swipe **Right** or tap `← Artists` | Return to Artists list |
| **Queue / Library** | Swipe **Right** | Return to **Player** |

---

## Troubleshooting

- **"No active Spotify device"**: Open Spotify once on your phone (or configure the optional **Webhook URL** with MacroDroid/Tasker so WachiMusic can wake Spotify automatically).
- **Private playlists or Liked Songs do not appear**: Regenerate your `refresh_token` making sure the authorize URL includes `playlist-read-private`, `playlist-read-collaborative`, and `user-library-read`, then paste the new token into Zepp App Settings.
- **Zepp App fails to install QR preview**: Run `zeus preview` again to generate a fresh token and make sure your Zepp App account matches the account used in `zeus login`.