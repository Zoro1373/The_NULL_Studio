# CONTRIBUTING.md — Collaborative Canvas Team Operating Rules

## 1. Branch Strategy & Zero-Overlap Ownership
All developers work on dedicated feature branches and open pull requests into `integration/main`. `integration/main` must remain demoable at all times.

| Member | Branch | Owns (Directories) | Deliverables | Must NOT Touch |
| :--- | :--- | :--- | :--- | :--- |
| **M1 — Lead / Integrator** | `integration/main` | App shell, `src/types/**`, `vite.config.ts`, Specs | Repo, specs, contracts, PWA config, stable demo build | Subsystem internals without owner PR |
| **M2 — Canvas Core** | `feature/canvas` | `src/canvas/**` | StrictMode-safe PixiJS/Canvas engine, pan/zoom, sprites, culling, optimistic drag | Yjs store, WebSocket, React textarea |
| **M3 — Collaboration & CRDT** | `feature/collab` | `src/store/**`, `tests/crdt/**` | `Y.Doc` (`gc: false`), nested `Y.Map` + `Y.Text`, UndoManager, conflict detection | Canvas renderer, Relay server, React UI |
| **M4 — Offline & Relay** | `feature/offline` | `src/offline/**`, `server/**`, `src/metrics/**` | `y-indexeddb` lifecycle, Node relay, secondary `y-webrtc`, 500-object benchmark | Canvas internals, Yjs schema |
| **M5 — UI & Demo QA** | `feature/ui-qa` | `src/components/**`, `tests/qa/**`, `demo/**` | Toolbar, HUD, Sync Debugger panel, Conflict badge, Dual-Client Demo | Shared Yjs schema, Canvas engine |

## 2. Invariants & Definition of Done
1. **Single Source of Truth**: Yjs owns durable state. Canvas renders a projection. React manages UI chrome.
2. **Y.Text for Notes**: Content is a `Y.Text` inside each element's nested `Y.Map`. The textarea applies diffs; never replace the entire string.
3. **Soft-Tombstone Deletes**: Deleting sets `deleted: true`. Dependent connectors are marked deleted in the same `ydoc.transact()`.
4. **Isolated Undo**: `Y.UndoManager` tracks only `LOCAL_ORIGIN` (and `AI_ORIGIN`). Remote updates must never be captured in local undo.
5. **Acceptance Test First**: A feature is complete only when its acceptance test passes. Report measured numbers only.
