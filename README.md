<p align="center">
  <img src="assets/scry-light.png" alt="SCRY Logo" width="140" />
</p>

<h1 align="center">SCRY</h1>

<p align="center">
  <strong>See the entire web. Let nothing see you back.</strong><br />
  <em>One-way glass for the internet — gaze freely into the web while blinding trackers, ISPs, ad networks, and prying eyes from ever reaching your data.</em>
</p>

**A minimalist, hardened, zero-telemetry desktop web browser** built with Electron (`WebContentsView`), React, TypeScript, Tailwind CSS, and Zustand.

SCRY combines a lightweight, clutter-free interface with triple-layer **ARX-512 cascade encryption**, **Eye Pokers** multi-layer ad & tracker blocking, **DNS-over-HTTPS**, an **Encrypted Password Manager** with inline Shadow DOM autofill, and a **built-in free Tor 3-hop VPN** with a fail-closed Kill Switch.

---

## Why SCRY Is Lighter Than Chrome, Edge, and Brave

Modern mainstream browsers ship gigabytes of background services you never asked for: telemetry daemons, crash reporters, sync clouds, shopping assistants, AI sidebars, crypto wallets, news feeds, and background auto-updaters.

SCRY strips all of that out:
- **Zero Background Services:** No Google/Microsoft sync daemons, no crash uploaders, no background update services, no sponsored New Tab feeds, and no crypto/rewards bloat.
- **Lean Runtime Footprint:** Packaged `app.asar` contains only the minified renderer UI, ARX-512 scrambled V8 bytecode (`main.scrybc`), and icons — zero `node_modules`, zero sourcemaps, and only **5 runtime npm dependencies**.
- **Single-Purpose Chrome UI:** The React shell renders *only* the browser chrome (`TabBar`, `Toolbar`, `VerticalSidebar`, side drawers, and internal pages); all web pages run in native OS-sandboxed Chromium `WebContentsView` instances.
- **No Unnecessary Network Chatter:** Zero automatic phone-home calls on startup (even the GitHub Release Update Checker is 100% opt-in).

---

## How SCRY Compares to Other Browsers

| Feature | **SCRY** | **Chrome** | **Brave** | **Firefox** | **Tor Browser** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Zero Telemetry / No Phone-Home** | ✅ | ❌ | ⚠️ Opt-out | ⚠️ Opt-out | ✅ |
| **Built-in Ad & Anti-Adblock Blocker** | ✅ *Eye Pokers* | ❌ | ✅ *Shields* | ⚠️ Basic | ⚠️ Basic |
| **Custom Filter Lists + 24h Auto-Updater** | ✅ | ❌ | ✅ | ❌ | ❌ |
| **Built-in Free VPN (3-Hop Tor)** | ✅ *24 Countries* | ❌ | ❌ *(Paid)* | ❌ *(Paid)* | ✅ |
| **Fail-Closed VPN Kill Switch** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **3rd-Party SOCKS5 / HTTP Proxy Mode** | ✅ | ⚠️ System | ⚠️ System | ✅ | ❌ |
| **Encrypted DNS (DoH) Out of the Box** | ✅ *Quad9 Default* | ⚠️ Auto | ⚠️ Auto | ✅ | ✅ *(Over Tor)* |
| **Zero-Plaintext History & Bookmarks** | ✅ *ARX-512 / DPAPI* | ❌ | ❌ | ❌ | ⚠️ Ephemeral |
| **Hardware FIDO2 / USB Key Browser Lock** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Encrypted Password Manager + Re-Auth Gate** | ✅ *ARX-512 Vault* | ⚠️ OS Only | ⚠️ OS Only | ⚠️ Primary Pass | ❌ |
| **Failed-Attempt Self-Destruct (Attempt Blocker)** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Dead Man's Switch & Scorched Earth Wipe** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Arc-Style Color-Coded Workspace Tab Groups** | ✅ | ⚠️ Top Only | ⚠️ Top Only | ❌ | ❌ |
| **Block Unsolicited Passkey / Windows Security Popups** | ✅ *Default ON* | ❌ | ❌ | ❌ | ❌ |
| **Hardened Electron Fuses & V8 Bytecode** | ✅ | N/A | N/A | N/A | N/A |

---

## Core Features

### 1. ARX-512 Cascade Encryption Suite (`scry://vault` & `Settings → Encryption Suite`)
- **Triple-Layer Cascade:** `AES-256-GCM ∘ ARX-512 ∘ AES-256-GCM` with 3 independent `HKDF-SHA256` keys and a pure 32-bit unsigned integer chaotic ARX-512 stream mixer (zero floats) + rotating RAM key shield.
- **Flexible Hardware & Passcode Lock:** Lock SCRY on launch with a **Passcode**, **FIDO2 Security Key** (Thetis, YubiKey, etc.), or **USB Drive Key** (or 2FA combinations).
- **Encrypted Password Manager:** Stores site logins in `scry-passwords.enc`, requires re-authentication every time you open **Passwords**, includes a CSPRNG password generator, 30-second clipboard auto-clear (configurable), and a closed Shadow DOM **inline autofill dropdown** directly beneath login inputs.
- **Encrypted Vault Notes & `.scryvault` File Locker:** Encrypt/decrypt any local file or private note using your Vault key.

