const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const Y = require('yjs');
const encoding = require('lib0/dist/encoding.cjs');
const syncProtocol = require('y-protocols/dist/sync.cjs');
const awarenessProtocol = require('y-protocols/dist/awareness.cjs');
const { server, issueRoomToken, verifyRoomToken } = require('../server');

function httpRequest(port, method, reqPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    const reqHeaders = { ...headers };
    if (payload !== null && reqHeaders['Content-Length'] === undefined) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: reqHeaders
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

function extractCookie(setCookieHeader) {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  for (const c of arr) {
    if (c.startsWith('ns_session=')) {
      return c.split(';')[0];
    }
  }
  return '';
}

function openWs(port, wsPath, cookie = '') {
  return new Promise((resolve) => {
    const headers = cookie ? { Cookie: cookie } : {};
    const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`, { headers });
    let settled = false;
    ws.on('open', () => {
      if (!settled) {
        settled = true;
        resolve({ opened: true, ws });
      }
    });
    ws.on('close', (code, reason) => {
      if (!settled) {
        settled = true;
        resolve({ opened: false, code, reason: reason.toString() });
      }
    });
    ws.on('error', () => {
      if (!settled) {
        settled = true;
        resolve({ opened: false, code: 1006, reason: 'error' });
      }
    });
  });
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  console.log(`\n🔒 Running Security Verification Suite on 127.0.0.1:${port}\n`);

  const createdRooms = [];

  try {
    // 1. Security Headers & Static File Leakage Check
    console.log('▶ TEST 1: Security Headers & Path/Source Leakage Protection');
    const health = await httpRequest(port, 'GET', '/api/health');
    assert.strictEqual(health.status, 200);
    assert(health.headers['content-security-policy'], 'CSP header missing');
    assert(!health.headers['content-security-policy'].includes("script-src 'self' 'unsafe-inline'"), 'CSP script-src must not allow unsafe-inline');
    assert.strictEqual(health.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(health.headers['x-frame-options'], 'SAMEORIGIN');
    assert.strictEqual(health.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.strictEqual(health.headers['cross-origin-opener-policy'], 'same-origin');
    assert.notStrictEqual(health.headers['access-control-allow-origin'], '*');

    for (const sensitivePath of ['/server.js', '/package.json', '/.env', '/data/rooms.json', '/../server.js']) {
      const leak = await httpRequest(port, 'GET', sensitivePath);
      assert(leak.status === 404 || leak.status === 400 || leak.status === 403, `Sensitive path leaked: ${sensitivePath} -> ${leak.status}`);
    }
    console.log('  ✓ Security headers enforced and sensitive server files blocked.\n');

    // 2. Authentication, Session Fixation Rotation, Logout Revocation & CSRF
    console.log('▶ TEST 2: Session Auth, Rotation, Logout Revocation & CSRF');
    const unauthRooms = await httpRequest(port, 'GET', '/api/rooms');
    assert.strictEqual(unauthRooms.status, 401);

    const sessA1 = await httpRequest(port, 'GET', '/api/auth/session');
    assert.strictEqual(sessA1.status, 200);
    const cookieA1 = extractCookie(sessA1.headers['set-cookie']);
    assert(cookieA1.startsWith('ns_session='), 'HttpOnly session cookie missing');
    assert(sessA1.headers['set-cookie'].join(';').includes('HttpOnly'));
    const csrfA1 = sessA1.json.csrfToken;

    // CSRF missing -> 403
    const noCsrf = await httpRequest(port, 'POST', '/api/rooms', {
      headers: { Cookie: cookieA1, 'Content-Type': 'application/json' },
      body: { roomId: 'sec-test-nocsrf', name: 'Blocked' }
    });
    assert.strictEqual(noCsrf.status, 403);

    // Disallowed Origin -> 403
    const badOrigin = await httpRequest(port, 'POST', '/api/rooms', {
      headers: {
        Cookie: cookieA1,
        'X-CSRF-Token': csrfA1,
        Origin: 'https://evil-attacker.example',
        'Content-Type': 'application/json'
      },
      body: { roomId: 'sec-test-origin', name: 'Blocked' }
    });
    assert.strictEqual(badOrigin.status, 403);

    // Session rotation (session fixation protection) revokes old session token
    const rotated = await httpRequest(port, 'POST', '/api/auth/session', {
      headers: { Cookie: cookieA1, 'X-CSRF-Token': csrfA1, 'Content-Type': 'application/json' },
      body: { displayName: 'AliceOwner' }
    });
    assert.strictEqual(rotated.status, 200);
    const cookieA = extractCookie(rotated.headers['set-cookie']);
    const csrfA = rotated.json.csrfToken;
    assert.notStrictEqual(cookieA, cookieA1);

    // Old rotated-out cookie must be rejected
    const staleRes = await httpRequest(port, 'GET', '/api/rooms', { headers: { Cookie: cookieA1 } });
    assert.strictEqual(staleRes.status, 401);

    // Tampered cookie must be rejected
    const tamperedCookie = cookieA.slice(0, -4) + 'AAAA';
    const tamperedRes = await httpRequest(port, 'GET', '/api/rooms', { headers: { Cookie: tamperedCookie } });
    assert.strictEqual(tamperedRes.status, 401);

    // Create User B session + test logout revocation
    const sessB0 = await httpRequest(port, 'GET', '/api/auth/session');
    const cookieB0 = extractCookie(sessB0.headers['set-cookie']);
    const csrfB0 = sessB0.json.csrfToken;
    const logoutRes = await httpRequest(port, 'POST', '/api/auth/logout', {
      headers: { Cookie: cookieB0, 'X-CSRF-Token': csrfB0 }
    });
    assert.strictEqual(logoutRes.status, 200);
    const afterLogout = await httpRequest(port, 'GET', '/api/rooms', { headers: { Cookie: cookieB0 } });
    assert.strictEqual(afterLogout.status, 401);

    // Fresh User B session
    const sessB = await httpRequest(port, 'GET', '/api/auth/session');
    const cookieB = extractCookie(sessB.headers['set-cookie']);
    const csrfB = sessB.json.csrfToken;
    console.log('  ✓ Auth, session rotation, revocation, tampered tokens, and CSRF verified.\n');

    // 3. RBAC & IDOR Protection on Rooms & Backups
    console.log('▶ TEST 3: RBAC & IDOR Prevention (Private Room, Overwrite, Delete, Member Mgmt)');
    const roomId = `sec-priv-${Date.now()}`;
    createdRooms.push(`board-v1-${roomId}`);
    const createRoom = await httpRequest(port, 'POST', '/api/rooms', {
      headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA, 'Content-Type': 'application/json' },
      body: { roomId, name: 'Private Design Room', visibility: 'private' }
    });
    assert.strictEqual(createRoom.status, 201);

    // User B cannot see Alice's private room
    const listB = await httpRequest(port, 'GET', '/api/rooms', { headers: { Cookie: cookieB } });
    assert.strictEqual(listB.status, 200);
    assert(!listB.json.rooms[`board-v1-${roomId}`], 'User B must not see User A private room');

    // User B cannot overwrite or delete Alice's room or restore backup
    const hijackB = await httpRequest(port, 'POST', '/api/rooms', {
      headers: { Cookie: cookieB, 'X-CSRF-Token': csrfB, 'Content-Type': 'application/json' },
      body: { roomId, name: 'Hijacked' }
    });
    assert.strictEqual(hijackB.status, 403);

    const delB = await httpRequest(port, 'DELETE', `/api/rooms/${roomId}`, {
      headers: { Cookie: cookieB, 'X-CSRF-Token': csrfB }
    });
    assert.strictEqual(delB.status, 403);

    const backupB = await httpRequest(port, 'GET', `/api/rooms/board-v1-${roomId}/backup`, {
      headers: { Cookie: cookieB }
    });
    assert.strictEqual(backupB.status, 403);

    // Signed share links
    const linksA = await httpRequest(port, 'GET', `/api/rooms/board-v1-${roomId}/share-links`, {
      headers: { Cookie: cookieA }
    });
    assert.strictEqual(linksA.status, 200);
    assert(linksA.json.editorToken);
    assert(linksA.json.viewerToken);

    // User B with viewer token cannot mint an editor token
    const linksBViewer = await httpRequest(
      port,
      'GET',
      `/api/rooms/board-v1-${roomId}/share-links?token=${encodeURIComponent(linksA.json.viewerToken)}`,
      { headers: { Cookie: cookieB } }
    );
    assert.strictEqual(linksBViewer.status, 200);
    assert.strictEqual(linksBViewer.json.editorToken, null);
    console.log('  ✓ RBAC & IDOR protections verified across room create, list, delete, backup, and share links.\n');

    // 4. WebSocket Security: Unauthorized Private Room, Cross-Room Token, Viewer Mutation Blocking & Malformed Frames
    console.log('▶ TEST 4: WebSocket Auth, Cross-Room Isolation, Viewer Mutation Drop & Schema Validation');
    // Unauthenticated / non-member WS to private room -> rejected before upgrade
    const wsUnauth = await openWs(port, `/board-v1-${roomId}?role=editor`, cookieB);
    assert.strictEqual(wsUnauth.opened, false);

    // Cross-room token reuse -> rejected before upgrade
    const otherRoom = `board-v1-other-${Date.now()}`;
    const wsCrossRoom = await openWs(
      port,
      `/${otherRoom}?token=${encodeURIComponent(linksA.json.editorToken)}`,
      cookieB
    );
    assert.strictEqual(wsCrossRoom.opened, false);

    // Expired or tampered room token -> rejected
    const badCap = issueRoomToken(`board-v1-${roomId}`, 'editor', 'test');
    const tamperedCap = badCap.slice(0, -3) + 'ZZZ';
    const wsTamperedCap = await openWs(
      port,
      `/board-v1-${roomId}?token=${encodeURIComponent(tamperedCap)}`,
      cookieB
    );
    assert.strictEqual(wsTamperedCap.opened, false);

    // Viewer tries to pass ?role=editor WITH viewerToken -> downgraded to viewer and mutations dropped!
    const wsOwner = await openWs(port, `/board-v1-${roomId}?role=editor`, cookieA);
    assert.strictEqual(wsOwner.opened, true);

    const wsViewer = await openWs(
      port,
      `/board-v1-${roomId}?role=editor&token=${encodeURIComponent(linksA.json.viewerToken)}`,
      cookieB
    );
    assert.strictEqual(wsViewer.opened, true);

    // Owner creates an element
    const docOwner = new Y.Doc();
    docOwner.getMap('elements').set('el_legit', new Y.Map([['text', 'Owner Element']]));
    const ownerUpdate = Y.encodeStateAsUpdate(docOwner);
    const encOwner = encoding.createEncoder();
    encoding.writeVarUint(encOwner, 0);
    syncProtocol.writeUpdate(encOwner, ownerUpdate);
    wsOwner.ws.send(encoding.toUint8Array(encOwner));

    // Viewer tries to inject a Yjs update (offline replay / direct WS mutation)
    const docViewer = new Y.Doc();
    docViewer.getMap('elements').set('el_malicious', new Y.Map([['text', 'Viewer Tamper']]));
    const viewerUpdate = Y.encodeStateAsUpdate(docViewer);
    const encViewer = encoding.createEncoder();
    encoding.writeVarUint(encViewer, 0);
    syncProtocol.writeUpdate(encViewer, viewerUpdate);
    wsViewer.ws.send(encoding.toUint8Array(encViewer));

    // Viewer sends malformed msgType=99 (should be dropped safely)
    const badFrame = encoding.createEncoder();
    encoding.writeVarUint(badFrame, 99);
    encoding.writeVarString(badFrame, 'malformed');
    wsViewer.ws.send(encoding.toUint8Array(badFrame));

    await new Promise((r) => setTimeout(r, 250));
    const backupCheck = await httpRequest(port, 'GET', `/api/rooms/board-v1-${roomId}/backup`, {
      headers: { Cookie: cookieA }
    });
    assert.strictEqual(backupCheck.status, 200);
    // Download raw snapshot using binary request
    const snapBytes = await new Promise((resolve, reject) => {
      http.get(
        { hostname: '127.0.0.1', port, path: `/api/rooms/board-v1-${roomId}/backup`, headers: { Cookie: cookieA } },
        (res) => {
          const buf = [];
          res.on('data', (c) => buf.push(c));
          res.on('end', () => resolve(Buffer.concat(buf)));
        }
      ).on('error', reject);
    });
    const verifyDoc = new Y.Doc();
    Y.applyUpdate(verifyDoc, new Uint8Array(snapBytes));
    assert(verifyDoc.getMap('elements').has('el_legit'), 'Owner update must persist');
    assert(!verifyDoc.getMap('elements').has('el_malicious'), 'Viewer mutation MUST be dropped');

    // Rate-limit & oversized WS frame test
    const wsFlood = await openWs(port, `/board-v1-${roomId}?role=editor`, cookieA);
    assert.strictEqual(wsFlood.opened, true);
    const floodClosed = new Promise((resolve) => wsFlood.ws.on('close', (code) => resolve(code)));
    for (let i = 0; i < 170; i++) {
      if (wsFlood.ws.readyState !== WebSocket.OPEN) break;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, 1);
      encoding.writeVarUint8Array(enc, new Uint8Array([1, 2, 3]));
      wsFlood.ws.send(encoding.toUint8Array(enc));
    }
    const floodCode = await floodClosed;
    assert.strictEqual(floodCode, 4429, 'WS flood must close with 4429');

    wsOwner.ws.close();
    wsViewer.ws.close();
    console.log('  ✓ WebSocket private auth, cross-room isolation, viewer RBAC, rate limits, and malformed frame rejection verified.\n');

    // 5. SSRF Protection on Integration Endpoints (IPv4 + IPv6 transition/mapped ranges)
    console.log('▶ TEST 5: SSRF Protection on /api/integrations/*');
    for (const badUrl of [
      'http://127.0.0.1:3000/api/health',
      'http://localhost:3000/api/health',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/admin',
      'http://[0:0:0:0:0:ffff:127.0.0.1]:3000/api/health',
      'http://[::ffff:7f00:1]:3000/api/health',
      'http://[::127.0.0.1]:3000/api/health',
      'http://[0:0:0:0:0:0:7f00:1]:3000/api/health',
      'http://[::ffff:a9fe:a9fe]/latest/meta-data/',
      'http://[2002:7f00:0001::]/',
      'http://[64:ff9b::127.0.0.1]/',
      'http://127.1:3000/api/health',
      'file:///etc/passwd'
    ]) {
      const ssrf = await httpRequest(port, 'POST', '/api/integrations/execute-http', {
        headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA, 'Content-Type': 'application/json' },
        body: { url: badUrl, method: 'GET' }
      });
      assert.strictEqual(ssrf.status, 400, `SSRF URL was not blocked: ${badUrl}`);
    }
    console.log('  ✓ Loopback, IPv4-mapped/compatible/6to4/NAT64 IPv6, metadata, and file:// SSRF targets blocked.\n');

    // 6. Rate Limiting Check + Proxy/Origin Spoofing Checks
    console.log('▶ TEST 6: API Rate-Limit Enforcement & Header/Origin Hardening');
    const xfpSpoof = await httpRequest(port, 'GET', '/api/auth/session', {
      headers: { 'X-Forwarded-Proto': 'https' }
    });
    assert.strictEqual(xfpSpoof.status, 200);
    assert(!xfpSpoof.headers['strict-transport-security'], 'Spoofed X-Forwarded-Proto must not enable HSTS without TRUST_PROXY');
    assert(!(xfpSpoof.headers['set-cookie'] || []).join(';').includes('Secure'), 'Spoofed X-Forwarded-Proto must not mark cookie Secure over plain HTTP');

    const crossOrigPost = await httpRequest(port, 'POST', '/api/auth/session', {
      headers: { Origin: 'https://evil-attacker.example', 'Content-Type': 'application/json' },
      body: { displayName: 'Foreign' }
    });
    assert.strictEqual(crossOrigPost.status, 403, 'Cross-origin anonymous POST /api/auth/session must be blocked');

    let got429 = false;
    for (let i = 0; i < 25; i++) {
      const r = await httpRequest(port, 'POST', '/api/integrations/notify', {
        headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA, 'Content-Type': 'application/json' },
        body: { webhookUrl: '' }
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.strictEqual(got429, true, 'Expected rate limit 429 on rapid integration burst');
    console.log('  ✓ Rate limiting, X-Forwarded-Proto spoof guard, and cross-origin session POST guard verified.\n');

    // 7. Live WebSocket Permission Revocation, Token Epoch Rotation & Awareness Spoof Block
    console.log('▶ TEST 7: Live WS Downgrade/Removal/Logout Revocation & Awareness Spoof Protection');
    const sessC = await httpRequest(port, 'GET', '/api/auth/session');
    const cookieC = extractCookie(sessC.headers['set-cookie']);
    const csrfC = sessC.json.csrfToken;
    const userIdC = sessC.json.userId;

    // Invite User C as editor
    const addC = await httpRequest(port, 'POST', `/api/rooms/board-v1-${roomId}/members`, {
      headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA, 'Content-Type': 'application/json' },
      body: { userId: userIdC, role: 'editor' }
    });
    assert.strictEqual(addC.status, 200);

    const wsC = await openWs(port, `/board-v1-${roomId}?role=editor`, cookieC);
    assert.strictEqual(wsC.opened, true);

    // Owner establishes awareness state under clientID 9001
    const wsA2 = await openWs(port, `/board-v1-${roomId}?role=editor`, cookieA);
    assert.strictEqual(wsA2.opened, true);
    const awDocA = new Y.Doc();
    awDocA.clientID = 9001;
    const awA = new awarenessProtocol.Awareness(awDocA);
    awA.setLocalState({ user: { name: 'RealOwner' } });
    const encAwA = encoding.createEncoder();
    encoding.writeVarUint(encAwA, 1);
    encoding.writeVarUint8Array(encAwA, awarenessProtocol.encodeAwarenessUpdate(awA, [9001]));
    wsA2.ws.send(encoding.toUint8Array(encAwA));
    await new Promise((r) => setTimeout(r, 80));

    // User C attempts to overwrite Owner's awareness clientID 9001 -> must be blocked cleanly
    let ownerReceivedSpoof = false;
    wsA2.ws.on('message', (msg) => {
      try {
        const text = Buffer.from(msg).toString('utf8');
        if (text.includes('SpoofedOwner')) ownerReceivedSpoof = true;
      } catch {}
    });
    const awDocSpoof = new Y.Doc();
    awDocSpoof.clientID = 9001;
    const awSpoof = new awarenessProtocol.Awareness(awDocSpoof);
    awSpoof.setLocalState({ user: { name: 'SpoofedOwner' } });
    const encAwSpoof = encoding.createEncoder();
    encoding.writeVarUint(encAwSpoof, 1);
    encoding.writeVarUint8Array(encAwSpoof, awarenessProtocol.encodeAwarenessUpdate(awSpoof, [9001]));
    wsC.ws.send(encoding.toUint8Array(encAwSpoof));
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(ownerReceivedSpoof, false, 'Awareness clientID spoofing must be blocked');
    wsA2.ws.close();

    // Downgrade User C from editor -> viewer while socket is open
    const downC = await httpRequest(port, 'POST', `/api/rooms/board-v1-${roomId}/members`, {
      headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA, 'Content-Type': 'application/json' },
      body: { userId: userIdC, role: 'viewer' }
    });
    assert.strictEqual(downC.status, 200);

    const docC = new Y.Doc();
    docC.getMap('elements').set('el_after_downgrade', new Y.Map([['text', 'ShouldBeDropped']]));
    const encC = encoding.createEncoder();
    encoding.writeVarUint(encC, 0);
    syncProtocol.writeUpdate(encC, Y.encodeStateAsUpdate(docC));
    wsC.ws.send(encoding.toUint8Array(encC));
    await new Promise((r) => setTimeout(r, 150));

    const snapAfterDown = await new Promise((resolve, reject) => {
      http.get(
        { hostname: '127.0.0.1', port, path: `/api/rooms/board-v1-${roomId}/backup`, headers: { Cookie: cookieA } },
        (res) => {
          const buf = [];
          res.on('data', (c) => buf.push(c));
          res.on('end', () => resolve(Buffer.concat(buf)));
        }
      ).on('error', reject);
    });
    const verifyDownDoc = new Y.Doc();
    Y.applyUpdate(verifyDownDoc, new Uint8Array(snapAfterDown));
    assert(!verifyDownDoc.getMap('elements').has('el_after_downgrade'), 'Live downgraded viewer must NOT write via existing WS');

    // Remove User C from room -> open WS MUST close immediately with 4403 and old share token invalidated
    const closedPromiseC = new Promise((resolve) => wsC.ws.on('close', (code) => resolve(code)));
    const delC = await httpRequest(port, 'DELETE', `/api/rooms/board-v1-${roomId}/members`, {
      headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA, 'Content-Type': 'application/json' },
      body: { userId: userIdC }
    });
    assert.strictEqual(delC.status, 200);
    const closeCodeC = await closedPromiseC;
    assert.strictEqual(closeCodeC, 4403, 'Removed member WS must close immediately with 4403');

    // Old share link token minted prior to epoch bump must now fail WS upgrade
    const wsOldCap = await openWs(
      port,
      `/board-v1-${roomId}?token=${encodeURIComponent(linksA.json.editorToken)}`,
      cookieC
    );
    assert.strictEqual(wsOldCap.opened, false, 'Revoked token epoch must block reconnect');

    // Verify unregistered active WS room cannot be deleted or privatized by random attacker
    const unregRoom = `board-v1-unreg-${Date.now()}`;
    const wsUnreg = await openWs(port, `/${unregRoom}?role=editor`, cookieA);
    assert.strictEqual(wsUnreg.opened, true);
    const sessD = await httpRequest(port, 'GET', '/api/auth/session');
    const cookieD = extractCookie(sessD.headers['set-cookie']);
    const csrfD = sessD.json.csrfToken;
    const unregDel = await httpRequest(port, 'DELETE', `/api/rooms/${unregRoom}`, {
      headers: { Cookie: cookieD, 'X-CSRF-Token': csrfD }
    });
    assert.strictEqual(unregDel.status, 403, 'Attacker must not delete active unregistered WS room');
    const unregHijack = await httpRequest(port, 'POST', '/api/rooms', {
      headers: { Cookie: cookieD, 'X-CSRF-Token': csrfD, 'Content-Type': 'application/json' },
      body: { roomId: unregRoom, name: 'Steal', visibility: 'private' }
    });
    assert.strictEqual(unregHijack.status, 403, 'Attacker must not privatize active unregistered WS room');
    wsUnreg.ws.close();

    // Cleanup owned room as Owner (before owner logout)
    const cleanDel = await httpRequest(port, 'DELETE', `/api/rooms/${roomId}`, {
      headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA }
    });
    assert.strictEqual(cleanDel.status, 200);

    // Logout closes active WS immediately with 4401
    const wsA3 = await openWs(port, `/board-v1-logout-${Date.now()}?role=editor`, cookieA);
    assert.strictEqual(wsA3.opened, true);
    const closedPromiseA3 = new Promise((resolve) => wsA3.ws.on('close', (code) => resolve(code)));
    const logoutA = await httpRequest(port, 'POST', '/api/auth/logout', {
      headers: { Cookie: cookieA, 'X-CSRF-Token': csrfA }
    });
    assert.strictEqual(logoutA.status, 200);
    assert.strictEqual(await closedPromiseA3, 4401, 'Logout must revoke active WS with 4401');

    // Clean any backup written by unregRoom if any
    const fsDataDir = path.resolve(__dirname, '../data');
    for (const prefix of [unregRoom]) {
      const snapFile = path.join(fsDataDir, 'backups', `${prefix}_snapshot.bin`);
      const jourFile = path.join(fsDataDir, 'backups', `${prefix}_journal.bin`);
      if (fs.existsSync(snapFile)) fs.unlinkSync(snapFile);
      if (fs.existsSync(jourFile)) fs.unlinkSync(jourFile);
    }

    console.log('  ✓ Live WS downgrade/removal/logout revocation, token epoch invalidation, unregistered room guard, and awareness spoof protection verified.\n');

    console.log('================================================================');
    console.log('🎉 ALL SECURITY VERIFICATION TESTS PASSED (7/7 SUITES)!');
    console.log('================================================================\n');
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
})()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Security test failed:', err);
    server.closeAllConnections?.();
    server.close();
    process.exit(1);
  });
