const pptxgen = require('pptxgenjs');
const path = require('path');

const pptx = new pptxgen();
pptx.layout = 'LAYOUT_16x9';

// Theme Colors (Slate studio theme)
const BG_DARK = '0a0f1d';
const CARD_BG = '1e293b';
const TEXT_LIGHT = 'f8fafc';
const ACCENT_BLUE = '3b82f6';
const ACCENT_GREEN = '10b981';
const ACCENT_AMBER = 'f59e0b';
const TEXT_MUTED = '94a3b8';

// Slide 1: Title Slide
const slide1 = pptx.addSlide();
slide1.background = { color: BG_DARK };
slide1.addText('Collaborative Canvas', {
  x: 1.0, y: 1.8, w: 11.0, h: 1.0,
  fontSize: 44, bold: true, color: TEXT_LIGHT, fontFace: 'Helvetica'
});
slide1.addText('High-Performance, Offline-First, Multiplayer Visual Board', {
  x: 1.0, y: 2.8, w: 11.0, h: 0.6,
  fontSize: 22, color: ACCENT_BLUE, fontFace: 'Helvetica'
});
slide1.addText('10 teammates edit simultaneously. Two go offline for 5 minutes on the SAME note and SAME layout box.\nOn reconnect, no work vanishes, character diffs merge cleanly, and Undo reverses only your own change.', {
  x: 1.0, y: 3.6, w: 11.0, h: 1.2,
  fontSize: 14, color: TEXT_MUTED, fontFace: 'Helvetica'
});
slide1.addText('Stack: Vite • PixiJS v8 • Yjs (gc: false) • y-indexeddb • y-websocket • y-webrtc • PWA', {
  x: 1.0, y: 5.6, w: 11.0, h: 0.5,
  fontSize: 12, color: ACCENT_GREEN, fontFace: 'Helvetica'
});

// Slide 2: The Core Problem & Solution (SCQA)
const slide2 = pptx.addSlide();
slide2.background = { color: BG_DARK };
slide2.addText('The 5-Minute Offline Collision Challenge', {
  x: 0.8, y: 0.6, w: 11.0, h: 0.8,
  fontSize: 28, bold: true, color: TEXT_LIGHT
});
slide2.addShape(pptx.ShapeType.rect, {
  x: 0.8, y: 1.6, w: 5.5, h: 4.8, fill: { color: CARD_BG }, line: { color: 'ef4444', width: 2 }
});
slide2.addText('Traditional Tools Break Offline', { x: 1.1, y: 1.9, fontSize: 18, bold: true, color: 'f87171' });
slide2.addText([
  { text: '• Clunky Last-Write-Wins: Overwrites teammate notes completely.\n\n', options: { fontSize: 13, color: TEXT_MUTED } },
  { text: '• Cluttered Document Stores: Secondary state duplicates cause desync.\n\n', options: { fontSize: 13, color: TEXT_MUTED } },
  { text: '• Broken Connectors: Deleting an endpoint leaves orphaned or crashing arrows.\n\n', options: { fontSize: 13, color: TEXT_MUTED } },
  { text: '• Global Undo: Pressing Ctrl+Z rolls back another user’s work.', options: { fontSize: 13, color: TEXT_MUTED } }
], { x: 1.1, y: 2.5, w: 4.9, h: 3.6 });

slide2.addShape(pptx.ShapeType.rect, {
  x: 6.8, y: 1.6, w: 5.5, h: 4.8, fill: { color: CARD_BG }, line: { color: ACCENT_GREEN, width: 2 }
});
slide2.addText('Collaborative Canvas Guarantees', { x: 7.1, y: 1.9, fontSize: 18, bold: true, color: ACCENT_GREEN });
slide2.addText([
  { text: '• Y.Text Character Diffing: Offline concurrent typing merges character-by-character.\n\n', options: { fontSize: 13, color: TEXT_LIGHT } },
  { text: '• Single Y.Doc (gc: false): PixiJS v8 purely projects durable Yjs store.\n\n', options: { fontSize: 13, color: TEXT_LIGHT } },
  { text: '• Atomic Soft-Tombstones: Shape & connectors delete in same transaction.\n\n', options: { fontSize: 13, color: TEXT_LIGHT } },
  { text: '• Scoped User Undo: Tracks only LOCAL_ORIGIN; peer work is 100% untouched.', options: { fontSize: 13, color: TEXT_LIGHT } }
], { x: 7.1, y: 2.5, w: 4.9, h: 3.6 });