### 2. Eye Pokers (Multi-Layer Ad & Tracker Blocker)
- Blocks **340+ ad, tracker, and anti-adblock/ad-recovery networks**, rotating numbered ad-recovery proxy shards, third-party `ping` beacons, YouTube ad payloads, and dynamically injected sticky banners.
- Strips **35+ tracking query parameters** (`utm_*`, `fbclid`, `gclid`, `msclkid`, etc.) and trims cross-origin `Referer` headers to origin-only.
- **Custom Filter Lists & Auto-Updater:** Pre-seeded with Peter Lowe's List and StevenBlack Unified Hosts, plus support for adding custom URLs or uploading local `.txt` blocklists (auto-renews every 24 hours).

### 3. SCRY VPN, Kill Switch & Encrypted DNS
- **Built-in Free Tor 3-Hop Routing:** Bundles the official Tor Expert runtime with **24 live-verified countries**, one-click **New Circuit (Change IP)**, and live exit IP verification.
- **3rd-Party VPN / Custom Proxy Mode:** Switch to your own SOCKS5 / HTTP / HTTPS proxy with host/port-pinned credential auth.
- **Fail-Closed Kill Switch:** Locks all standard and Private sessions to a local blackhole proxy if the tunnel is off or drops unexpectedly so your real IP and DNS never leak.
- **DNS-over-HTTPS (DoH) & HTTPS-Only Mode:** Encrypts DNS queries even when VPN is off (Quad9 default, Mullvad, AdGuard, Cloudflare) and automatically upgrades insecure `http://` navigations to `https://`.
- **WebRTC IP Leak Guard:** Engine-level `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`.

### 4. Zero-Plaintext Storage & Danger Zone
- **Zero Plaintext on Disk:** History, Bookmarks, and Saved Sessions are encrypted inside your ARX-512 Vault when configured, or OS-bound Windows DPAPI (`safeStorage`) before Vault setup.
- **Attempt Blocker:** Customizable failed-unlock self-destruct (`1`–`50` attempts) that automatically triggers Scorched Earth.
- **Dead Man's Switch:** Configurable inactivity timer (`10 seconds` to `10 years`) with optional offline Windows Scheduled Task watchdog.
- **Scorched Earth:** Cryptographically shreds sensitive files with random bytes and wipes all browser data, caches, and Vault files before restarting clean.

### 5. Workspace, Plugins & Privacy Controls
- **Arc-Style Vertical Sidebar & Tab Groups:** Collapsible color-coded workspace folders with drag-and-drop tab assignment (`Ctrl+B`).
- **Per-Site Permission Prompts:** Interactive **Allow once / Always allow / Block** banner for Camera, Mic, Location, Notifications, Screen Share, and Clipboard Read — or switch to strict **Block everything** mode in Settings.
- **Custom Plugins:** Upload your own unpacked Chromium / Manifest V3 extension folders or Zip-Slip-protected `.zip` archives.
- **Bookmark Import / Export (HTML):** One-click import from Chrome, Firefox, Edge, Brave, or Safari (`bookmarks.html`) and Netscape HTML export.
- **On Startup Controls:** Open New Tab, Continue where you left off (encrypted session), Open specific pages, and Launch SCRY when Windows starts.
- **Hardened Runtime:** Global OS sandbox (`app.enableSandbox()`), `contextIsolation: true`, `nodeIntegration: false`, `<webview>` blocked, strict Chrome CSP (`connect-src 'none'`), Electron Fuses (`01001101`), `SCRY/1.0` UA/UA-CH identity, `Sec-GPC: 1`, and opt-in GitHub Releases update checker.

---

## Getting Started

### Prerequisites
- Node.js 20+ (LTS) and npm
- Windows 10/11 x64 (for PE icon stamping, NSIS installer, DPAPI, and FIDO2 support)

### Install & Run in Development
```bash
npm ci
npm run fetch:tor
npm run dev
```

### Typecheck & Run Core Tests
```bash
npm run typecheck
npm test
```

### Build Windows Installer (`.exe`) & Portable `.zip`
```bash
npm run fetch:tor
npm run dist
```
Outputs to `release/`:
- `SCRY-Setup-1.0.0.exe` (Windows NSIS installer with Start Menu & Desktop shortcuts)
- `SCRY-1.0.0-win.zip` (Portable build)

### Keeping Chromium / Electron Updated
Run weekly (or merge automated `.github/dependabot.yml` PRs):
```bash
npm install --save-dev electron@latest
npm test
npm run dist
```

> **Note:** `release/`, `dist/`, `node_modules/`, and `resources/tor/` are excluded from Git via `.gitignore`. Run `npm run fetch:tor` once after cloning to download the official Tor Expert Bundle from `dist.torproject.org`.
