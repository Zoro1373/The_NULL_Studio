<div align="center">

<img src="./icon.svg" alt="NullStudio Logo" width="76" height="76" />

# NULL STUDIO

### Zero-Lag, Offline-First Multiplayer Canvas, CRDT Sync & Hardened Real-Time Architecture

[![TypeScript](https://img.shields.io/badge/TypeScript-Checked-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](tsconfig.json)
[![CRDT Tests](https://img.shields.io/badge/CRDT_Acceptance-7%2F7_Passed-10b981?style=for-the-badge)](tests/crdt/acceptance.test.js)
[![Security Suite](https://img.shields.io/badge/Security_Suites-7%2F7_Passed-059669?style=for-the-badge)](tests/security.test.js)
[![Sanitize Tests](https://img.shields.io/badge/Sanitize_Tests-6%2F6_Passed-10b981?style=for-the-badge)](tests/sanitize.test.ts)
[![Scale Benchmark](https://img.shields.io/badge/10K_Objects-0.11ms_Query-3b82f6?style=for-the-badge)](tests/benchmark_scale.js)
[![PWA Ready](https://img.shields.io/badge/Offline_First-Yjs_%2B_IndexedDB-f59e0b?style=for-the-badge)](sw.js)

*Real-time collaborative whiteboarding, LAN/Wi-Fi QR multiplayer, topological workflow automation, AI canvas tools, and 60 FPS spatial rendering — backed by server-enforced RBAC and offline-resilient CRDT sync.*

---

[Quick Start](#-quick-start) • [Architecture](#%EF%B8%8F-architecture) • [Security Controls](#-security-architecture) • [Benchmarks](#-verified-scale--concurrency-benchmarks) • [Testing](#-running-tests--benchmarks)

</div>

---

## ✨ Highlights

| Capability | What NullStudio Delivers |
| :--- | :--- |
| **Offline-First Multiplayer (CRDT)** | **Yjs** (`Y.Doc`, `Y.Map`, `Y.Text`) synced over **WebSockets** + local **IndexedDB** persistence + optional **WebRTC** mesh |
| **LAN / Hotspot QR Collaboration** | Instant room links & scannable QR codes auto-resolved to your machine's LAN IPv4 address for local Wi-Fi teams |
| **RBAC & Live Revocation** | Signed `owner` / `admin` / `editor` / `viewer` room controls enforced on both HTTP & WebSocket layers with instant downgrade/kick |
| **User-Isolated Undo & Conflict UI** | Origin-tracked `Ctrl+Z` reverts only your edits; scalar collisions surface interactive `MergeConflict` restore badges |
| **10,000+ Object Spatial Engine** | $O(1)$ 2D spatial grid culling + live **Telemetry HUD** (FPS, frame time, visible vs. culled counts, reconnect control) |
| **Visual DAG Workflow Runner** | Kahn's-algorithm topological execution, cycle detection, dry-run validation, HTTP/webhook nodes, and persistent Dead-Letter Queue (DLQ) |
| **AI Canvas Studio** | Board executive summarizer, mind-map generator, sticky clustering, duplicate detection, and task extraction |

---

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Client ["Browser Client (Vite / TypeScript / Canvas + Telemetry HUD)"]
        UI["Landing · Dashboard · Obsidian Workspace · Split View"]
        IDB[("IndexedDB\nOffline Yjs Cache")]
        CRDT["CRDTStore (Yjs + UndoManager)"]
        SW["PWA Service Worker\n(Static Assets Only)"]
        UI <--> CRDT
        CRDT <--> IDB
    end

    subgraph Server ["server.js (Node.js HTTP + WebSocket Relay)"]
        AUTH["HMAC-SHA256 Sessions\nHttpOnly Cookie + CSRF + Origin"]
        RBAC["Room Registry & RBAC\nSigned Token Epochs"]
        WS["Yjs WebSocket Relay\nFrame, Awareness & Rate Guards"]
        SSRF["Outbound Proxy\nIPv4/IPv6 + DNS-Pinned SSRF Guard"]
        PERSIST[("Durable Persistence\ndata/backups/*.bin + rooms.json")]
        LOG["Audit Logger\ndata/security_audit.log"]
    end

    CRDT <-->|"WSS/WS (/board-v1-*)"| WS
    UI <-->|"HTTPS/HTTP (/api/*)"| AUTH
    AUTH --> RBAC
    WS --> RBAC
    WS <--> PERSIST
    AUTH --> SSRF
    RBAC --> LOG
    WS --> LOG
```

---

## 🚀 Key Feature Breakdown

### 🤝 Real-Time Collaboration & Multiplayer QR Sync
- **Instant Room Sharing (`openShareModal`)**: Generates signed **Editor** and read-only **Viewer** links + scannable QR code backed by `/api/network-info` and `/api/rooms/:id/share-links`.
- **Dual-Client Split Mode**: Built-in side-by-side workspace (`Client A` local origin vs. `Client B` peer replica) to demonstrate deterministic CRDT convergence live on one screen.
- **Presence & Conflict Resolution**: Live multi-user cursors, sticky-note comments/threads, dot voting sessions, and visual conflict resolution badges when simultaneous offline edits touch the same scalar property.

### 🔒 Security Architecture
NullStudio enforces defense-in-depth across sessions, WebSockets, client rendering, and outbound webhooks:
- **Authentication & CSRF**: Server-minted HMAC-SHA256 `HttpOnly; SameSite=Lax` sessions (`GET/POST /api/auth/session`, `POST /api/auth/logout`) with persistent CSPRNG secret (`SESSION_SECRET` / `0600` `data/.session_secret`), `jti` revocation, session rotation on display-name updates, and timing-safe `X-CSRF-Token` + `Origin` checks.
- **End-to-End RBAC**: Server-verified roles (`owner`, `admin`, `editor`, `viewer`), epoch-versioned room share tokens (`?rotate=1` or member removal bumps `tokenEpoch`), and immediate live WebSocket downgrade/termination (`4401` on logout, `4403` on access revocation).
- **WebSocket Wire Guards**: Pre-upgrade room auth, configurable per-IP socket limits (`MAX_WS_PER_IP=50`), `2 MB` frame cap, per-connection sliding-window rate limits (`150 msg/s` or `1.5 MB/s` -> close `4429`), protocol-level Yjs `ws.isViewer` write blocking, and awareness `clientID` anti-spoofing.
- **SSRF, XSS & File Hardening**: RFC-aware IPv4/IPv6 transition/private IP blocking with DNS-pinned outbound sockets, `escapeHtml` + CSS/image-URL sanitization across UI panels, strict `Content-Security-Policy` (`script-src 'self'`), SVG/CSV injection neutralization, and `5 MB` / `20,000`-element JSON import caps with prototype-pollution stripping.

### ⚡ Spatial Rendering, AI & Workflows
- **Spatial Grid + Frustum Culling**: Keeps canvas rendering well inside the `16.67 ms` (60 FPS) budget even at 10,000+ objects, paired with a collapsible **Telemetry HUD**.
- **Workflow DAG Engine**: Build node graphs right on the canvas, detect cycles, run dry-run vs. live HTTP/Slack/Discord steps, and replay failed runs from the Dead-Letter Queue.
- **Export Formats**: Lossless schema v2 JSON, escaped vector SVG, formula-safe CSV task tables, and Markdown summaries.

---

## 🛠️ Quick Start

### Prerequisites
- **Node.js** `v18+` (verified on Node `v24`)
- **npm** `v9+`

### 1. Clone & Install
```bash
git clone https://github.com/Zoro1373/The_NULL_Studio.git
cd The_NULL_Studio
npm install
```

### 2. Configure Environment (Optional)
```bash
cp .env.example .env
```
> For production deployments behind TLS, set a 64-char random `SESSION_SECRET`, restrict `ALLOWED_ORIGINS`, and set `TRUST_PROXY=true` if terminating TLS at a reverse proxy. Optionally configure `GEMINI_API_KEY`.

### 3. Run the Application

**Production / Unified Server (Backend + Built Frontend on Port `3000`):**
```bash
npm run build
npm run start
```
Open **`http://localhost:3000`**.

**Development Mode (Hot Reload on Port `5173` proxying `/api` & `/board-v1-` to `:3000`):**
```bash
# Terminal 1 — Backend API & Yjs WebSocket Relay
npm run start

# Terminal 2 — Vite Frontend Dev Server
npm run dev
```
Open **`http://localhost:5173`**.

---

## 🧪 Running Tests & Benchmarks

```bash
# TypeScript static check
npx tsc --noEmit

# CRDT 7-point acceptance suite (merge, conflict badges, isolated undo, tombstones)
npm test

# Feature & integration suite (spatial grid, comments, voting, DAG, DLQ)
npm run test:features

# 3-doc randomized out-of-order CRDT fuzz convergence
npm run test:fuzz

# 10-client concurrent load test
npm run test:load

# 10,000-object spatial grid & Yjs scale benchmark
npm run test:scale

# Security verification suite (sessions, CSRF, RBAC, WS revocation, awareness spoof, SSRF, CSP)
npm run test:security

# Input sanitization & import/export unit tests
npx vitest run tests/sanitize.test.ts

# 1,000-worker benchmark (requires raising the default 50 WS/IP DoS cap for localhost burst)
MAX_WS_PER_IP=1200 npm run test:1000
```

---

## 📊 Verified Scale & Concurrency Benchmarks

Observed runs on local Node.js environment:

| Benchmark | Measured Result |
| :--- | :--- |
| **500 Objects** (`test:scale`) | `15 ms` Yjs insert (`33,333 ops/sec`) · `0.089 ms` viewport query · `102.4 KB` |
| **1,000 Objects** (`test:scale`) | `16 ms` Yjs insert (`62,500 ops/sec`) · `0.041 ms` viewport query · `206.5 KB` |
| **5,000 Objects** (`test:scale`) | `65 ms` Yjs insert (`76,923 ops/sec`) · `0.062 ms` viewport query · `1,080.6 KB` |
| **10,000 Objects** (`test:scale`) | `102 ms` Yjs insert (`98,039 ops/sec`) · **`0.107 ms` viewport query** (`< 1.5 ms` budget) · `2,177.6 KB` |
| **10-Client Load** (`test:load`) | `305` concurrent ops · `968` updates synced · `720 ms` (`423.6 ops/sec`) · 100% state parity |
| **1,000-Worker Concurrency** (`MAX_WS_PER_IP=1200 npm run test:1000`) | `0.307 ms` avg frame · `0.874 ms` P95 · `2.276 ms` max (`< 16.67 ms`) · 1,000 WS connected in `746 ms` |

---

## 📁 Project Structure

```text
├── server.js                  # Node HTTP API, HMAC auth, RBAC, Yjs WS relay, SSRF guard & persistence
├── vite.config.ts             # Vite build + PWA config + /api & /board-v1- dev proxies
├── sw.js                      # Service worker excluding API/WS traffic from offline cache
├── index.html & styles.css    # Workspace shell, overlays, and canvas shortcuts bar
├── src/
│   ├── main.ts                # App controller, routing, Share/QR modal, split view & telemetry wiring
│   ├── store/crdt.ts          # CRDTStore (Yjs, UndoManager, IndexedDB, WebSocket, viewer lock)
│   ├── canvas/                # CanvasController & 2D spatial index
│   ├── components/            # Landing, Dashboard, Toolbar, Telemetry, SyncDebugger, AI, Layers, Collab UIs
│   ├── workflow/              # Topological DAG engine, generator & Dead-Letter Queue
│   ├── ai/                    # Canvas summarizer, clusterer & task extractor
│   └── utils/                 # sanitize.ts, authClient.ts, exportImport.ts, motion.ts, theme.ts
├── tests/                     # CRDT, feature, fuzz, load, scale, 1000-worker, sanitize & security suites
└── scripts/                   # Benchmark/PDF/PPTX report generation CLI utilities
```

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `V` | Select / Pointer tool |
| `N` | Sticky note |
| `Ctrl+Z` / `Cmd+Z` | Undo last personal change (user-isolated) |
| `Ctrl+Y` / `Cmd+Y` | Redo last personal change |
| `Ctrl+D` / `Cmd+D` | Duplicate selected elements |
| `Ctrl+G` / `Ctrl+Shift+G` | Group / Ungroup selection |
| `Ctrl+A` / `Cmd+A` | Select all elements |
| `Delete` / `Backspace` | Atomic soft-delete selected elements |
| `Space + Drag` / `Wheel` | Pan / Zoom camera |
| `Escape` | Clear selection / Exit presentation mode |

---

<div align="center">

Built with **Yjs**, **TypeScript**, **Node.js**, and **Vite** — engineered for local-first resilience and collaborative speed.

</div>
