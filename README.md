# NullStudio 🎨⚡
### AI-Powered, Offline-First, Real-Time NullStudio Workspace

[![CRDT Vitest Tests](https://img.shields.io/badge/CRDT%20Tests-7%2F7%20Passed-brightgreen)](tests/crdt/acceptance.test.js)
[![Feature Tests](https://img.shields.io/badge/Feature%20Tests-6%2F6%20Passed-brightgreen)](tests/features_test.js)
[![Scale Benchmark](https://img.shields.io/badge/10%2C000%20Objects-0.07ms%20Query-blue)](tests/benchmark_scale.js)
[![PWA](https://img.shields.io/badge/PWA-Offline%20Ready-orange)](dist/manifest.webmanifest)

Collaborative Canvas 2.0 is an enterprise-grade, offline-first NullStudio combining **real-time multiplayer synchronization**, **visual workflow automation**, **AI canvas intelligence**, and **high-performance rendering (60 FPS at 10,000+ objects)**.

---

## 🌟 Key Features

### 1. Real-Time Multiplayer Collaboration
- **Yjs CRDT Single Source of Truth**: Guaranteed deterministic convergence with dual transport (`y-websocket` primary + `y-webrtc` peer-to-peer mesh).
- **Character-Level Text Merging**: Concurrent typing in the same note merges character-by-character via `Y.Text`.
- **User-Isolated Undo/Redo**: `Ctrl+Z` reverses only your personal changes, never a teammate's edits.
- **Interactive Conflict Badges**: Scalar collisions (`x, y, width, height, color`) display winning vs losing values with 1-click restore.
- **Awareness Cursors**: Live multi-user cursors with personalized name badges and colors.

### 2. AI-Powered Canvas Intelligence
- **Board Summarizer**: Executive summary, key decisions, action items, risks, and next steps with Markdown export.
- **AI Mind Map Generator**: Generates hierarchical mind maps with radial layout and automatic connectors.
- **Smart Clustering**: Groups sticky notes semantically using token distance matrices and color coding.
- **AI Duplicate Detection**: Identifies repeated or near-duplicate notes with similarity percentages and merge options.
- **Action Item Extraction**: Parses canvas discussions into structured tasks (assignee, priority, status).

### 3. Visual Workflow Automation (DAG Engine)
- **Topological DAG Execution**: Runs automated pipelines in topological order using **Kahn's Algorithm**.
- **Cycle Detection**: Halts execution on circular dependencies with clear error diagnostics.
- **Live vs Dry-Run Simulation**: Dry-run validates payloads and node transitions; live run dispatches real HTTP/webhook calls.
- **Persistent Dead-Letter Queue (DLQ)**: Records failed actions with full payloads; supports 1-click replay with exponential backoff.
- **AI Workflow Builder**: Generates multi-step pipelines from natural language prompts.

### 4. Advanced Diagramming & Whiteboard
- **Multi-Selection & Marquee**: Drag-to-select, bounding box handles, batch movement, alignment, and distribution.
- **Smart Connectors**: Straight, elbow (orthogonal), and curved Bézier connectors with bidirectional arrowheads and labels.
- **Transformation Controls**: 8-point resize handles, aspect-ratio lock, and rotation handle.
- **Studio Template Gallery**: 13 pre-built templates (Brainstorming, SWOT, Business Model, Kanban, Sprint Planning, Architecture).
- **Presentation Mode**: Fullscreen presentation player with camera framing, slide counters, and speaker notes.

### 5. High-Performance Rendering & Scalability
- **2D Spatial Grid**: $O(1)$ cell-based range queries reducing 10,000-object viewport culling time to **0.07 ms** (<16.7ms frame budget).
- **Frustum Culling**: PixiJS v8 scene graph culling with live telemetry HUD (FPS, frame time, visible vs culled counts).

### 6. Production Security & Data Portability
- **Durable Disk Backups**: Server-side append-only `.bin` journal with periodic snapshot compaction in `./data/backups/`.
- **Server RBAC**: Query token role enforcement (`editor` vs read-only `viewer`).
- **Multi-Format Export**: Vector SVG, Lossless Schema v2 JSON, Task Management CSV, and Markdown outline.

---

## 🚀 Quick Start

### Prerequisites
- Node.js v18+ (tested on Node v20/v24)
- npm v9+

### 1. Installation
```bash
git clone <repository-url>
cd NullStudio
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Optionally add your GEMINI_API_KEY for external AI calls
```

### 3. Run Development Server
```bash
# Start both client and WebSocket relay server:
npm run start
# Open http://localhost:3000 in your browser
```

---

## 🧪 Running Automated Tests

```bash
# Run CRDT 7-point acceptance test suite:
npm test

# Run feature and integration test suite:
npm run test:features

# Run 10,000-object scale benchmark:
npm run test:scale

# Run all test suites:
npm run test:all
```

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Z` / `Cmd+Z` | Undo last personal change (isolated) |
| `Ctrl+Y` / `Cmd+Y` | Redo last personal change |
| `Ctrl+D` / `Cmd+D` | Duplicate selected elements |
| `Ctrl+G` / `Cmd+G` | Group selected elements |
| `Ctrl+Shift+G` | Ungroup selected elements |
| `Ctrl+A` / `Cmd+A` | Select all elements |
| `Delete` / `Backspace` | Soft-delete selected elements |
| `Space + Drag` | Pan camera |
| `Wheel` | Zoom in / Zoom out |
| `Escape` | Clear selection / Exit presentation mode |

---

## 📊 Scale Benchmark Results (10,000 Objects)

| Object Count | CRDT Insertion | Viewport Query Time | Frame Budget Margin | Update Size |
| :--- | :--- | :--- | :--- | :--- |
| **500** | 15 ms | 0.21 ms | 98.7% Headroom | 102.4 KB |
| **1,000** | 19 ms | 0.05 ms | 99.7% Headroom | 206.5 KB |
| **5,000** | 75 ms | 0.05 ms | 99.7% Headroom | 1,080.6 KB |
| **10,000** | 119 ms | **0.07 ms** | **99.5% Headroom** | 2,080.0 KB |

*Measured on standard laptop hardware: Viewport querying completes in 0.07ms, well under the 16.7ms frame budget required for 60 FPS.*