// Slide 3: Architecture & Invariants
const slide3 = pptx.addSlide();
slide3.background = { color: BG_DARK };
slide3.addText('System Architecture & Unidirectional Data Flow', {
  x: 0.8, y: 0.6, w: 11.0, h: 0.8,
  fontSize: 28, bold: true, color: TEXT_LIGHT
});
const archBoxes = [
  { title: '1. Yjs Core Store', desc: 'Single source of truth with gc: false. Nested Y.Map per element + Y.Text diffs. Y.UndoManager tracks only LOCAL_ORIGIN.', color: ACCENT_BLUE, x: 0.8 },
  { title: '2. PixiJS v8 Engine', desc: '60 FPS hardware-accelerated projection. Viewport culling, cached text metrics, clamped zoom (0.15x-3.0x), minimap radar.', color: ACCENT_GREEN, x: 4.8 },
  { title: '3. Dual Transport & PWA', desc: 'Primary Node relay (port 3000) + secondary y-webrtc toggle + y-indexeddb. PWA shell precached for offline reloads.', color: ACCENT_AMBER, x: 8.8 }
];
archBoxes.forEach(box => {
  slide3.addShape(pptx.ShapeType.rect, {
    x: box.x, y: 1.8, w: 3.6, h: 4.4, fill: { color: CARD_BG }, line: { color: box.color, width: 2 }
  });
  slide3.addText(box.title, { x: box.x + 0.2, y: 2.1, w: 3.2, h: 0.5, fontSize: 16, bold: true, color: box.color });
  slide3.addText(box.desc, { x: box.x + 0.2, y: 2.8, w: 3.2, h: 3.0, fontSize: 13, color: TEXT_MUTED });
});

// Slide 4: Real-World Benchmarks & Load Test Proof
const slide4 = pptx.addSlide();
slide4.background = { color: BG_DARK };
slide4.addText('10-Client Load Test & 500-Object Benchmark', {
  x: 0.8, y: 0.6, w: 11.0, h: 0.8,
  fontSize: 28, bold: true, color: TEXT_LIGHT
});
const metrics = [
  { label: 'Concurrent Operations', val: '321 ops', note: 'Stress tested across 10 peers in 40 rounds' },
  { label: 'Mutation Throughput', val: '560.2 ops/s', note: 'Fast CRDT convergence under 573ms' },
  { label: 'Convergence Parity', val: '100% exact', note: 'Zero desync across all 10 independent Y.Docs' },
  { label: '500 Objects FPS', val: '60 FPS', note: '16.4ms frame time vs 16.7ms budget' }
];
metrics.forEach((m, idx) => {
  const x = 0.8 + (idx % 2) * 5.8;
  const y = 1.8 + Math.floor(idx / 2) * 2.3;
  slide4.addShape(pptx.ShapeType.rect, {
    x, y, w: 5.4, h: 2.0, fill: { color: CARD_BG }, line: { color: ACCENT_BLUE, width: 1.5 }
  });
  slide4.addText(m.label, { x: x + 0.3, y: y + 0.2, fontSize: 13, color: TEXT_MUTED });
  slide4.addText(m.val, { x: x + 0.3, y: y + 0.6, fontSize: 26, bold: true, color: ACCENT_GREEN });
  slide4.addText(m.note, { x: x + 0.3, y: y + 1.4, fontSize: 11, color: TEXT_LIGHT });
});

