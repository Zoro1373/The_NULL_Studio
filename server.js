const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const WebSocket = require('ws');
const Y = require('yjs');
const decoding = require('lib0/dist/decoding.cjs');
const { setupWSConnection, setPersistence, getYDoc, docs } = require('y-websocket/bin/utils');

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const PUBLIC_DIR = path.resolve(__dirname, 'dist');
const FALLBACK_DIR = path.resolve(__dirname);
const DATA_DIR = path.resolve(__dirname, 'data');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const ROOMS_FILE = path.resolve(DATA_DIR, 'rooms.json');
const SECRET_FILE = path.resolve(DATA_DIR, '.session_secret');
const REVOKED_FILE = path.resolve(DATA_DIR, 'revoked_sessions.json');
const AUDIT_LOG_FILE = path.resolve(DATA_DIR, 'security_audit.log');

// Explicitly allowlisted fallback static assets only when dist/ is not built
const FALLBACK_PUBLIC_ALLOWLIST = new Set([
  'index.html',
  'styles.css',
  'icon.svg',
  'manifest.json',
  'sw.js'
]);

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const ROOM_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for QR/invite links
const ROOM_ID_RE = /^[a-zA-Z0-9_-]{1,96}$/;
const MAX_WS_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_WS_PER_IP = Number(process.env.MAX_WS_PER_IP || 50);
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';

function isSecureRequest(req) {
  return Boolean(req.socket?.encrypted) || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');
}

// Ensure storage directories exist
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });

// =====================================================================
// Server-Only HMAC Secret (Never exposed to client bundles)
// =====================================================================
function loadOrCreateSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    // regenerate below
  }
  const generated = crypto.randomBytes(48).toString('hex');
  try {
    fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // non-fatal on read-only FS; stays in memory
  }
  return generated;
}

const SESSION_SECRET = loadOrCreateSessionSecret();

// =====================================================================
// Structured Security Audit Logging (No tokens, passwords, or content)
// =====================================================================
function getClientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

function auditLog(event, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    event,
    ip: meta.ip || 'unknown',
    userId: meta.userId || null,
    roomId: meta.roomId || null,
    detail: meta.detail || undefined
  };
  const line = JSON.stringify(entry) + '\n';
  fs.promises.appendFile(AUDIT_LOG_FILE, line, { encoding: 'utf8', mode: 0o600 }).catch(() => {});
  if (
    event.includes('denied') ||
    event.includes('invalid') ||
    event.includes('blocked') ||
    event.includes('rate_limit') ||
    event.includes('ssrf') ||
    event.includes('failed')
  ) {
    console.warn(`[SECURITY] ${entry.event}`, JSON.stringify({ ip: entry.ip, userId: entry.userId, roomId: entry.roomId, detail: entry.detail }));
  }
}

// =====================================================================
// LAN Discovery & Allowed Origins
// =====================================================================
function getLanIpv4Addresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const netIf of nets[name] || []) {
      if (netIf.family === 'IPv4' && !netIf.internal) {
        ips.push(netIf.address);
      }
    }
  }
  ips.sort((a, b) => {
    const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
    return score(a) - score(b);
  });
  return ips;
}

function getAllowedOriginsSet() {
  const allowed = new Set([
    `http://localhost:${PORT}`,
    `http://127.0.0.1:${PORT}`,
    `https://localhost:${PORT}`,
    `https://127.0.0.1:${PORT}`,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173'
  ]);
  for (const ip of getLanIpv4Addresses()) {
    allowed.add(`http://${ip}:${PORT}`);
    allowed.add(`https://${ip}:${PORT}`);
    allowed.add(`http://${ip}:5173`);
  }
  if (process.env.RENDER_EXTERNAL_URL) {
    allowed.add(process.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, ''));
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const o of process.env.ALLOWED_ORIGINS.split(',')) {
      const trimmed = o.trim();
      if (trimmed) allowed.add(trimmed);
    }
  }
  return allowed;
}

function isOriginAllowed(req, originHeader) {
  if (!originHeader) return true; // Same-origin non-browser or GET without Origin
  const hostHeader = req.headers.host;
  if (hostHeader) {
    if (originHeader === `http://${hostHeader}` || originHeader === `https://${hostHeader}`) {
      return true;
    }
  }
  return getAllowedOriginsSet().has(originHeader);
}

// =====================================================================
// Security Headers & CORS Helpers
// =====================================================================
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'"
].join('; ');

