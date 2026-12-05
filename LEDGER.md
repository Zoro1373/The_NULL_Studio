# LEDGER.md — Feature & UI Control Audit Ledger

| Component / Visible Control | Location | Status | Implementation Details | Verification |
| :--- | :--- | :--- | :--- | :--- |
| **Multi-Selection & Marquee** | Canvas Controller | **REAL** | Rubberband marquee drag, multi-element transform handles, bounding box | `tests/features_test.js` (TC-2) |
| **Sticky Note Tool** | Toolbar (`[data-tool="sticky"]`) | **REAL** | Nested `Y.Map` + nested `Y.Text` diffing | `tests/crdt/acceptance.test.js` (TC-1) |
| **Rectangle & Circle Tools** | Toolbar (`[data-tool="rectangle"]`) | **REAL** | Geometric primitives with stroke & fill in PixiJS | `tests/crdt/acceptance.test.js` (TC-3) |
| **Smart Connectors** | Toolbar (`[data-tool="connector"]`) | **REAL** | Straight, elbow, and curved Bézier paths with arrowheads and labels | `tests/crdt/acceptance.test.js` (TC-5) |
| **8-Point Resize & Rotation** | Canvas Controller | **REAL** | Interactive handles with aspect-ratio lock (`Shift`) and rotation handle | Manual interaction check |
| **Align & Distribute** | Contextual Floating Bar | **REAL** | Align Left, Center, Right, Top, Middle, Bottom; Distribute H/V | `tests/features_test.js` (TC-2) |
| **Grouping / Ungrouping** | Contextual Bar & Shortcuts | **REAL** | `Ctrl+G` / `Ctrl+Shift+G` assigns shared `groupId` in Yjs transaction | `tests/features_test.js` (TC-2) |
| **2D Spatial Grid Index** | `src/canvas/spatialIndex.ts` | **REAL** | Hash-partitioned 250px grid for $O(1)$ viewport culling | `tests/benchmark_scale.js` |
| **AI Assistant Drawer** | Toolbar (`#btnOpenAiDrawer`) | **REAL** | Summarizer, Mind Map, Smart Clustering, Duplicate Detection, Tasks | `src/components/aiDrawer.ts` |
| **DAG Workflow Engine** | `src/workflow/engine.ts` | **REAL** | Topological sort (Kahn's), cycle detection, live vs dry-run, DLQ | `tests/features_test.js` (TC-6) |
| **Workflow UI & DLQ Inbox** | Toolbar (`#btnToggleWorkflow`) | **REAL** | Visual execution monitor, step badges, DLQ replay with backoff | `src/workflowUi.ts` |
| **Object Comments & Replies** | Toolbar (`#btnToggleComments`) | **REAL** | Threaded comments, author badges, timestamps, resolution toggle | `tests/features_test.js` (TC-3) |
| **Emoji Reactions** | Selection Bar & Cards | **REAL** | 👍, ❤️, 😂, 🎯, 🚀, 👀, 🔥 pills with voter lists | `src/store/crdt.ts` |
| **Team Voting System** | Toolbar (`#btnToggleVoting`) | **REAL** | Session creation, vote caps per participant, live leaderboard | `tests/features_test.js` (TC-5) |
| **Task Management Bar** | Toolbar (`#btnToggleTasks`) | **REAL** | Backlog, Todo, In Progress, Review, Completed status; Priority; Assignee | `tests/features_test.js` (TC-4) |
| **Activity Timeline** | Toolbar (`#btnToggleActivity`) | **REAL** | Append-only Y.Array audit trail of all board events | `src/components/collaborationUi.ts`|
| **Template Studio Gallery** | Toolbar (`#btnOpenTemplates`) | **REAL** | 13 business & engineering templates with non-destructive placement | `src/templates/gallery.ts` |
| **Layers Hierarchy Panel** | Toolbar (`#btnToggleLayers`) | **REAL** | Reorder, lock/unlock, hide/show, search elements | `src/components/layersPanel.ts` |
| **Presentation Mode** | Toolbar (`#btnPresentationMode`)| **REAL** | Fullscreen camera framing, slide counters, speaker notes | `src/components/presentationMode.ts`|
| **Vector SVG Export** | Toolbar Export Menu | **REAL** | Standalone scalable vector graphics with typography & paths | `src/utils/exportImport.ts` |
| **Lossless JSON v2 Export** | Toolbar Export Menu | **REAL** | Schema v2 export/import with validation and offset positioning | `src/utils/exportImport.ts` |
| **Task CSV Export** | Toolbar Export Menu | **REAL** | Tabular CSV export formatted for Jira/Linear/Excel | `src/utils/exportImport.ts` |
| **Markdown Export** | Toolbar Export Menu | **REAL** | Formatted markdown document with headings & checklists | `src/utils/exportImport.ts` |
| **Server Durable Persistence**| `server.js` | **REAL** | Append-only `.bin` journal with periodic snapshot compaction | `./data/backups/` |
| **Server Token RBAC** | `server.js` | **REAL** | Query parameter verification; drops edit packets for viewers | `server.js` |