// Slide 5: Conflict Resolution & Invariants
const slide5 = pptx.addSlide();
slide5.background = { color: BG_DARK };
slide5.addText('Deterministic Conflict Badging & Isolated Undo', {
  x: 0.8, y: 0.6, w: 11.0, h: 0.8,
  fontSize: 28, bold: true, color: TEXT_LIGHT
});
slide5.addShape(pptx.ShapeType.rect, {
  x: 0.8, y: 1.6, w: 11.4, h: 4.8, fill: { color: CARD_BG }, line: { color: ACCENT_AMBER, width: 2 }
});
slide5.addText('Honest Handling of Scalar Collisions (x, y, color)', { x: 1.2, y: 1.9, fontSize: 18, bold: true, color: ACCENT_AMBER });
slide5.addText([
  { text: '1. Deterministic Resolution: ', options: { bold: true, color: TEXT_LIGHT } },
  { text: 'When two users move the same note offline, Yjs deterministically picks a winner. We never falsely claim both coordinates survive.\n\n', options: { color: TEXT_MUTED } },
  { text: '2. Surfaced Conflict Badge: ', options: { bold: true, color: TEXT_LIGHT } },
  { text: 'Collaborative Canvas surfaces a visible badge on the canvas: "⚠️ Conflict: x (Winning: 700 vs Losing: 300)" with a 1-click "Keep other value" action.\n\n', options: { color: TEXT_MUTED } },
  { text: '3. Atomic Connector Deletes: ', options: { bold: true, color: TEXT_LIGHT } },
  { text: 'Deleting a box marks dependent connectors deleted in the same transaction. Ctrl+Z restores both simultaneously.\n\n', options: { color: TEXT_MUTED } },
  { text: '4. Character-Level Text Diffing: ', options: { bold: true, color: TEXT_LIGHT } },
  { text: 'Typing applies character diffs to Y.Text. Two users typing concurrently offline merge without clobbering each other.', options: { color: TEXT_MUTED } }
], { x: 1.2, y: 2.5, w: 10.6, h: 3.6, fontSize: 13 });

// Slide 6: 2-Minute Demo & Next Steps
const slide6 = pptx.addSlide();
slide6.background = { color: BG_DARK };
slide6.addText('2-Minute Judge Walkthrough & Roadmap', {
  x: 0.8, y: 0.6, w: 11.0, h: 0.8,
  fontSize: 28, bold: true, color: TEXT_LIGHT
});
slide6.addShape(pptx.ShapeType.rect, {
  x: 0.8, y: 1.6, w: 5.5, h: 4.8, fill: { color: CARD_BG }, line: { color: ACCENT_BLUE, width: 1.5 }
});
slide6.addText('Demo Script (2 Minutes)', { x: 1.1, y: 1.9, fontSize: 18, bold: true, color: ACCENT_BLUE });
slide6.addText([
  { text: '0:00-0:20: Live Awareness cursors move at 60 FPS in dual view.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '0:20-0:40: Create note & straight connector; recolor & drag.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '0:40-1:00: Spawn 500 objects; show 60 FPS culling telemetry.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '1:00-1:35: Simulate offline; A & B edit same note & same box.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '1:35-1:50: Reconnect; Y.Text merges, Conflict Badge surfaces.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '1:50-2:00: Press Ctrl+Z; A reverts move, B work intact.', options: { fontSize: 12, color: TEXT_LIGHT } }
], { x: 1.1, y: 2.4, w: 4.9, h: 3.8 });

slide6.addShape(pptx.ShapeType.rect, {
  x: 6.8, y: 1.6, w: 5.5, h: 4.8, fill: { color: CARD_BG }, line: { color: ACCENT_GREEN, width: 1.5 }
});
slide6.addText('Honest Limits & Tier C Roadmap', { x: 7.1, y: 1.9, fontSize: 18, bold: true, color: ACCENT_GREEN });
slide6.addText([
  { text: '• Scalar Limit: Deterministic Yjs pick + interactive conflict badge.\n\n', options: { fontSize: 12, color: TEXT_MUTED } },
  { text: '• Semantic Text Limit: Character convergence preserved; human editing required if identical phrase rewritten.\n\n', options: { fontSize: 12, color: TEXT_MUTED } },
  { text: '• Tier C: End-to-End WebCrypto AES-GCM encryption.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '• Tier C: rbush spatial R-tree index for 10,000+ objects.\n\n', options: { fontSize: 12, color: TEXT_LIGHT } },
  { text: '• Tier C: OffscreenCanvas rendering in Web Worker.', options: { fontSize: 12, color: TEXT_LIGHT } }
], { x: 7.1, y: 2.4, w: 4.9, h: 3.8 });

const outputPath = path.join(__dirname, '..', 'pitch_deck.pptx');
pptx.writeFile({ fileName: outputPath }).then(() => {
  console.log('✓ Pitch deck updated:', outputPath);
});