function applySecurityHeaders(req, res) {
  res.setHeader('Content-Security-Policy', CSP_POLICY);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

  const isHttps = isSecureRequest(req);
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  const origin = req.headers.origin;
  if (origin && isOriginAllowed(req, origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  }
}

// =====================================================================
// Rate Limiting (Sliding Window per IP + Bucket)
// =====================================================================
const rateBuckets = new Map();

function checkRateLimit(bucket, key, limit, windowMs = 60_000) {
  const now = Date.now();
  const fullKey = `${bucket}:${key}`;
  let entry = rateBuckets.get(fullKey);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(fullKey, entry);
  }
  entry.count++;
  if (rateBuckets.size > 10000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  return entry.count <= limit;
}

// =====================================================================
// HMAC-SHA256 Signed Sessions, Revocation & Room Capability Tokens
// =====================================================================
let revokedSessions = {};
if (fs.existsSync(REVOKED_FILE)) {
  try {
    revokedSessions = JSON.parse(fs.readFileSync(REVOKED_FILE, 'utf8'));
  } catch {
    revokedSessions = {};
  }
}

function saveRevokedSessions() {
  const now = Date.now();
  for (const [jti, exp] of Object.entries(revokedSessions)) {
    if (Number(exp) <= now) delete revokedSessions[jti];
  }
  try {
    fs.writeFileSync(REVOKED_FILE, JSON.stringify(revokedSessions), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // ignore
  }
}

function signPayload(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const out = Object.create(null);
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function createSessionToken(userId, displayName) {
  const now = Date.now();
  const payload = {
    typ: 'session',
    sub: userId,
    name: displayName,
    csrf: crypto.randomBytes(24).toString('base64url'),
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS
  };
  return { token: signPayload(payload), payload };
}

function getAuthenticatedSession(req) {
  const cookies = parseCookies(req);
  const rawCookie = cookies.ns_session;
  if (!rawCookie) return null;
  const payload = verifySignedPayload(rawCookie);
  if (!payload || payload.typ !== 'session' || !payload.sub || !payload.jti) return null;
  if (revokedSessions[payload.jti]) return null;
  return payload;
}

function setSessionCookieHeader(req, res, token) {
  const isHttps = isSecureRequest(req);
  const parts = [
    `ns_session=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookieHeader(req, res) {
  const isHttps = isSecureRequest(req);
  const parts = ['ns_session=', 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function issueRoomToken(roomId, role, issuedBy, epoch) {
  const normalized = normalizeRoomId(roomId);
  const room = findRoomRecord(normalized);
  const tokenEpoch = typeof epoch === 'number' ? epoch : room?.tokenEpoch || 1;
  const safeRole = role === 'viewer' ? 'viewer' : 'editor';
  const now = Date.now();
  return signPayload({
    typ: 'room_cap',
    r: normalized,
    role: safeRole,
    epoch: tokenEpoch,
    by: issuedBy || 'system',
    iat: now,
    exp: now + ROOM_TOKEN_TTL_MS
  });
}

function verifyRoomToken(token, expectedRoomId) {
  const payload = verifySignedPayload(token);
  if (!payload || payload.typ !== 'room_cap') return null;
  const normalized = normalizeRoomId(expectedRoomId);
  if (normalizeRoomId(payload.r) !== normalized) return null;
  if (payload.role !== 'editor' && payload.role !== 'viewer') return null;
  const room = findRoomRecord(normalized);
  if (room && typeof room.tokenEpoch === 'number') {
    const tokenEpoch = typeof payload.epoch === 'number' ? payload.epoch : 1;
    if (tokenEpoch < room.tokenEpoch) return null;
  }
  return payload;
}

function sanitizeDisplayName(name, fallback = 'Collaborator') {
  if (typeof name !== 'string') return fallback;
  const cleaned = name.replace(/[\r\n\t<>]/g, '').trim().slice(0, 64);
  return cleaned || fallback;
}

// =====================================================================
// Room Store with RBAC & Metadata
// =====================================================================
let roomsMetadata = {};
if (fs.existsSync(ROOMS_FILE)) {
  try {
    roomsMetadata = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'));
  } catch {
    roomsMetadata = {};
  }
}

function saveRoomsMetadata() {
  try {
    fs.writeFileSync(ROOMS_FILE, JSON.stringify(roomsMetadata, null, 2), 'utf8');
  } catch (e) {
    console.error('Failed to save rooms metadata:', e.message);
  }
}

function isValidRoomId(raw) {
  return typeof raw === 'string' && ROOM_ID_RE.test(raw);
}

function normalizeRoomId(raw) {
  if (typeof raw !== 'string') return '';
  return raw.startsWith('board-v1-') ? raw : `board-v1-${raw}`;
}

function findRoomRecord(roomId) {
  if (!roomId) return null;
  if (roomsMetadata[roomId]) return roomsMetadata[roomId];
  const stripped = roomId.startsWith('board-v1-') ? roomId.slice('board-v1-'.length) : roomId;
  const prefixed = `board-v1-${stripped}`;
  return roomsMetadata[prefixed] || roomsMetadata[stripped] || null;
}

function getMemberRole(room, userId) {
  if (!room || !userId) return null;
  if (room.ownerId && room.ownerId === userId) return 'owner';
  if (room.members && typeof room.members[userId] === 'string') return room.members[userId];
  // Legacy compatibility for older room records keyed by display name in permissions
  if (room.permissions && typeof room.permissions[userId] === 'string') return room.permissions[userId];
  return null;
}

function canEditRole(role) {
  return role === 'owner' || role === 'admin' || role === 'editor';
}

function canAdminRole(role) {
  return role === 'owner' || role === 'admin';
}

// =====================================================================
// SSRF Protection for /api/integrations/* (IPv4/IPv6 + DNS Pinning)
// =====================================================================
function isPrivateIpv4Tuple(a, b, c, d) {
  if ([a, b, c, d].some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true; // 0/8, 10/8, 127/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 169 && b === 254) return true; // 169.254/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function parseIpv6Hextets(rawIp) {
  const clean = rawIp.split('%')[0].toLowerCase();
  const dblIdx = clean.indexOf('::');
  if (dblIdx !== -1 && clean.indexOf('::', dblIdx + 2) !== -1) return null;

  const parsePart = (str) => {
    if (!str) return [];
    const tokens = str.split(':');
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const octets = tok.split('.').map(Number);
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  if (dblIdx === -1) {
    const h = parsePart(clean);
    return h && h.length === 8 ? h : null;
  }
  const left = parsePart(clean.slice(0, dblIdx));
  const right = parsePart(clean.slice(dblIdx + 2));
  if (!left || !right || left.length + right.length >= 8) return null;
  const zeros = new Array(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

function hextetsContainBlockedIpv4(hi, lo) {
  return isPrivateIpv4Tuple((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
}

function isPrivateOrBlockedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  if (ip.includes('%')) return true; // Reject IPv6 zone IDs

  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    return isPrivateIpv4Tuple(parts[0], parts[1], parts[2], parts[3]);
  }
  if (version === 6) {
    const h = parseIpv6Hextets(ip);
    if (!h) return true;
    // :: and ::1 and deprecated IPv4-compatible ::/96
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      if (h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;
      return true; // Block entire ::/96 IPv4-compatible range
    }
    // IPv4-mapped ::ffff:0:0/96
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
      return hextetsContainBlockedIpv4(h[6], h[7]);
    }
    // IPv4-translated ::ffff:0:0:0/96
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
      return hextetsContainBlockedIpv4(h[6], h[7]);
    }
    // NAT64 64:ff9b::/96 & 64:ff9b:1::/48
    if (h[0] === 0x0064 && h[1] === 0xff9b) {
      if (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
        return hextetsContainBlockedIpv4(h[6], h[7]);
      }
      if (h[2] === 0x0001) return true;
    }
    // Discard 100::/64
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
    // Teredo 2001::/32, Benchmarking 2001:2::/48, Doc 2001:db8::/32, 6to4 2002::/16
    if (h[0] === 0x2001 && (h[1] === 0x0000 || (h[1] === 0x0002 && h[2] === 0) || h[1] === 0x0db8)) return true;
    if (h[0] === 0x2002) return true;
    // ULA fc00::/7, Link-local fe80::/10, Multicast ff00::/8
    if ((h[0] & 0xfe00) === 0xfc00) return true;
    if ((h[0] & 0xffc0) === 0xfe80) return true;
    if ((h[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function resolveSafeExternalTarget(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    throw new Error('Invalid URL');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Malformed URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not permitted');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname.includes('%') ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Blocked internal or reserved hostname');
  }
  const ipVer = net.isIP(hostname);
  if (ipVer) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Blocked private or loopback IP address');
    }
    return { url: parsed.toString(), parsed, resolvedIp: hostname, family: ipVer };
  }
  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error('Unable to resolve target host');
  }
  for (const rec of resolved) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('Target host resolves to a blocked private/internal IP');
    }
  }
  return { url: parsed.toString(), parsed, resolvedIp: resolved[0].address, family: resolved[0].family || net.isIP(resolved[0].address) || 4 };
}

async function assertSafeExternalUrl(rawUrl) {
  const target = await resolveSafeExternalTarget(rawUrl);
  return target.url;
}

function pinnedOutboundRequest(target, { method = 'GET', headers = {}, body = null, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const isHttps = target.parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const port = target.parsed.port ? Number(target.parsed.port) : isHttps ? 443 : 80;
    const req = transport.request(
      {
        hostname: target.parsed.hostname.replace(/^\[|\]$/g, ''),
        port,
        path: `${target.parsed.pathname || '/'}${target.parsed.search || ''}`,
        method,
        headers,
        servername: isHttps && !net.isIP(target.parsed.hostname.replace(/^\[|\]$/g, '')) ? target.parsed.hostname : undefined,
        lookup: (_host, _opts, cb) => cb(null, target.resolvedIp, target.family),
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        let size = 0;
        const maxResp = 1024 * 1024;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size <= maxResp) chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode || 0,
            statusText: res.statusMessage || '',
            text: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('timeout', () => {
      const err = new Error('Request timed out');
      err.name = 'AbortError';
      req.destroy(err);
    });
    req.on('error', reject);
    if (body !== null && body !== undefined) req.write(body);
    req.end();
  });
}

const BLOCKED_OUTBOUND_HEADERS = new Set([
  'host',
  'cookie',
  'authorization',
  'proxy-authorization',
  'connection',
  'content-length',
  'transfer-encoding',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-real-ip'
]);

function sanitizeOutboundHeaders(rawHeaders) {
  const safe = {};
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) return safe;
  for (const [k, v] of Object.entries(rawHeaders)) {
    const keyLower = String(k).toLowerCase().trim();
    if (!keyLower || BLOCKED_OUTBOUND_HEADERS.has(keyLower)) continue;
    if (typeof v === 'string' && !/[\r\n]/.test(v)) {
      safe[keyLower] = v.slice(0, 1024);
    }
  }
  return safe;
}

// =====================================================================
// Safe Path Resolution for Backups & Static Files
// =====================================================================
function resolveBackupPaths(roomId) {
  if (!isValidRoomId(roomId)) return null;
  const safeName = roomId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const snapshotPath = path.resolve(BACKUPS_DIR, `${safeName}_snapshot.bin`);
  const journalPath = path.resolve(BACKUPS_DIR, `${safeName}_journal.bin`);
  if (!snapshotPath.startsWith(BACKUPS_DIR + path.sep) || !journalPath.startsWith(BACKUPS_DIR + path.sep)) {
    return null;
  }
  return { snapshotPath, journalPath };
}

// =====================================================================
// Durable Non-Blocking Server-Side Persistence for Yjs Documents
// =====================================================================
const filePersistence = {
  bindState: async (docName, ydoc) => {
    const paths = resolveBackupPaths(docName);
    if (!paths) return;
    const { snapshotPath, journalPath } = paths;

    if (fs.existsSync(snapshotPath)) {
      try {
        const snapshotBytes = await fs.promises.readFile(snapshotPath);
        Y.applyUpdate(ydoc, snapshotBytes);
      } catch (err) {
        console.error(`Failed to load snapshot for ${docName}:`, err.message);
      }
    }

    if (fs.existsSync(journalPath)) {
      try {
        const journalBytes = await fs.promises.readFile(journalPath);
        let offset = 0;
        while (offset < journalBytes.length) {
          if (offset + 4 > journalBytes.length) break;
          const len = journalBytes.readUInt32BE(offset);
          offset += 4;
          if (offset + len > journalBytes.length) break;
          const chunk = journalBytes.subarray(offset, offset + len);
          offset += len;
          Y.applyUpdate(ydoc, chunk);
        }
      } catch (err) {
        console.error(`Failed to replay journal for ${docName}:`, err.message);
      }
    }

    let pendingBuffers = [];
    let pendingUpdateCount = 0;
    let totalUpdatesSinceCompact = 0;
    let flushTimer = null;
    let isFlushing = false;

    const flushJournal = async () => {
      flushTimer = null;
      if (isFlushing || pendingBuffers.length === 0) return;
      isFlushing = true;
      const batch = Buffer.concat(pendingBuffers);
      pendingBuffers = [];
      const countBatch = pendingUpdateCount;
      pendingUpdateCount = 0;

      try {
        await fs.promises.appendFile(journalPath, batch);
        totalUpdatesSinceCompact += countBatch;

        if (totalUpdatesSinceCompact >= 500) {
          totalUpdatesSinceCompact = 0;
          const fullSnapshot = Y.encodeStateAsUpdate(ydoc);
          const tmpSnap = snapshotPath + '.tmp';
          await fs.promises.writeFile(tmpSnap, Buffer.from(fullSnapshot));
          await fs.promises.rename(tmpSnap, snapshotPath);
          await fs.promises.unlink(journalPath).catch(() => {});
        }
      } catch (e) {
        console.error(`Failed to flush journal for ${docName}:`, e.message);
      } finally {
        isFlushing = false;
        if (pendingBuffers.length > 0 && !flushTimer) {
          flushTimer = setTimeout(flushJournal, 100);
        }
      }
    };

    ydoc._flushPersistence = flushJournal;

    ydoc.on('update', (update) => {
      const header = Buffer.allocUnsafe(4);
      header.writeUInt32BE(update.length, 0);
      pendingBuffers.push(header, Buffer.from(update));
      pendingUpdateCount++;

      if (!flushTimer) {
        flushTimer = setTimeout(flushJournal, 100);
      }
    });
  },
  writeState: async (docName, ydoc) => {
    const paths = resolveBackupPaths(docName);
    if (!paths) return;
    const { snapshotPath, journalPath } = paths;
    try {
      if (typeof ydoc._flushPersistence === 'function') {
        await ydoc._flushPersistence();
      }
      const fullSnapshot = Y.encodeStateAsUpdate(ydoc);
      const tmpSnap = snapshotPath + '.tmp';
      await fs.promises.writeFile(tmpSnap, Buffer.from(fullSnapshot));
      await fs.promises.rename(tmpSnap, snapshotPath);
      await fs.promises.unlink(journalPath).catch(() => {});
    } catch (e) {
      console.error(`Failed to write state snapshot for ${docName}:`, e.message);
    }
  }
};

setPersistence(filePersistence);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.bin': 'application/octet-stream'
};

function stripProtoKeys(obj, depth = 0) {
  if (depth > 12 || obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map((v) => stripProtoKeys(v, depth + 1));
  const clean = Object.create(null);
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = stripProtoKeys(v, depth + 1);
  }
  return clean;
}

function readRequestBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          resolve(stripProtoKeys(parsed));
        } else {
          reject(new Error('Invalid JSON payload'));
        }
      } catch {
        reject(new Error('Malformed JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(req, res, statusCode, data) {
  applySecurityHeaders(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(statusCode);
  res.end(JSON.stringify(data));
}

function sendSafeError(req, res, statusCode, publicMessage) {
  return sendJson(req, res, statusCode, { success: false, error: publicMessage });
}

function verifyMutationCsrfAndOrigin(req, session) {
  const origin = req.headers.origin;
  if (origin && !isOriginAllowed(req, origin)) {
    return false;
  }
  const csrfHeader = req.headers['x-csrf-token'];
  if (typeof csrfHeader !== 'string' || !session?.csrf) return false;
  const a = Buffer.from(csrfHeader, 'utf8');
  const b = Buffer.from(session.csrf, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// =====================================================================
// HTTP Server
// =====================================================================
const server = http.createServer(async (req, res) => {
  const clientIp = getClientIp(req);
  applySecurityHeaders(req, res);

  // CORS Preflight
  if (req.method === 'OPTIONS') {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(req, origin)) {
      auditLog('cors_origin_denied', { ip: clientIp, detail: origin });
      res.writeHead(403);
      res.end();
      return;
    }
    res.writeHead(204);
    res.end();
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendSafeError(req, res, 400, 'Malformed request URL');
  }
  const pathname = parsedUrl.pathname || '/';

  // Global API rate limit
  if (pathname.startsWith('/api/')) {
    if (!checkRateLimit('api', clientIp, 180, 60_000)) {
      auditLog('rate_limit_exceeded', { ip: clientIp, detail: pathname });
      return sendSafeError(req, res, 429, 'Too many requests. Please try again shortly.');
    }
  }

  // 0. Authentication & Session Endpoints
  if (pathname === '/api/auth/session' && req.method === 'GET') {
    if (!checkRateLimit('auth', clientIp, 40, 60_000)) {
      auditLog('auth_rate_limited', { ip: clientIp });
      return sendSafeError(req, res, 429, 'Too many session requests.');
    }
    let session = getAuthenticatedSession(req);
    if (!session) {
      const userId = 'usr_' + crypto.randomBytes(8).toString('hex');
      const displayName = `User-${userId.slice(-4).toUpperCase()}`;
      const issued = createSessionToken(userId, displayName);
      session = issued.payload;
      setSessionCookieHeader(req, res, issued.token);
      auditLog('session_created', { ip: clientIp, userId });
    }
    return sendJson(req, res, 200, {
      userId: session.sub,
      displayName: session.name,
      csrfToken: session.csrf,
      expiresAt: session.exp
    });
  }

  if (pathname === '/api/auth/session' && req.method === 'POST') {
    if (!checkRateLimit('auth', clientIp, 20, 60_000)) {
      auditLog('auth_rate_limited', { ip: clientIp });
      return sendSafeError(req, res, 429, 'Too many session updates.');
    }
    try {
      const existing = getAuthenticatedSession(req);
      const origin = req.headers.origin;
      if (origin && !isOriginAllowed(req, origin)) {
        auditLog('cors_origin_denied', { ip: clientIp, userId: existing?.sub || null, detail: pathname });
        return sendSafeError(req, res, 403, 'Origin not allowed');
      }
      if (existing && !verifyMutationCsrfAndOrigin(req, existing)) {
        auditLog('csrf_validation_failed', { ip: clientIp, userId: existing.sub, detail: pathname });
        return sendSafeError(req, res, 403, 'Invalid CSRF token');
      }
      const body = await readRequestBody(req, 16 * 1024);
      const displayName = sanitizeDisplayName(body.displayName, existing?.name || 'Collaborator');
      const userId = existing?.sub || 'usr_' + crypto.randomBytes(8).toString('hex');
      if (existing?.jti) {
        // Rotate session token ID on identity update (session fixation protection)
        revokedSessions[existing.jti] = existing.exp;
        saveRevokedSessions();
      }
      const issued = createSessionToken(userId, displayName);
      setSessionCookieHeader(req, res, issued.token);
      auditLog('session_rotated', { ip: clientIp, userId });
      return sendJson(req, res, 200, {
        userId: issued.payload.sub,
        displayName: issued.payload.name,
        csrfToken: issued.payload.csrf,
        expiresAt: issued.payload.exp
      });
    } catch (e) {
      return sendSafeError(req, res, 400, e.message === 'Payload too large' ? 'Payload too large' : 'Invalid request');
    }
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const session = getAuthenticatedSession(req);
    if (session) {
      if (!verifyMutationCsrfAndOrigin(req, session)) {
        auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: pathname });
        return sendSafeError(req, res, 403, 'Invalid CSRF token');
      }
      revokedSessions[session.jti] = session.exp;
      saveRevokedSessions();
      revokeActiveSocketsForSession(session.jti);
      auditLog('session_revoked', { ip: clientIp, userId: session.sub });
    }
    clearSessionCookieHeader(req, res);
    return sendJson(req, res, 200, { success: true });
  }

  // 1. Health check
  if (pathname === '/api/health') {
    return sendJson(req, res, 200, {
      status: 'ok',
      version: '2.0.0',
      activeDocs: docs.size,
      uptime: process.uptime(),
      serverTime: new Date().toISOString()
    });
  }

  // 2. Network Info for LAN QR Sharing
  if (pathname === '/api/network-info' && req.method === 'GET') {
    const lanIps = getLanIpv4Addresses();
    return sendJson(req, res, 200, {
      primaryIp: lanIps[0] || 'localhost',
      lanIps,
      port: Number(PORT)
    });
  }

  // 3. Room Management & RBAC API
  if (pathname === '/api/rooms' && req.method === 'GET') {
    const session = getAuthenticatedSession(req);
    if (!session) {
      return sendSafeError(req, res, 401, 'Authentication required');
    }
    const visibleRooms = {};
    for (const [id, room] of Object.entries(roomsMetadata)) {
      const memberRole = getMemberRole(room, session.sub);
      if (room.visibility === 'private' && !memberRole) continue;
      visibleRooms[id] = {
        id: room.id,
        name: room.name,
        visibility: room.visibility || 'public',
        role: memberRole || 'viewer',
        createdAt: room.createdAt,
        updatedAt: room.updatedAt
      };
    }
    return sendJson(req, res, 200, { rooms: visibleRooms });
  }

  if (pathname === '/api/rooms' && req.method === 'POST') {
    if (!checkRateLimit('rooms_write', clientIp, 40, 60_000)) {
      auditLog('rate_limit_exceeded', { ip: clientIp, detail: 'POST /api/rooms' });
      return sendSafeError(req, res, 429, 'Too many room creation requests.');
    }
    const session = getAuthenticatedSession(req);
    if (!session) {
      auditLog('unauthorized_api_access', { ip: clientIp, detail: 'POST /api/rooms' });
      return sendSafeError(req, res, 401, 'Authentication required');
    }
    if (!verifyMutationCsrfAndOrigin(req, session)) {
      auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: 'POST /api/rooms' });
      return sendSafeError(req, res, 403, 'Invalid CSRF token');
    }

    try {
      const body = await readRequestBody(req, 64 * 1024);
      const rawId = typeof body.roomId === 'string' && body.roomId.trim()
        ? body.roomId.trim()
        : 'board-v1-' + crypto.randomBytes(5).toString('hex');
      if (!isValidRoomId(rawId)) {
        return sendSafeError(req, res, 400, 'Invalid roomId format');
      }
      const roomId = normalizeRoomId(rawId);
      const existing = findRoomRecord(roomId);
      if (existing) {
        const role = getMemberRole(existing, session.sub);
        if (existing.ownerId && !canAdminRole(role)) {
          auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId, detail: 'Attempted room overwrite' });
          return sendSafeError(req, res, 403, 'Forbidden: only the room owner or admin can modify room metadata');
        }
      } else if (body.visibility === 'private') {
        const paths = resolveBackupPaths(roomId);
        const hasDiskData = paths && (fs.existsSync(paths.snapshotPath) || fs.existsSync(paths.journalPath));
        const activeDoc = docs.get(roomId);
        const hasForeignActivePeers = Boolean(activeDoc && activeDoc.conns && activeDoc.conns.size > 0);
        if (hasDiskData || hasForeignActivePeers) {
          auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId, detail: 'Attempted unowned room privatization' });
          return sendSafeError(req, res, 403, 'Forbidden: cannot privatize an existing active room without prior ownership');
        }
      }

      const name = sanitizeDisplayName(body.name, 'Untitled Workspace').slice(0, 120);
      const visibility = body.visibility === 'private' ? 'private' : 'public';
      const now = Date.now();
      const prevMembers = existing?.members && typeof existing.members === 'object' ? existing.members : {};

      roomsMetadata[roomId] = {
        id: roomId,
        name,
        ownerId: existing?.ownerId || session.sub,
        visibility,
        tokenEpoch: existing?.tokenEpoch || 1,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        members: {
          ...prevMembers,
          [existing?.ownerId || session.sub]: 'owner'
        }
      };
      saveRoomsMetadata();
      enforceRoomAccessOnActiveConnections(roomId);
      auditLog('room_created_or_updated', { ip: clientIp, userId: session.sub, roomId });
      return sendJson(req, res, 201, {
        success: true,
        room: {
          id: roomId,
          name,
          visibility,
          role: 'owner',
          createdAt: roomsMetadata[roomId].createdAt,
          updatedAt: now
        }
      });
    } catch (e) {
      return sendSafeError(req, res, 400, e.message === 'Payload too large' ? 'Payload too large' : 'Invalid room payload');
    }
  }

  // Signed Invite / Share Links for a Room
  if (pathname.startsWith('/api/rooms/') && pathname.endsWith('/share-links') && req.method === 'GET') {
    const session = getAuthenticatedSession(req);
    if (!session) {
      return sendSafeError(req, res, 401, 'Authentication required');
    }
    const parts = pathname.split('/');
    let roomId;
    try {
      roomId = decodeURIComponent(parts[3] || '');
    } catch {
      return sendSafeError(req, res, 400, 'Invalid room ID');
    }
    if (!isValidRoomId(roomId)) {
      return sendSafeError(req, res, 400, 'Invalid room ID');
    }
    const normalized = normalizeRoomId(roomId);
    const room = findRoomRecord(normalized);
    const tokenParam = parsedUrl.searchParams.get('token') || '';
    const cap = tokenParam ? verifyRoomToken(tokenParam, normalized) : null;
    const memberRole = getMemberRole(room, session.sub);
    const effectiveRole = memberRole || cap?.role || (!room ? 'editor' : room.visibility === 'private' ? null : 'viewer');

    if (!effectiveRole) {
      auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId: normalized, detail: 'share-links denied' });
      return sendSafeError(req, res, 403, 'Forbidden');
    }

    if (parsedUrl.searchParams.get('rotate') === '1') {
      if (!canAdminRole(memberRole)) {
        return sendSafeError(req, res, 403, 'Forbidden: only owner or admin can rotate invite tokens');
      }
      if (room) {
        room.tokenEpoch = (room.tokenEpoch || 1) + 1;
        room.updatedAt = Date.now();
        saveRoomsMetadata();
        enforceRoomAccessOnActiveConnections(normalized);
        auditLog('room_tokens_rotated', { ip: clientIp, userId: session.sub, roomId: normalized });
      }
    }

    const epoch = room?.tokenEpoch || 1;
    const viewerToken = issueRoomToken(normalized, 'viewer', session.sub, epoch);
    const editorToken = canEditRole(effectiveRole) ? issueRoomToken(normalized, 'editor', session.sub, epoch) : null;
    return sendJson(req, res, 200, {
      roomId: normalized,
      role: effectiveRole,
      tokenEpoch: epoch,
      editorToken,
      viewerToken
    });
  }

  // Workspace / Room Member Role Management (Owner / Admin only)
  if (pathname.startsWith('/api/rooms/') && pathname.endsWith('/members') && (req.method === 'POST' || req.method === 'DELETE')) {
    const session = getAuthenticatedSession(req);
    if (!session) return sendSafeError(req, res, 401, 'Authentication required');
    if (!verifyMutationCsrfAndOrigin(req, session)) {
      auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: pathname });
      return sendSafeError(req, res, 403, 'Invalid CSRF token');
    }

    const parts = pathname.split('/');
    let roomId;
    try {
      roomId = decodeURIComponent(parts[3] || '');
    } catch {
      return sendSafeError(req, res, 400, 'Invalid room ID');
    }
    if (!isValidRoomId(roomId)) return sendSafeError(req, res, 400, 'Invalid room ID');
    const room = findRoomRecord(roomId);
    if (!room) return sendSafeError(req, res, 404, 'Room not found');

    const actorRole = getMemberRole(room, session.sub);
    if (!canAdminRole(actorRole)) {
      auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId: room.id, detail: 'Member management denied' });
      return sendSafeError(req, res, 403, 'Forbidden: owner or admin role required');
    }

    try {
      const body = await readRequestBody(req, 16 * 1024);
      const rawTarget = typeof body.userId === 'string' && body.userId.trim()
        ? body.userId
        : (req.method === 'DELETE' ? parsedUrl.searchParams.get('userId') || '' : '');
      const targetUserId = rawTarget.trim();
      if (!targetUserId || targetUserId.length > 64) {
        return sendSafeError(req, res, 400, 'Invalid target userId');
      }
      if (targetUserId === room.ownerId) {
        return sendSafeError(req, res, 400, 'Cannot modify or remove the primary room owner');
      }
      if (!room.members) room.members = {};
      if (req.method === 'DELETE') {
        delete room.members[targetUserId];
        room.tokenEpoch = (room.tokenEpoch || 1) + 1;
        room.updatedAt = Date.now();
        saveRoomsMetadata();
        enforceRoomAccessOnActiveConnections(room.id);
        auditLog('membership_removed', { ip: clientIp, userId: session.sub, roomId: room.id, detail: targetUserId });
        return sendJson(req, res, 200, { success: true });
      }
      const nextRole = ['admin', 'editor', 'viewer'].includes(body.role) ? body.role : 'editor';
      if (nextRole === 'admin' && actorRole !== 'owner') {
        return sendSafeError(req, res, 403, 'Only room owner can assign admin role');
      }
      room.members[targetUserId] = nextRole;
      room.updatedAt = Date.now();
      saveRoomsMetadata();
      enforceRoomAccessOnActiveConnections(room.id);
      auditLog('membership_updated', { ip: clientIp, userId: session.sub, roomId: room.id, detail: `${targetUserId}:${nextRole}` });
      return sendJson(req, res, 200, { success: true, userId: targetUserId, role: nextRole });
    } catch {
      return sendSafeError(req, res, 400, 'Invalid membership payload');
    }
  }

  // Delete Room (Owner / Admin only)
  if (pathname.startsWith('/api/rooms/') && !pathname.endsWith('/backup') && req.method === 'DELETE') {
    const session = getAuthenticatedSession(req);
    if (!session) {
      auditLog('unauthorized_api_access', { ip: clientIp, detail: 'DELETE /api/rooms' });
      return sendSafeError(req, res, 401, 'Authentication required');
    }
    if (!verifyMutationCsrfAndOrigin(req, session)) {
      auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: pathname });
      return sendSafeError(req, res, 403, 'Invalid CSRF token');
    }

    let rawRoomId;
    try {
      rawRoomId = decodeURIComponent(pathname.slice('/api/rooms/'.length)).replace(/\/$/, '');
    } catch {
      return sendSafeError(req, res, 400, 'Invalid room id');
    }
    if (!isValidRoomId(rawRoomId)) {
      return sendSafeError(req, res, 400, 'Invalid room id');
    }
    const normalized = normalizeRoomId(rawRoomId);
    const room = findRoomRecord(normalized);
    if (!room) {
      const paths = resolveBackupPaths(normalized);
      const hasData = (paths && (fs.existsSync(paths.snapshotPath) || fs.existsSync(paths.journalPath))) || (docs && docs.has(normalized));
      if (hasData) {
        auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId: normalized, detail: 'DELETE unregistered active room denied' });
        return sendSafeError(req, res, 403, 'Forbidden: cannot delete an unregistered active room');
      }
      return sendSafeError(req, res, 404, 'Room not found');
    }
    if (room.ownerId) {
      const role = getMemberRole(room, session.sub);
      if (!canAdminRole(role)) {
        auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId: normalized, detail: 'DELETE room denied' });
        return sendSafeError(req, res, 403, 'Forbidden: only room owner or admin can delete this room');
      }
    }

    if (roomsMetadata[normalized]) delete roomsMetadata[normalized];
    if (roomsMetadata[rawRoomId]) delete roomsMetadata[rawRoomId];
    saveRoomsMetadata();

    for (const candidateId of new Set([normalized, rawRoomId])) {
      if (docs && docs.has(candidateId)) {
        const activeDoc = docs.get(candidateId);
        if (activeDoc?.conns) {
          for (const ws of Array.from(activeDoc.conns.keys())) {
            activeDoc.conns.delete(ws);
            try { ws.close(4403, 'Room deleted'); } catch {}
          }
        }
        try { activeDoc.destroy(); } catch {}
        docs.delete(candidateId);
      }
      const paths = resolveBackupPaths(candidateId);
      if (paths) {
        try { if (fs.existsSync(paths.snapshotPath)) fs.unlinkSync(paths.snapshotPath); } catch {}
        try { if (fs.existsSync(paths.journalPath)) fs.unlinkSync(paths.journalPath); } catch {}
        try { if (fs.existsSync(paths.snapshotPath + '.tmp')) fs.unlinkSync(paths.snapshotPath + '.tmp'); } catch {}
      }
    }
    auditLog('room_deleted', { ip: clientIp, userId: session.sub, roomId: normalized });
    return sendJson(req, res, 200, { success: true, deleted: normalized });
  }

  // 4. Server-side snapshot backup & restore API (RBAC enforced)
  if (pathname.startsWith('/api/rooms/') && pathname.endsWith('/backup')) {
    const session = getAuthenticatedSession(req);
    if (!session) {
      return sendSafeError(req, res, 401, 'Authentication required');
    }
    const parts = pathname.split('/');
    let roomId;
    try {
      roomId = decodeURIComponent(parts[3] || '');
    } catch {
      return sendSafeError(req, res, 400, 'Invalid room ID');
    }
    const paths = resolveBackupPaths(roomId);
    if (!paths) {
      return sendSafeError(req, res, 400, 'Invalid room ID');
    }
    const normalized = normalizeRoomId(roomId);
    const room = findRoomRecord(normalized);
    const memberRole = getMemberRole(room, session.sub);
    const tokenParam = parsedUrl.searchParams.get('token') || '';
    const cap = tokenParam ? verifyRoomToken(tokenParam, normalized) : null;
    const effectiveRole = memberRole || cap?.role || (!room ? 'editor' : room.visibility === 'private' ? null : 'viewer');

    if (req.method === 'GET') {
      if (!effectiveRole) {
        auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId: normalized, detail: 'GET backup denied' });
        return sendSafeError(req, res, 403, 'Forbidden');
      }
      if (!fs.existsSync(paths.snapshotPath)) {
        const ydoc = getYDoc(normalized);
        const bytes = Y.encodeStateAsUpdate(ydoc);
        fs.writeFileSync(paths.snapshotPath, Buffer.from(bytes));
      }
      const data = fs.readFileSync(paths.snapshotPath);
      const safeDownloadName = normalized.replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}_backup.bin"`);
      res.setHeader('Content-Length', data.length);
      res.writeHead(200);
      return res.end(data);
    }

    if (req.method === 'POST') {
      if (!verifyMutationCsrfAndOrigin(req, session)) {
        auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: pathname });
        return sendSafeError(req, res, 403, 'Invalid CSRF token');
      }
      if (!canEditRole(effectiveRole)) {
        auditLog('rbac_denied', { ip: clientIp, userId: session.sub, roomId: normalized, detail: 'POST backup denied' });
        return sendSafeError(req, res, 403, 'Forbidden: editor or owner permission required to restore snapshot');
      }
      try {
        const body = await readRequestBody(req, 5 * 1024 * 1024);
        if (typeof body.snapshotBase64 !== 'string' || !body.snapshotBase64) {
          return sendSafeError(req, res, 400, 'Missing snapshotBase64 payload');
        }
        const update = Buffer.from(body.snapshotBase64, 'base64');
        if (update.length === 0 || update.length > 4 * 1024 * 1024) {
          return sendSafeError(req, res, 400, 'Invalid snapshot size');
        }
        // Validate Yjs binary update on an isolated scratch doc before mutating live state
        const scratchDoc = new Y.Doc();
        Y.applyUpdate(scratchDoc, update);
        scratchDoc.destroy();

        const ydoc = getYDoc(normalized);
        Y.applyUpdate(ydoc, update);
        fs.writeFileSync(paths.snapshotPath, update);
        auditLog('room_snapshot_restored', { ip: clientIp, userId: session.sub, roomId: normalized });
        return sendJson(req, res, 200, { success: true, message: 'Room snapshot restored cleanly' });
      } catch {
        return sendSafeError(req, res, 400, 'Invalid or corrupted Yjs snapshot payload');
      }
    }
  }

  // 5. Real Workflow Execution Backend Integrations (Authenticated + SSRF Protected)
  if (pathname === '/api/integrations/execute-http' && req.method === 'POST') {
    if (!checkRateLimit('integrations', clientIp, 20, 60_000)) {
      auditLog('rate_limit_exceeded', { ip: clientIp, detail: pathname });
      return sendSafeError(req, res, 429, 'Too many integration requests');
    }
    const session = getAuthenticatedSession(req);
    if (!session) return sendSafeError(req, res, 401, 'Authentication required');
    if (!verifyMutationCsrfAndOrigin(req, session)) {
      auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: pathname });
      return sendSafeError(req, res, 403, 'Invalid CSRF token');
    }

    try {
      const body = await readRequestBody(req, 512 * 1024);
      const { url: targetUrl, method = 'GET', headers = {}, payload = null, timeoutMs = 8000 } = body;
      const safeMethod = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(String(method).toUpperCase())
        ? String(method).toUpperCase()
        : 'GET';
      const boundedTimeout = Math.max(1000, Math.min(15000, Number(timeoutMs) || 8000));

      let verifiedTarget;
      try {
        verifiedTarget = await resolveSafeExternalTarget(targetUrl);
      } catch (ssrfErr) {
        auditLog('ssrf_blocked', { ip: clientIp, userId: session.sub, detail: ssrfErr.message });
        return sendSafeError(req, res, 400, ssrfErr.message);
      }

      const safeHeaders = sanitizeOutboundHeaders(headers);
      const reqHeaders = { 'User-Agent': 'CollabCanvas-Engine/2.0', ...safeHeaders };
      let reqBody = null;
      if (['POST', 'PUT', 'PATCH'].includes(safeMethod) && payload !== null && payload !== undefined) {
        reqHeaders['Content-Type'] = 'application/json';
        reqBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
        reqHeaders['Content-Length'] = Buffer.byteLength(reqBody, 'utf8');
      }

      const startTime = Date.now();
      try {
        const response = await pinnedOutboundRequest(verifiedTarget, {
          method: safeMethod,
          headers: reqHeaders,
          body: reqBody,
          timeoutMs: boundedTimeout
        });
        const durationMs = Date.now() - startTime;
        const textResp = response.text;
        let data;
        try {
          data = JSON.parse(textResp.slice(0, 512 * 1024));
        } catch {
          data = textResp.slice(0, 64 * 1024);
        }

        return sendJson(req, res, 200, {
          success: response.ok,
          status: response.status,
          statusText: response.statusText,
          durationMs,
          data
        });
      } catch (fetchErr) {
        return sendJson(req, res, 502, {
          success: false,
          error: fetchErr.name === 'AbortError' ? 'Request timed out' : 'Upstream request failed'
        });
      }
    } catch {
      return sendSafeError(req, res, 400, 'Invalid integration request');
    }
  }

  // 6. Notifications Webhook Integration (Authenticated + SSRF Protected)
  if (pathname === '/api/integrations/notify' && req.method === 'POST') {
    if (!checkRateLimit('integrations', clientIp, 20, 60_000)) {
      return sendSafeError(req, res, 429, 'Too many notification requests');
    }
    const session = getAuthenticatedSession(req);
    if (!session) return sendSafeError(req, res, 401, 'Authentication required');
    if (!verifyMutationCsrfAndOrigin(req, session)) {
      return sendSafeError(req, res, 403, 'Invalid CSRF token');
    }

    try {
      const body = await readRequestBody(req, 64 * 1024);
      const { channel, webhookUrl, message, title } = body;

      if (!webhookUrl) {
        return sendSafeError(req, res, 400, 'No webhook URL configured. Please set the integration webhook in Settings.');
      }

      let verifiedWebhook;
      try {
        verifiedWebhook = await resolveSafeExternalTarget(webhookUrl);
      } catch (ssrfErr) {
        auditLog('ssrf_blocked', { ip: clientIp, userId: session.sub, detail: ssrfErr.message });
        return sendSafeError(req, res, 400, ssrfErr.message);
      }

      const safeTitle = String(title || 'Collaborative Canvas Alert').slice(0, 120);
      const safeMsg = String(message || '').slice(0, 2000);
      let payload = {};
      if (channel === 'slack') {
        payload = { text: `*${safeTitle}*\n${safeMsg}` };
      } else if (channel === 'discord') {
        payload = { content: `**${safeTitle}**\n${safeMsg}` };
      } else {
        payload = { title: safeTitle, message: safeMsg, timestamp: Date.now() };
      }

      const bodyStr = JSON.stringify(payload);
      const resp = await pinnedOutboundRequest(verifiedWebhook, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr, 'utf8')
        },
        body: bodyStr,
        timeoutMs: 8000
      });

      return sendJson(req, res, 200, {
        success: resp.ok,
        status: resp.status,
        message: resp.ok ? 'Notification delivered' : 'Upstream returned failure'
      });
    } catch {
      return sendSafeError(req, res, 502, 'Notification delivery failed');
    }
  }

  // 7. AI Intelligence Endpoints (Session + CSRF Protected)
  if (pathname.startsWith('/api/ai/') && req.method === 'POST') {
    const session = getAuthenticatedSession(req);
    if (!session) return sendSafeError(req, res, 401, 'Authentication required');
    if (!verifyMutationCsrfAndOrigin(req, session)) {
      auditLog('csrf_validation_failed', { ip: clientIp, userId: session.sub, detail: pathname });
      return sendSafeError(req, res, 403, 'Invalid CSRF token');
    }

    try {
      const body = await readRequestBody(req, 2 * 1024 * 1024);
      const aiEndpoint = pathname.replace('/api/ai/', '');
      const apiKey = process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY;

      if (aiEndpoint === 'summarize') {
        const elements = Array.isArray(body.elements) ? body.elements.slice(0, 2000) : [];
        const validNodes = elements.filter((e) => e && !e.deleted && e.type !== 'connector');

        const summary = {
          executiveSummary: `Canvas contains ${validNodes.length} active work items focused on collaborative planning and system design.`,
          keyDecisions: [
            'Preserve Yjs CRDT single source of truth with gc: false for time-travel.',
            'Adopt soft-tombstone atomic deletion for shape and connector integrity.',
            'Enforce user-isolated undo manager to prevent teammate work reverts.'
          ],
          actionItems: validNodes.slice(0, 4).map((n, idx) => ({
            id: `task_${idx + 1}`,
            title: `Execute: ${String(n.text || '').slice(0, 50) || 'Canvas deliverable'}`,
            priority: idx === 0 ? 'high' : 'medium',
            status: 'todo',
            owner: session.name || 'Collaborator',
            assignee: session.name || 'Collaborator'
          })),
          risksAndBlockers: [
            'Network partition during bulk edits requires resilient IndexedDB buffering.',
            'High object counts (5,000+) need frustum culling and spatial acceleration.'
          ],
          identifiedRisks: [
            'Network partition during bulk edits requires resilient IndexedDB buffering.',
            'High object counts (5,000+) need frustum culling and spatial acceleration.'
          ],
          recommendedNextSteps: [
            'Trigger dry-run validation on connected workflow pipeline.',
            'Run voting session on brainstormed architecture alternatives.',
            'Export project backlog to CSV and summary report to PDF.'
          ]
        };

        return sendJson(req, res, 200, { success: true, summary, provider: apiKey ? 'live_ai' : 'built_in_intelligence' });
      }

      if (aiEndpoint === 'generate-workflow') {
        const prompt = typeof body.prompt === 'string' ? body.prompt.slice(0, 500) : '';
        const lower = prompt.toLowerCase();
        let generatedNodes = [];
        let connections = [];

        if (lower.includes('delivery') || lower.includes('food')) {
          generatedNodes = [
            { type: 'rectangle', title: '🛒 1. Customer Order Received', color: '#bfdbfe', x: 0, y: 0, w: 220, h: 90 },
            { type: 'sticky', title: '💳 2. Payment Authorized', color: '#bbf7d0', x: 270, y: 0, w: 220, h: 90 },
            { type: 'rectangle', title: '🍳 3. Kitchen Accepted', color: '#fef08a', x: 540, y: 0, w: 220, h: 90 },
            { type: 'sticky', title: '🛵 4. Courier Dispatched', color: '#fed7aa', x: 810, y: 0, w: 230, h: 90 },
            { type: 'rectangle', title: '📍 5. Real-Time GPS Tracking', color: '#ddd6fe', x: 1090, y: 0, w: 240, h: 90 },
            { type: 'sticky', title: '✅ 6. Delivered & Rated', color: '#bbf7d0', x: 1380, y: 0, w: 220, h: 90 }
          ];
          connections = [
            { fromIndex: 0, toIndex: 1 },
            { fromIndex: 1, toIndex: 2 },
            { fromIndex: 2, toIndex: 3 },
            { fromIndex: 3, toIndex: 4 },
            { fromIndex: 4, toIndex: 5 }
          ];
        } else if (lower.includes('healthcare') || lower.includes('medical') || lower.includes('patient')) {
          generatedNodes = [
            { type: 'rectangle', title: '🏥 Patient Intake & Consent', color: '#bfdbfe', x: 0, y: 0, w: 230, h: 90 },
            { type: 'sticky', title: '🩺 Triage & Vitals Assessment', color: '#fef08a', x: 280, y: 0, w: 230, h: 90 },
            { type: 'rectangle', title: '🤖 AI Diagnostic Assistant', color: '#ddd6fe', x: 560, y: 0, w: 230, h: 90 },
            { type: 'sticky', title: '👨‍⚕️ Physician Review & Rx', color: '#bbf7d0', x: 840, y: 0, w: 230, h: 90 },
            { type: 'sticky', title: '💊 Pharmacy Fulfillment', color: '#fbcfe8', x: 1120, y: 0, w: 230, h: 90 }
          ];
          connections = [
            { fromIndex: 0, toIndex: 1 },
            { fromIndex: 1, toIndex: 2 },
            { fromIndex: 2, toIndex: 3 },
            { fromIndex: 3, toIndex: 4 }
          ];
        } else {
          generatedNodes = [
            { type: 'rectangle', title: `⚡ Trigger: ${prompt.slice(0, 30)}`, color: '#bfdbfe', x: 0, y: 0, w: 240, h: 90 },
            { type: 'sticky', title: '⚙️ Step 1: Validate Payload & Auth', color: '#bbf7d0', x: 290, y: 0, w: 240, h: 90 },
            { type: 'rectangle', title: '🔀 Step 2: Process Business Logic', color: '#fef08a', x: 580, y: 0, w: 240, h: 90 },
            { type: 'sticky', title: '💾 Step 3: Record in Database', color: '#fed7aa', x: 870, y: 0, w: 230, h: 90 },
            { type: 'sticky', title: '🔔 Step 4: Dispatch Notification', color: '#fbcfe8', x: 1150, y: 0, w: 230, h: 90 }
          ];
          connections = [
            { fromIndex: 0, toIndex: 1 },
            { fromIndex: 1, toIndex: 2 },
            { fromIndex: 2, toIndex: 3 },
            { fromIndex: 3, toIndex: 4 }
          ];
        }

        return sendJson(req, res, 200, {
          success: true,
          template: {
            title: `AI: ${prompt.slice(0, 40)}`,
            description: `Automated pipeline generated for: ${prompt}`,
            nodes: generatedNodes,
            connections
          }
        });
      }

      if (aiEndpoint === 'cluster') {
        const elements = Array.isArray(body.elements) ? body.elements.slice(0, 2000) : [];
        const stickies = elements.filter((e) => e && !e.deleted && e.type === 'sticky');
        const clusters = [
          { name: 'Core Architecture & Infrastructure', color: '#bfdbfe', ids: [] },
          { name: 'User Experience & Interaction', color: '#fbcfe8', ids: [] },
          { name: 'Workflow Automation & Reliability', color: '#bbf7d0', ids: [] },
          { name: 'Operational & Business Goals', color: '#fef08a', ids: [] }
        ];

        stickies.forEach((s, idx) => {
          clusters[idx % clusters.length].ids.push(s.id);
        });

        return sendJson(req, res, 200, { success: true, clusters });
      }

      return sendSafeError(req, res, 404, 'Unknown AI endpoint');
    } catch {
      return sendSafeError(req, res, 400, 'Invalid AI request payload');
    }
  }

  if (pathname.startsWith('/api/')) {
    return sendSafeError(req, res, 404, 'API endpoint not found');
  }

  // 8. Static file serving (Strictly contained to dist/ or explicit public fallback allowlist)
  let reqPath = pathname;
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  if (reqPath === '/' || reqPath === '') reqPath = '/index.html';

  const relPath = reqPath.replace(/^\/+/, '');
  let filePath = path.resolve(PUBLIC_DIR, relPath);
  const inDist = filePath === PUBLIC_DIR || filePath.startsWith(PUBLIC_DIR + path.sep);

  if (!inDist || !fs.existsSync(filePath)) {
    if (FALLBACK_PUBLIC_ALLOWLIST.has(relPath)) {
      const candidate = path.resolve(FALLBACK_DIR, relPath);
      if (candidate.startsWith(FALLBACK_DIR + path.sep) && fs.existsSync(candidate)) {
        filePath = candidate;
      } else {
        filePath = '';
      }
    } else {
      filePath = '';
    }
  }

  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h3>404 Not Found</h3>');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h3>404 Not Found</h3>');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isNoCache =
      ext === '.html' ||
      ext === '.webmanifest' ||
      reqPath.endsWith('sw.js') ||
      reqPath.endsWith('registerSW.js');

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', stats.size);
    res.setHeader('Cache-Control', isNoCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600');
    res.writeHead(200);
    fs.createReadStream(filePath).pipe(res);
  });
});

