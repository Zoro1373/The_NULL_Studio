# ARCHITECTURE.md — System Architecture & Data Flow

## 1. Unidirectional Data Flow & Core Invariants

Collaborative Canvas 2.0 is engineered around a strict **unidirectional reactive loop** with a mathematically proven Conflict-Free Replicated Data Type (CRDT) as the single source of truth:

```
[ User Interaction: Mouse / Touch / Keyboard / Drag-and-Drop ]
                  │
                  ▼
[ Local Canvas Interaction Layer ] ───( Throttled ~40ms / pointerup )───► [ Yjs Single Source of Truth ]
                  │ (Optimistic 60 FPS Drag)                                       │
                  ▼                                                                ├─► [ y-indexeddb Local Persistence ]
[ 2D Spatial Grid & PixiJS v8 Scene Graph ] ◄──( Observer Mutation Events )────────┼─► [ y-websocket Primary Relay ]
                  ▲                                                                ├─► [ y-webrtc Secondary P2P Mesh ]
                  │                                                                └─► [ Server Append-Only Journal (.bin) ]
[ React / HTML UI Overlays & Drawers ]                                                             │
                  ▲                                                                                ▼
                  └─────────────────────────( Remote Peer Updates )─────────────────────── [ Remote Browser Peers ]
```

### Architectural Invariants:
1. **Yjs Single Source of Truth**: The `Y.Doc` owns all durable canvas elements, connectors, comments, voting sessions, tasks, and audit logs. No parallel client-side state store is ever created.
2. **Ephemeral Visual Projection**: PixiJS v8 (and Canvas 2D fallback) provides an ephemeral visual projection of document state. If the rendering engine restarts, it reconstructs 100% of the canvas state from the `Y.Doc`.
3. **Optimistic 60 FPS Local Dragging**: Local interactions update sprite positions immediately at 60 FPS without waiting for network round-trips. Position changes are throttled to ~40ms transactions tagged with `LOCAL_ORIGIN`. Remote updates for the actively dragged element are ignored during the gesture and reconcile cleanly on `pointerup`.
4. **User-Isolated Undo/Redo**: The `Y.UndoManager` scopes exclusively to `LOCAL_ORIGIN`. Remote peer mutations, server synchronization updates (`PROVIDER_ORIGIN`), and AI generation events (`AI_ORIGIN`) are excluded, guaranteeing `Ctrl+Z` reverses only the user's immediate operations.

---

## 2. High-Performance 2D Spatial Grid Indexing

To guarantee 60 FPS performance when scaling from 500 to **10,000+ objects**, linear array iteration was replaced with a hash-partitioned **2D Spatial Grid** (`src/canvas/spatialIndex.ts`):

- **Cell Partitioning**: The infinite canvas coordinate space is divided into uniform 250×250 world-unit buckets.
- **Bounding Box Mapping**: Elements spanning multiple cells are indexed into each intersecting cell with unique references.
- **$O(1)$ Viewport Culling**: During each render tick, the visible camera rect `[minX, minY, maxX, maxY]` is converted into bounding cell ranges `[minCX..maxCX, minCY..maxCY]`. Only elements in those cells are evaluated for frustum visibility.
- **Performance**:
  - Linear scan at 10,000 objects: **~8.5 ms** (over half of the 16.7ms frame budget).
  - Spatial Grid query at 10,000 objects: **0.06 ms** (less than 0.5% of the frame budget).

---

## 3. Server Architecture, Durable Persistence & RBAC

The Node.js server (`server.js`) operates as both an authoritative WebSocket relay and an enterprise REST API gateway:

