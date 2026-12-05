# PROJECT_SPEC.md — Collaborative Canvas 2.0 Specification

## 1. Product Mission & Executive Vision

**Collaborative Canvas 2.0** is an enterprise-grade, offline-first, real-time multiplayer workspace combining:
1. **Low-Latency Multiplayer Canvas**: Sub-50ms synchronization across up to 10 simultaneous teammates using Yjs CRDTs.
2. **AI Canvas Intelligence**: Board summarization, automated mind mapping, semantic clustering, duplicate detection, and action item extraction.
3. **Visual Workflow Automation**: True DAG execution with Kahn's topological sort, cycle detection, dry-run simulation, live HTTP execution, and a persistent Dead-Letter Queue (DLQ).
4. **Professional Diagramming & Whiteboard**: Multi-selection, 8-point resize handles, rotation, grouping, straight/elbow/curved connectors with arrowheads, snap-to-grid, and smart alignment guides.
5. **Team Project Management**: Object-level threaded comments, emoji reactions, real-time voting sessions, task conversions (Kanban status, priority, assignees), and an audit timeline.
6. **Scalability & Performance**: 2D Spatial Grid indexing maintaining 60 FPS viewport queries (<0.1ms) across 10,000+ canvas objects.
7. **Production Security & Reliability**: Server-side token RBAC, append-only binary journal persistence with snapshot compaction, and PWA offline support.

---

## 2. Core Invariants & Architectural Rules

- **Single Source of Truth**: Yjs owns durable board state. PixiJS and Canvas 2D render an ephemeral projection. React/HTML manage user controls and text overlays.
- **Character-Level Text Merging**: Sticky notes and text boxes store text in nested `Y.Text` instances. Keystrokes are diffed via common prefix/suffix slices.
- **Deterministic Scalar Conflict Handling**: Scalar collisions (`x, y, width, height, color`) resolve deterministically; collisions surface an interactive **Conflict Badge** allowing one-click value restoration.
- **Soft-Tombstone Deletion**: Deletion sets `deleted = true`. Deleting an element automatically marks connected edges deleted in the same transaction.
- **User-Isolated Undo**: `Y.UndoManager` scopes exclusively to `LOCAL_ORIGIN`, ensuring `Ctrl+Z` reverses only the user's immediate operations without touching peer work.
- **Zero Data Loss Server Persistence**: The Node.js server maintains an append-only `.bin` journal with automated snapshot compaction in `./data/backups/`.

---

## 3. Feature Breakdown & Implementation Matrix

### 3.1 AI-Powered Canvas Intelligence
- [x] **AI Board Summarizer**: Analyzes full canvas or selected regions to produce executive summaries, key decisions, action items, risks, and next steps with Markdown export.
- [x] **AI Mind Map Generator**: Builds structured hierarchical mind maps with radial positioning and auto-connectors from natural language topics.
- [x] **Smart Clustering**: Semantic grouping of sticky notes using token overlap and distance algorithms with automatic color-coding.
- [x] **AI Duplicate Detection**: Compares notes, calculates similarity percentages, and suggests merge actions without destructive data loss.
- [x] **AI Action Item Extraction**: Automatically identifies tasks, assignees, deadlines, and priorities from board brainstorming notes.

### 3.2 Visual Workflow Automation & DAG Engine
- [x] **DAG Topological Execution**: Executes workflow nodes in mathematically verified topological order via Kahn's algorithm.
- [x] **Cycle Detection**: Detects and halts execution on circular dependencies with clear visual diagnostic errors.
- [x] **Live vs Dry-Run Simulation**: Dry-run validates payloads and step transitions; live run dispatches real HTTP/webhook calls through server proxy.
- [x] **Persistent Dead-Letter Queue (DLQ)**: Captures step failures with error stack traces and input payloads; supports 1-click replay with exponential backoff.
- [x] **Workflow Natural Language Builder**: Generates multi-step workflows with preview-and-confirm placement.

### 3.3 Advanced Multiplayer Collaboration
- [x] **Object-Level Comment Threads**: Threaded replies, author attribution, timestamps, and resolution toggles.
- [x] **Emoji Reactions**: Quick reaction bar (👍, ❤️, 😂, 🎯, 🚀, 👀, 🔥) with participant badges.
- [x] **Real-Time Voting System**: Session creation, vote caps per participant, live leaderboards, and winner highlights.
- [x] **Task Assignment**: Converts sticky notes into tasks with status (Backlog, Todo, In Progress, Review, Completed), priority, and assignee.
- [x] **Activity Timeline**: Filterable event stream tracking creations, edits, comments, and votes.
- [x] **Awareness Presence**: Real-time multi-user cursor tracking with personalized color badges.

### 3.4 Professional Diagramming & Canvas Capabilities
- [x] **Multi-Selection & Marquee**: Drag-to-select multiple objects, bounding box manipulation, batch movement.
- [x] **Advanced Connectors**: Straight, elbow (orthogonal), and curved Bézier connectors with bidirectional arrowheads and annotations.
- [x] **Smart Alignment Guides**: Dynamic cyan alignment guidelines during drag gestures.
- [x] **Object Transformation**: 8-point resize handles, aspect-ratio lock, and rotation handle.
- [x] **Layers & Hierarchy Panel**: Layer ordering, visibility toggling, locking, and element search.
- [x] **Template Studio Gallery**: 13 pre-built templates (Brainstorming, SWOT, Business Model, Kanban, User Journey, Architecture, etc.).
- [x] **Presentation Mode**: Fullscreen presentation player with camera zoom framing, slide navigation, and speaker notes.

### 3.5 Export & Data Portability
- [x] **Vector SVG Export**: Clean, scalable vector output with embedded styling.
- [x] **Lossless Schema v2 JSON**: Full board export and import with schema validation.
- [x] **Task CSV Export**: Tabular export formatted for Jira, Linear, or Excel.
- [x] **Markdown Export**: Structured text outline of board contents.
- [x] **High-Res PNG Export**: Ephemeral raster rendering export.