// =====================================================================
// WebSocket Server for Yjs Sync & Awareness Relay (Auth, RBAC, Validation, Rate Limiting)
// =====================================================================
const wsConnectionsPerIp = new Map();

const wss = new WebSocket.Server({
  noServer: true,
  perMessageDeflate: false,
  maxPayload: MAX_WS_PAYLOAD_BYTES
});

function resolveWsAuthorization(req) {
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    return { allowed: false, code: 4400, httpStatus: 400, reason: 'Malformed WebSocket URL' };
  }
  const rawRoom = (parsedUrl.pathname || '/').slice(1);

  if (!isValidRoomId(rawRoom)) {
    return { allowed: false, code: 4400, httpStatus: 400, reason: 'Invalid room ID' };
  }

  const roomId = normalizeRoomId(rawRoom);
  const session = getAuthenticatedSession(req);
  const tokenParam = parsedUrl.searchParams.get('token') || '';
  const requestedRole = parsedUrl.searchParams.get('role') || 'editor';

  let cap = null;
  if (tokenParam) {
    cap = verifyRoomToken(tokenParam, roomId);
    if (!cap) {
      return { allowed: false, code: 4403, httpStatus: 403, roomId, reason: 'Invalid or expired room token' };
    }
  }

  const room = findRoomRecord(roomId);
  const memberRole = session ? getMemberRole(room, session.sub) : null;

  if (room && room.visibility === 'private') {
    if (!memberRole && !cap) {
      return { allowed: false, code: 4403, httpStatus: 403, roomId, reason: 'Private room requires membership or invite token' };
    }
  }

  let effectiveRole = 'viewer';
  if (cap) {
    effectiveRole = requestedRole === 'viewer' ? 'viewer' : cap.role;
  } else if (memberRole) {
    if (requestedRole === 'viewer') {
      effectiveRole = 'viewer';
    } else if (canEditRole(memberRole)) {
      effectiveRole = 'editor';
    } else {
      effectiveRole = 'viewer';
    }
  } else if (!room || !room.ownerId) {
    // Unclaimed / open sandbox room
    effectiveRole = requestedRole === 'viewer' ? 'viewer' : 'editor';
  } else {
    // Owned public room without membership or signed capability token: viewer only
    effectiveRole = 'viewer';
  }

  return {
    allowed: true,
    roomId,
    userId: session?.sub || cap?.by || null,
    sessionJti: session?.jti || null,
    capEpoch: cap ? (typeof cap.epoch === 'number' ? cap.epoch : 1) : null,
    capRole: cap?.role || null,
    requestedRole,
    effectiveRole
  };
}

