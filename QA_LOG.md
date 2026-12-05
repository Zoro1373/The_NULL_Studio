# QA_LOG.md — Quality Assurance & Test Verification Matrix

**Build Version**: `2.0.0` | **Build Hash**: Production Vite Bundle (`dist/assets/index-Cg-zjXob.js`)  
**Platform**: Windows 11 / Node.js v24.20 / Chrome 134  
**Summary**: 7/7 CRDT Tests Passed | 6/6 Feature Tests Passed | 10-Client Concurrency Load Test Passed | 10,000-Object Scale Benchmark Verified

---

## 1. Automated CRDT Acceptance Test Suite (`tests/crdt/acceptance.test.js`)

| Test ID | Category | Steps & Verification | Expected Result | Actual Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-CRDT-01** | Character-Level Text Merge | Doc A prepends "FAST ", Doc B appends " is awesome" offline; reconnect | Both insertions merged character-by-character in `Y.Text` | Converged: "FAST Original note is awesome" | **PASS** (11ms) |
| **TC-CRDT-02** | Scalar Collision Resolution | Both docs update `x` to (300 vs 700) offline; reconnect | Deterministic winner + ConflictRecord generated | Winner: 300, Loser: 700, ConflictRecord produced | **PASS** (7ms) |
| **TC-CRDT-03** | Independent Concurrent Edits | Doc 1 moves `(x, y)` to (555, 777), Doc 2 edits text offline; reconnect | Both position and text survive concurrently | Position: (555, 777), Text updated cleanly | **PASS** (5ms) |
| **TC-CRDT-04** | User-Isolated Undo | User A moves box, User B edits text; User A presses Ctrl+Z | Only User A's move reverts; User B text remains intact | Position reverted; text untouched | **PASS** (8ms) |
| **TC-CRDT-05** | Atomic Soft-Tombstone Cleanup | Delete endpoint node with connected connector; Ctrl+Z | Connector marked `deleted: true` in same transaction; undo restores both | Endpoint & connector deleted, then restored | **PASS** (6ms) |
| **TC-CRDT-06** | Soft Tombstone Resilience | Client A deletes node; Client B moves node offline; reconnect | Soft tombstone preserves `deleted: true` without crashing | Node stays deleted, coordinates safely update | **PASS** (4ms) |
| **TC-CRDT-07** | Offline Creation Independence | Client A and B both create distinct elements offline; reconnect | Both elements preserved in converged map | Both elements present, `map.size === 2` | **PASS** (4ms) |

---

## 2. Feature & Integration Test Suite (`tests/features_test.js`)

| Test ID | Feature Category | Verification Steps | Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-FEAT-01** | 2D Spatial Grid | Query bounding boxes `[0,0,300,300]` and `[0,0,3000,3000]` across spread items | Viewport culls distant items; returns only visible items | **PASS** |
| **TC-FEAT-02** | Multi-Element Ops | Align top across 3 items (`y = 80`), assign group ID | Coordinates aligned to min(y) and grouped in Yjs transaction | **PASS** |
| **TC-FEAT-03** | Threaded Comments | Create comment thread, post reply from Bob, resolve thread | Replies array nested correctly; resolved flag updated | **PASS** |
| **TC-FEAT-04** | Task Serialization | Assign task data (assignee, priority, status); transition to completed | Metadata serialized reliably in nested map | **PASS** |
| **TC-FEAT-05** | Live Voting System | Create session, cast votes for PostgreSQL and SQLite, conclude session | Tallies match votes (5 vs 1 vs 0); active set to false | **PASS** |
| **TC-FEAT-06** | DAG & DLQ Replay | Topological sort on valid DAG vs cycle detection; record failure and replay | Cycle throws error; DLQ records failure; replay succeeds | **PASS** |

---

## 3. Scale Benchmark Summary (`tests/benchmark_scale.js`)

| Object Count | Insertion & CRDT Transaction | Viewport Query (2D Spatial Grid) | Frame Budget Margin (<16.7ms) | Update Binary Size |
| :--- | :--- | :--- | :--- | :--- |
| **500** | 15 ms (33,333 ops/sec) | 0.217 ms | 98.7% Headroom | 104.8 KB |
| **1,000** | 19 ms (52,632 ops/sec) | 0.052 ms | 99.7% Headroom | 211.5 KB |
| **5,000** | 75 ms (66,667 ops/sec) | 0.058 ms | 99.6% Headroom | 1,106.6 KB |
| **10,000** | 119 ms (84,034 ops/sec) | **0.074 ms** | **99.5% Headroom** | 2,129.9 KB |

---

## 4. Headless 10-Client Concurrency Load Test (`tests/load_test.js`)

- **Concurrent Peers**: 10 distinct Y.Doc instances
- **Operations Executed**: 321 mutations across 40 concurrency rounds
- **Network Update Packets Exchanged**: 1,122 updates
- **Document Parity**: 100% (All 10 peers arrived at identical state vectors)
- **Crashes / Detached Map Errors**: 0
