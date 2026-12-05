# DATA_MODEL.md — Collaborative Canvas 2.0 CRDT Specification

## 1. Top-Level Schema (`ydoc`)

The root `Y.Doc` initializes with **`gc: false`** to retain immutable mutation vectors for conflict analysis, user-isolated undo/redo, and offline state reconstruction.

```typescript
// Shared CRDT collections:
const elements = ydoc.getMap<Y.Map<unknown>>('elements');   // Canvas shapes, notes, connectors, frames
const comments = ydoc.getMap<Y.Map<unknown>>('comments');   // Object-level comment threads and replies
const voting   = ydoc.getMap<Y.Map<unknown>>('voting');     // Live voting sessions and tallies
const activity = ydoc.getArray<ActivityItem>('activity');   // Immutable team activity audit trail
```

---

## 2. Canvas Element Data Model (`elements.get(id)`)

Each canvas element is represented by a nested `Y.Map` inside `elements`:

```typescript
interface CanvasElement {
  id: string;               // Stable unique identifier (e.g. "el_918234_xyza")
  type: 'sticky' | 'rectangle' | 'circle' | 'text' | 'connector' | 'frame' | 'image';
  x: number;                // World-space X coordinate (scalar)
  y: number;                // World-space Y coordinate (scalar)
  width: number;            // World-space width (scalar)
  height: number;           // World-space height (scalar)
  color: string;            // Validated 6-character hex code (#FFE57F, #B9F6CA, etc.)
  text: Y.Text;             // Nested Y.Text for character-by-character concurrent editing!
  zIndex: number;           // Deterministic layering index (tie-broken by element id)
  deleted: boolean;         // Locked soft-tombstone flag for safe offline reconciliation
  
  // Connectors
  fromId?: string;          // Origin node ID
  toId?: string;            // Destination node ID
  connectorStyle?: 'straight' | 'elbow' | 'curved'; // Routing geometry
  arrowStart?: boolean;     // Origin arrowhead
  arrowEnd?: boolean;       // Destination arrowhead
  connectorLabel?: string;  // Midpoint routing annotation

  // Grouping & Layout
  groupId?: string;         // Composite group membership identifier
  rotation?: number;        // Rotation angle in radians
  opacity?: number;         // Alpha transparency (0.0 - 1.0)
  locked?: boolean;         // Position/editing lock flag

  // Rich Media & Presentation
  src?: string;             // Base64 or object URL for images
  title?: string;           // Frame or node title

  // Task Management
  task?: {
    title?: string;
    description?: string;
    assignee?: string;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
    status?: 'backlog' | 'todo' | 'in_progress' | 'review' | 'completed';
    dueDate?: string;
  };

  // Live Voting & Reactions
  reactions?: Record<string, string[]>; // { '👍': ['Alice', 'Bob'], '🚀': ['Charlie'] }
  votes?: Record<string, number>;       // Cumulative voting dots

  // Collision Diagnostics
  conflict?: ConflictRecord; // Populated ephemerally when concurrent scalar collisions occur
}
```

---

## 3. Collaborative Comment Threads (`comments.get(commentId)`)

Comment threads link directly to canvas elements or arbitrary world-space pins:

```typescript
interface CommentItem {
  id: string;               // Thread ID (e.g. "cmt_8271_abc")
  elementId?: string;       // Associated canvas object (optional)
  x?: number;               // World pin coordinate if elementId is undefined
  y?: number;
  author: string;           // Creator name
  text: string;             // Root message content
  createdAt: number;        // Unix epoch timestamp (ms)
  resolved: boolean;        // Resolution state flag
  replies: Y.Array<Y.Map<CommentReply>>; // Nested synchronized reply chain
}

interface CommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}
```

---

## 4. Real-Time Team Voting Sessions (`voting.get(sessionId)`)

Voting sessions orchestrate time-boxed or continuous prioritization:

```typescript
interface VotingSession {
  id: string;               // Session identifier (e.g. "vote_sprint_priorities")
  topic: string;            // "Pick top 3 features for Q4 launch"
  maxVotesPerUser: number;  // Vote allocation limit (e.g. 5 votes per participant)
  active: boolean;          // Open / Concluded flag
  anonymous: boolean;       // Display voter names or hide identities
  candidates: string[];     // List of candidate element IDs or topic titles
  votes: Y.Map<number>;     // Map key format: "<userId>:<candidateId>" -> vote count
}
```

---

## 5. Team Activity Audit Trail (`activity`)

An append-only `Y.Array` recording all major canvas interactions:

```typescript
interface ActivityItem {
  id: string;
  type: 'create' | 'edit' | 'move' | 'delete' | 'comment' | 'vote' | 'task' | 'workflow';
  author: string;
  targetId?: string;
  summary: string;
  timestamp: number;
}
```

---

## 6. Workflow Engine DAG Specification

Visual workflow pipelines execute across standard canvas nodes configured with `WorkflowNodeConfig`:

```typescript
interface WorkflowNodeConfig {
  stepType: 'trigger' | 'action' | 'condition' | 'notification' | 'delay';
  actionEndpoint?: string;   // HTTP endpoint or webhook URL
  method?: 'GET' | 'POST' | 'PUT';
  headers?: Record<string, string>;
  payload?: Record<string, unknown>;
  timeoutMs?: number;
  retryCount?: number;
}

interface DeadLetterItem {
  id: string;
  stepId: string;
  workflowId: string;
  error: string;
  actionPayload: unknown;
  failedAt: number;
  replayed: boolean;
}
```
