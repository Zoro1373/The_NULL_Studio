const Y = require('yjs');
const assert = require('assert');

console.log('================================================================');
console.log('🧪 RUNNING 3-DOC CRDT CONVERGENCE FUZZ TEST (SHUFFLED ORDER)');
console.log('================================================================\n');

// 1. Initialize 3 independent Y.Docs representing 3 concurrent peers
const doc1 = new Y.Doc();
const doc2 = new Y.Doc();
const doc3 = new Y.Doc();

const elements1 = doc1.getMap('elements');
const elements2 = doc2.getMap('elements');
const elements3 = doc3.getMap('elements');

const origin1 = 'peer_1';
const origin2 = 'peer_2';
const origin3 = 'peer_3';

// Helper to apply text diff
function applyTextDiff(ytext, oldText, newText) {
  let prefixLen = 0;
  while (prefixLen < oldText.length && prefixLen < newText.length && oldText[prefixLen] === newText[prefixLen]) {
    prefixLen++;
  }
  let suffixLen = 0;
  while (
    suffixLen < (oldText.length - prefixLen) &&
    suffixLen < (newText.length - prefixLen) &&
    oldText[oldText.length - 1 - suffixLen] === newText[newText.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }
  const deleteCount = oldText.length - prefixLen - suffixLen;
  const insertText = newText.slice(prefixLen, newText.length - suffixLen);
  if (deleteCount > 0) ytext.delete(prefixLen, deleteCount);
  if (insertText.length > 0) ytext.insert(prefixLen, insertText);
}

// Helper to create an element in a document
function createShape(doc, map, id, x, y, color, initialText, origin) {
  doc.transact(() => {
    const shape = new Y.Map();
    shape.set('id', id);
    shape.set('x', x);
    shape.set('y', y);
    shape.set('w', 120);
    shape.set('h', 100);
    shape.set('color', color);
    shape.set('z', 1);
    shape.set('deleted', false);
    const text = new Y.Text();
    text.insert(0, initialText);
    shape.set('text', text);
    map.set(id, shape);
  }, origin);
}

// Step 1: Initial shared shape created by Peer 1
createShape(doc1, elements1, 'shape-alpha', 100, 100, '#FFE57F', 'Base Idea', origin1);

// Capture updates from doc1 to seed doc2 and doc3
const seedUpdate = Y.encodeStateAsUpdate(doc1);
Y.applyUpdate(doc2, seedUpdate);
Y.applyUpdate(doc3, seedUpdate);

// Step 2: Disconnect peers and perform concurrent random operations
console.log('▶ Generating randomized concurrent operations across 3 offline peers...');
const pendingUpdates = [];

// Track update listener for each doc
const capture1 = (u) => pendingUpdates.push({ peer: 1, update: u });
const capture2 = (u) => pendingUpdates.push({ peer: 2, update: u });
const capture3 = (u) => pendingUpdates.push({ peer: 3, update: u });

doc1.on('update', capture1);
doc2.on('update', capture2);
doc3.on('update', capture3);

// Peer 1 operations: moves shape-alpha, appends text, spawns shape-1
doc1.transact(() => {
  const shape = elements1.get('shape-alpha');
  shape.set('x', 250);
  shape.set('y', 180);
  applyTextDiff(shape.get('text'), 'Base Idea', 'Base Idea [P1 Priority]');
}, origin1);
createShape(doc1, elements1, 'shape-peer1-new', 500, 200, '#80D8FF', 'Peer 1 Proposal', origin1);

// Peer 2 operations: edits shape-alpha color, prepends text, creates shape-2
doc2.transact(() => {
  const shape = elements2.get('shape-alpha');
  shape.set('color', '#FF80AB');
  applyTextDiff(shape.get('text'), 'Base Idea', '[URGENT] Base Idea');
}, origin2);
createShape(doc2, elements2, 'shape-peer2-new', 50, 400, '#B9F6CA', 'Peer 2 Research', origin2);

// Peer 3 operations: resizes shape-alpha, changes text, creates shape-3
doc3.transact(() => {
  const shape = elements3.get('shape-alpha');
  shape.set('w', 220);
  shape.set('h', 160);
  applyTextDiff(shape.get('text'), 'Base Idea', 'Base Idea - reviewed');
}, origin3);
createShape(doc3, elements3, 'shape-peer3-new', 700, 600, '#CCFF90', 'Peer 3 Notes', origin3);

doc1.off('update', capture1);
doc2.off('update', capture2);
doc3.off('update', capture3);

console.log(`  Total concurrent update chunks generated: ${pendingUpdates.length}`);

// Step 3: Shuffle all update packets randomly to simulate non-deterministic network arrival
function shuffle(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const shuffledBatch1 = shuffle(pendingUpdates);
const shuffledBatch2 = shuffle(pendingUpdates);
const shuffledBatch3 = shuffle(pendingUpdates);

console.log('▶ Exchanging update packets in randomized, out-of-order batches...');

// Apply shuffled updates to each peer
shuffledBatch1.forEach(({ update }) => Y.applyUpdate(doc1, update));
shuffledBatch2.forEach(({ update }) => Y.applyUpdate(doc2, update));
shuffledBatch3.forEach(({ update }) => Y.applyUpdate(doc3, update));

// Step 4: Verification of 100% Convergence
console.log('▶ Verifying state parity across all 3 documents...');

// Check element keys match
const keys1 = Array.from(elements1.keys()).sort();
const keys2 = Array.from(elements2.keys()).sort();
const keys3 = Array.from(elements3.keys()).sort();

assert.deepStrictEqual(keys1, keys2, 'Keys between Doc 1 and Doc 2 must be identical');
assert.deepStrictEqual(keys2, keys3, 'Keys between Doc 2 and Doc 3 must be identical');
assert.strictEqual(keys1.length, 4, 'All 4 shapes must be present in all docs');

// Check every shape property in detail
for (const key of keys1) {
  const shape1 = elements1.get(key);
  const shape2 = elements2.get(key);
  const shape3 = elements3.get(key);

  assert.strictEqual(shape1.get('id'), shape2.get('id'));
  assert.strictEqual(shape2.get('id'), shape3.get('id'));

  assert.strictEqual(shape1.get('x'), shape2.get('x'));
  assert.strictEqual(shape2.get('x'), shape3.get('x'));

  assert.strictEqual(shape1.get('y'), shape2.get('y'));
  assert.strictEqual(shape2.get('y'), shape3.get('y'));

  assert.strictEqual(shape1.get('w'), shape2.get('w'));
  assert.strictEqual(shape2.get('w'), shape3.get('w'));

  assert.strictEqual(shape1.get('h'), shape2.get('h'));
  assert.strictEqual(shape2.get('h'), shape3.get('h'));

  assert.strictEqual(shape1.get('color'), shape2.get('color'));
  assert.strictEqual(shape2.get('color'), shape3.get('color'));

  const text1 = shape1.get('text').toString();
  const text2 = shape2.get('text').toString();
  const text3 = shape3.get('text').toString();

  assert.strictEqual(text1, text2, `Text for ${key} must converge between Doc 1 & Doc 2`);
  assert.strictEqual(text2, text3, `Text for ${key} must converge between Doc 2 & Doc 3`);
}

// State vector check
const sv1 = Y.encodeStateVector(doc1);
const sv2 = Y.encodeStateVector(doc2);
const sv3 = Y.encodeStateVector(doc3);

assert.deepStrictEqual(sv1, sv2, 'State vector 1 and 2 must match');
assert.deepStrictEqual(sv2, sv3, 'State vector 2 and 3 must match');

console.log(`  ✓ Converged shape-alpha text across all 3 docs: "${elements1.get('shape-alpha').get('text').toString()}"`);
console.log('  ✓ All 4 shapes have identical coordinates, dimensions, colors, and texts.');
console.log('  ✓ State vectors match 100% with zero byte divergence.');
console.log('\n🎉 CONVERGENCE FUZZ TEST PASSED (3/3 DOCS IDENTICAL AFTER RANDOM PACKET SHUFFLE)!');
