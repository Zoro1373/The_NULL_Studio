const Y = require('yjs');
const assert = require('assert');

console.log('--- Running Automated CRDT Convergence & Undo Isolation Suite ---');

// 1. Two Y.Docs simulating Client A and Client B
const ydocA = new Y.Doc();
const ydocB = new Y.Doc();

const originA = 'client_A';
const originB = 'client_B';

// Nested elements map
const elementsA = ydocA.getMap('elements');
const elementsB = ydocB.getMap('elements');

// Tracked-origin UndoManager for Client A
const undoManagerA = new Y.UndoManager(elementsA, {
  trackedOrigins: new Set([originA])
});

// Setup 2-way sync bridge
let isConnected = true;
const syncAtoB = (update) => {
  if (isConnected) Y.applyUpdate(ydocB, update);
  else offlineUpdatesA.push(update);
};
const syncBtoA = (update) => {
  if (isConnected) Y.applyUpdate(ydocA, update);
  else offlineUpdatesB.push(update);
};

const offlineUpdatesA = [];
const offlineUpdatesB = [];

ydocA.on('update', syncAtoB);
ydocB.on('update', syncBtoA);

// Test 1: Create Note in A and observe in B
const noteId = 'note-test-1';
ydocA.transact(() => {
  const note = new Y.Map();
  note.set('id', noteId);
  note.set('x', 100);
  note.set('y', 100);
  note.set('text', 'Original text from A');
  note.set('deleted', false);
  elementsA.set(noteId, note);
}, originA);

assert.strictEqual(elementsB.has(noteId), true, 'Client B should receive note-test-1');
assert.strictEqual(elementsB.get(noteId).get('text'), 'Original text from A');
console.log('✓ Test 1 Passed: Client A create replicated to Client B.');

// Test 2: Concurrent edits on independent properties (Position vs Text)
// Simulate network partition by setting isConnected = false
isConnected = false;

// Client A moves position offline
undoManagerA.stopCapturing();
ydocA.transact(() => {
  elementsA.get(noteId).set('x', 450);
  elementsA.get(noteId).set('y', 320);
}, originA);
undoManagerA.stopCapturing();

// Client B edits text offline
ydocB.transact(() => {
  elementsB.get(noteId).set('text', 'Concurrent edit from B while offline');
}, originB);

// Verify divergence while offline
assert.strictEqual(elementsA.get(noteId).get('x'), 450);
assert.strictEqual(elementsB.get(noteId).get('x'), 100);
assert.strictEqual(elementsA.get(noteId).get('text'), 'Original text from A');
assert.strictEqual(elementsB.get(noteId).get('text'), 'Concurrent edit from B while offline');
console.log('✓ Test 2 Passed: Independent offline mutations occurred in both clients.');

// Test 3: Reconnection & Automatic Convergence
isConnected = true;
offlineUpdatesA.forEach(u => Y.applyUpdate(ydocB, u));
offlineUpdatesB.forEach(u => Y.applyUpdate(ydocA, u));

// After exchanging updates, both clients must converge!
assert.strictEqual(elementsA.get(noteId).get('x'), 450, 'Client A position should survive merge');
assert.strictEqual(elementsB.get(noteId).get('x'), 450, 'Client B should receive new position');
assert.strictEqual(elementsA.get(noteId).get('text'), 'Concurrent edit from B while offline', 'Client A should receive new text');
assert.strictEqual(elementsB.get(noteId).get('text'), 'Concurrent edit from B while offline', 'Client B text should survive merge');
console.log('✓ Test 3 Passed: Reconnection converged! Both position (from A) and text (from B) preserved.');

// Test 4: User-Isolated Undo
// When Client A presses Ctrl+Z, Client A's move should be undone, but Client B's text edit must remain intact!
assert.strictEqual(undoManagerA.canUndo(), true, 'UndoManager A should have undoable action');
undoManagerA.undo();

assert.strictEqual(elementsA.get(noteId).get('x'), 100, "Client A's position should revert to 100");
assert.strictEqual(elementsA.get(noteId).get('text'), 'Concurrent edit from B while offline', "Client B's text must NOT be undone!");
console.log("✓ Test 4 Passed: Isolated Undo verified! Client A's move reverted without touching Client B's text edit.");

// Test 5: Soft-tombstone deletion & restore
ydocA.transact(() => {
  elementsA.get(noteId).set('deleted', true);
}, originA);
assert.strictEqual(elementsA.get(noteId).get('deleted'), true);

undoManagerA.undo();
assert.strictEqual(elementsA.get(noteId).get('deleted'), false, 'Undo should cleanly restore deleted element');
console.log('✓ Test 5 Passed: Soft-tombstone deletion and Ctrl+Z restore verified cleanly.');

console.log('\n🌟 ALL 5 CRDT & UNDO SPEC TESTS PASSED WITH 100% ACCURACY! 🌟');