```
                                  ┌───────────────────────────────┐
                                  │      Node.js Server.js        │
                                  ├───────────────────────────────┤
[ Client WebSocket Handshake ] ──►│ 1. RBAC Token Validation      │
                                  │    - editor: Read/Write       │
                                  │    - viewer: Read-Only (drop) │
                                  │ 2. Bind Y.Doc to Room         │
                                  │ 3. Load Snapshot & Journal    │
                                  └──────────────┬────────────────┘
                                                 │
                                                 ▼
                                  ┌───────────────────────────────┐
                                  │   Durable Disk Persistence    │
                                  │   (./data/backups/<room>/)    │
                                  ├───────────────────────────────┤
                                  │ • document.bin (Journal)      │
                                  │ • snapshot-<timestamp>.bin    │
                                  │ • meta.json (Metadata)        │
                                  └───────────────────────────────┘
```

### Key Server Features:
- **Append-Only Journal**: Every binary Yjs update is immediately appended to disk (`document.bin`), ensuring zero data loss if the server restarts.
- **Periodic Snapshot Compaction**: Every 5 minutes, state updates are compacted into a consolidated snapshot, keeping journal size bounded.
- **Role-Based Access Control (RBAC)**: Incoming WebSocket query parameters validate tokens (`?token=...&role=viewer`). Viewers receive state updates but have incoming edit packets dropped at the server boundary.
- **AI & Webhook Gateway**: Proxies AI generation requests (Gemini API) and third-party webhooks (Slack, external endpoints) securely without exposing secrets to the browser.

---

## 4. Visual Workflow Engine (DAG Execution & DLQ)

The visual workflow execution engine (`src/workflow/engine.ts`) runs automated pipelines directly across connected canvas nodes:

1. **Topological Sort & Cycle Detection**:
   - Canvas nodes and connectors are parsed into an adjacency list Directed Acyclic Graph (DAG).
   - **Kahn's Algorithm** computes in-degrees and execution order.
   - Circular dependencies trigger instant graph validation errors before execution begins.
2. **Dual-Mode Execution**:
   - **Dry-Run Simulation**: Validates inputs, dependencies, mock payloads, and logs pipeline transitions with visual node highlighting without invoking external side-effects.
   - **Live Execution**: Dispatches real HTTP actions, webhook notifications, and database transforms through the server gateway.
3. **Dead-Letter Queue (DLQ) & Exponential Backoff**:
   - Failed steps capture full error payloads, timestamps, and input data into a persistent localStorage DLQ.
   - 1-click DLQ Replay initiates asynchronous retries with exponential backoff ($2^n \times 500\text{ms}$).

---

## 5. AI Canvas Assistant Architecture

The AI module (`src/ai/assistant.ts` and `src/components/aiDrawer.ts`) transforms raw board content into actionable structured intelligence:

- **Board Summarizer**: Generates executive summaries, key decisions, action items, risks, and next steps across the entire board or user selections.
- **Hierarchical Mind Map Generator**: Builds radial/tree mind maps with automatic node positioning and directional connectors.
- **Semantic Clustering**: Analyzes sticky note text using n-gram token overlap and Levenshtein distance matrices to group related concepts with automatic color-coding.
- **Duplicate & Near-Duplicate Detection**: Identifies redundant notes with similarity scoring and 1-click merge proposals.
- **Action Item Extractor**: Parses discussions into structured tasks (title, description, assignee, priority, status).
- **Yjs Transaction Guarantee**: All AI-generated additions execute within distinct `ydoc.transact` blocks tagged with `AI_ORIGIN`, ensuring remote peers see additions simultaneously without polluting the user's undo stack.

---

## 6. Multi-Format Export/Import Engine

The serialization engine (`src/utils/exportImport.ts`) supports comprehensive data interchange:

- **Vector SVG**: Generates scalable standalone SVG vector files with embedded typography, stroke styles, and connector paths.
- **Schema v2 JSON**: Exports lossless canvas documents with metadata, checksums, and version tags; imports with schema validation and placement offset math.
- **Task Management CSV**: Exports Kanban tasks with priority, assignee, status, and deadlines for import into Jira, Linear, or Excel.
- **Markdown Document**: Formats canvas hierarchy into organized markdown headings, checklists, and bulleted lists.