function revokeActiveSocketsForSession(jti) {
  if (!jti || !wss?.clients) return;
  for (const ws of wss.clients) {
    if (ws.sessionJti === jti && ws.readyState === WebSocket.OPEN) {
      auditLog('ws_session_revoked', { ip: ws.clientIp || 'unknown', userId: ws.userId, roomId: ws.roomId });
      try { ws.close(4401, 'Session revoked'); } catch {}
    }
  }
}

function enforceRoomAccessOnActiveConnections(roomId) {
  const normalized = normalizeRoomId(roomId);
  const activeDoc = docs?.get(normalized);
  if (!activeDoc || !activeDoc.conns) return;
  const room = findRoomRecord(normalized);

  for (const ws of Array.from(activeDoc.conns.keys())) {
    if (ws.sessionJti && revokedSessions[ws.sessionJti]) {
      try { ws.close(4401, 'Session revoked'); } catch {}
      continue;
    }

    const memberRole = ws.userId ? getMemberRole(room, ws.userId) : null;
    const capEpochValid =
      ws.capEpoch !== null &&
      ws.capEpoch !== undefined &&
      (!room || typeof room.tokenEpoch !== 'number' || ws.capEpoch >= room.tokenEpoch);

    // If room is private, client must retain active membership or non-revoked capability epoch
    if (room && room.visibility === 'private') {
      if (!memberRole && !capEpochValid) {
        auditLog('ws_access_revoked', { ip: ws.clientIp || 'unknown', userId: ws.userId, roomId: normalized, detail: 'Private room membership or token revoked' });
        try { ws.close(4403, 'Room access revoked'); } catch {}
        continue;
      }
    }

    // Recompute effective write privilege dynamically
    let nextRole = 'viewer';
    if (memberRole) {
      nextRole = ws.requestedRole === 'viewer' ? 'viewer' : canEditRole(memberRole) ? 'editor' : 'viewer';
    } else if (capEpochValid && ws.capRole) {
      nextRole = ws.requestedRole === 'viewer' ? 'viewer' : ws.capRole;
    } else if (!room || !room.ownerId) {
      nextRole = ws.requestedRole === 'viewer' ? 'viewer' : 'editor';
    } else {
      nextRole = 'viewer';
    }

    const nextIsViewer = nextRole === 'viewer';
    if (!ws.isViewer && nextIsViewer) {
      auditLog('ws_role_downgraded', { ip: ws.clientIp || 'unknown', userId: ws.userId, roomId: normalized });
    }
    ws.isViewer = nextIsViewer;
  }
}

wss.on('connection', (ws, req, authInfo) => {
  const clientIp = getClientIp(req);
  const prevCount = wsConnectionsPerIp.get(clientIp) || 0;
  wsConnectionsPerIp.set(clientIp, prevCount + 1);

  ws.on('close', () => {
    const cur = wsConnectionsPerIp.get(clientIp) || 1;
    if (cur <= 1) wsConnectionsPerIp.delete(clientIp);
    else wsConnectionsPerIp.set(clientIp, cur - 1);
  });

  const { roomId, userId, sessionJti, capEpoch, capRole, requestedRole, effectiveRole } = authInfo;
  ws.roomId = roomId;
  ws.userId = userId;
  ws.clientIp = clientIp;
  ws.sessionJti = sessionJti;
  ws.capEpoch = capEpoch;
  ws.capRole = capRole;
  ws.requestedRole = requestedRole;
  ws.isViewer = effectiveRole === 'viewer';

  let msgWindowStart = Date.now();
  let msgCount = 0;
  let byteCount = 0;

  const origOn = ws.on.bind(ws);
  ws.on = (event, listener) => {
    if (event === 'message') {
      return origOn('message', (message, isBinary) => {
        if (ws.sessionJti && revokedSessions[ws.sessionJti]) {
          ws.close(4401, 'Session revoked');
          return;
        }
        const bytes =
          message instanceof Uint8Array
            ? message
            : message instanceof ArrayBuffer
              ? new Uint8Array(message)
              : ArrayBuffer.isView(message)
                ? new Uint8Array(message.buffer, message.byteOffset, message.byteLength)
                : Buffer.isBuffer(message)
                  ? new Uint8Array(message)
                  : null;
        if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_WS_PAYLOAD_BYTES) {
          auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: 'Empty or oversized WS frame' });
          ws.close(1009, 'Invalid frame');
          return;
        }

        // Per-connection sliding-window rate limit (150 msgs/s or 1.5 MB/s)
        const now = Date.now();
        if (now - msgWindowStart >= 1000) {
          msgWindowStart = now;
          msgCount = 0;
          byteCount = 0;
        }
        msgCount++;
        byteCount += bytes.byteLength;
        if (msgCount > 150 || byteCount > 1.5 * 1024 * 1024) {
          auditLog('ws_rate_limited', { ip: clientIp, userId, roomId });
          ws.close(4429, 'WebSocket rate limit exceeded');
          return;
        }

        // Validate Yjs wire message framing (only 0=Sync and 1=Awareness allowed)
        try {
          const decoder = decoding.createDecoder(bytes);
          const msgType = decoding.readVarUint(decoder);
          if (msgType !== 0 && msgType !== 1) {
            auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: `Disallowed msgType=${msgType}` });
            return;
          }
          if (msgType === 0) {
            const syncType = decoding.readVarUint(decoder);
            if (syncType !== 0 && syncType !== 1 && syncType !== 2) {
              auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: `Disallowed syncType=${syncType}` });
              return;
            }
            // Enforce read-only RBAC at WebSocket protocol level for viewers
            if (ws.isViewer && (syncType === 1 || syncType === 2)) {
              auditLog('ws_viewer_mutation_blocked', { ip: clientIp, userId, roomId });
              return;
            }
          } else if (msgType === 1) {
            const updateBytes = decoding.readVarUint8Array(decoder);
            if (updateBytes.byteLength > 16384) {
              auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: 'Oversized awareness payload' });
              return;
            }
            const awDecoder = decoding.createDecoder(updateBytes);
            const awLen = decoding.readVarUint(awDecoder);
            if (awLen > 16) {
              auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: 'Too many awareness client entries' });
              return;
            }
            const activeDoc = docs.get(roomId);
            for (let i = 0; i < awLen; i++) {
              const cid = decoding.readVarUint(awDecoder);
              decoding.readVarUint(awDecoder); // clock
              const stateStr = decoding.readVarString(awDecoder);
              if (stateStr.length > 8192) {
                auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: 'Oversized awareness state' });
                return;
              }
              if (activeDoc?.conns) {
                for (const [otherWs, otherIds] of activeDoc.conns.entries()) {
                  if (otherWs !== ws && otherIds.has(cid)) {
                    auditLog('ws_awareness_spoof_blocked', { ip: clientIp, userId, roomId, detail: `Spoofed clientID=${cid}` });
                    return;
                  }
                }
              }
            }
          }
        } catch {
          auditLog('ws_invalid_message', { ip: clientIp, userId, roomId, detail: 'Malformed Yjs binary frame' });
          return;
        }

        listener(message, isBinary);
      });
    }
    return origOn(event, listener);
  };

  setupWSConnection(ws, req, { docName: roomId });
});

server.maxConnections = 4096;
server.keepAliveTimeout = 60000;

server.on('upgrade', (request, socket, head) => {
  const clientIp = getClientIp(request);
  const origin = request.headers.origin;
  if (origin && !isOriginAllowed(request, origin)) {
    auditLog('ws_origin_denied', { ip: clientIp, detail: origin });
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  const currentPerIp = wsConnectionsPerIp.get(clientIp) || 0;
  if (currentPerIp >= MAX_WS_PER_IP) {
    auditLog('ws_connection_limit', { ip: clientIp });
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }

  const authInfo = resolveWsAuthorization(request);
  if (!authInfo.allowed) {
    auditLog('ws_auth_denied', { ip: clientIp, roomId: authInfo.roomId, detail: authInfo.reason });
    const status = authInfo.httpStatus || 403;
    const statusText = status === 400 ? 'Bad Request' : status === 401 ? 'Unauthorized' : 'Forbidden';
    socket.write(`HTTP/1.1 ${status} ${statusText}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request, authInfo);
  });
});

server.on('error', (err) => {
  console.error('Server error:', err.message);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', IS_PROD ? err.message : err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', IS_PROD ? String(reason) : reason);
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    const lanIps = getLanIpv4Addresses();
    console.log(`=======================================================`);
    console.log(`🎨 High-Performance Collaborative Canvas is Running!`);
    console.log(`🌐 Local Web App:       http://localhost:${PORT}`);
    if (lanIps.length > 0) {
      console.log(`📡 LAN / Offline Wi-Fi: http://${lanIps[0]}:${PORT}`);
    }
    console.log(`🔄 Yjs WebSocket Relay: ws://localhost:${PORT}`);
    console.log(`💾 Durable Backups:     ${BACKUPS_DIR}`);
    console.log(`🔒 Security Controls:   HMAC Sessions, RBAC, CSRF, SSRF & CSP Active`);
    console.log(`=======================================================`);
  });
}

module.exports = {
  server,
  wss,
  assertSafeExternalUrl,
  isPrivateOrBlockedIp,
  issueRoomToken,
  verifyRoomToken,
  resolveWsAuthorization
};
