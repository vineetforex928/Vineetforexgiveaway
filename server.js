'use strict';
/* VINEETFOREX Giveaway - standalone server (no framework, only `pg` for production DB).
   Production: set DATABASE_URL (Neon free Postgres) -> data survives restarts.
   Local dev without DATABASE_URL: falls back to a local SQLite file (node:sqlite). */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const FIRMS = ['Shark Funded','Vest Market','Pipstone Capital','Funding Pips','FTM (Funded Trader Market)','Zeno Traders','Investabl'];
const MAX_PROOF_BYTES = 3 * 1024 * 1024; // 3 MB

/* ---------------- Database layer (Postgres in production, SQLite locally) ---------------- */
let db; // { q(sql, params) -> rows, kind }
async function initDb() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    db = { kind: 'postgres', q: async (sql, p = []) => (await pool.query(sql, p)).rows };
    await db.q(`CREATE TABLE IF NOT EXISTS admin_auth (id INT PRIMARY KEY, password_hash TEXT NOT NULL)`);
    await db.q(`CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at TIMESTAMPTZ NOT NULL)`);
    await db.q(`CREATE TABLE IF NOT EXISTS giveaways (id SERIAL PRIMARY KEY, title TEXT NOT NULL, prize TEXT NOT NULL, ends_at TIMESTAMPTZ NOT NULL, winners_count INT NOT NULL DEFAULT 1, rules TEXT NOT NULL DEFAULT '', registration_link TEXT NOT NULL DEFAULT '', entries_open BOOLEAN NOT NULL DEFAULT TRUE, is_active BOOLEAN NOT NULL DEFAULT TRUE, winners_display_hours INT NOT NULL DEFAULT 12, announced_at TIMESTAMPTZ, winners_hidden BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    // Backward-compatible migration for existing Neon databases.
    await db.q(`ALTER TABLE giveaways ADD COLUMN IF NOT EXISTS registration_link TEXT NOT NULL DEFAULT ''`);
    // Winners display window: 12 hours by default (0 = show always).
    await db.q(`ALTER TABLE giveaways ADD COLUMN IF NOT EXISTS winners_display_hours INT NOT NULL DEFAULT 12`);
    await db.q(`ALTER TABLE giveaways ADD COLUMN IF NOT EXISTS announced_at TIMESTAMPTZ`);
    await db.q(`ALTER TABLE giveaways ADD COLUMN IF NOT EXISTS winners_hidden BOOLEAN NOT NULL DEFAULT FALSE`);
    await db.q(`CREATE TABLE IF NOT EXISTS entries (id SERIAL PRIMARY KEY, giveaway_id INT NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE, full_name TEXT, email TEXT, discord_username TEXT NOT NULL, username_lower TEXT NOT NULL, firm TEXT NOT NULL, proof BYTEA NOT NULL, proof_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(giveaway_id, username_lower))`);
    // Backward-compatible migration: name/email are nullable so entries
    // submitted before these fields existed keep working.
    await db.q(`ALTER TABLE entries ADD COLUMN IF NOT EXISTS full_name TEXT`);
    await db.q(`ALTER TABLE entries ADD COLUMN IF NOT EXISTS email TEXT`);
    await db.q(`CREATE TABLE IF NOT EXISTS winners (id SERIAL PRIMARY KEY, giveaway_id INT NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE, entry_id INT NOT NULL REFERENCES entries(id) ON DELETE CASCADE, announced BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const file = process.env.SQLITE_PATH || path.join(__dirname, 'local-data.sqlite');
    const sq = new DatabaseSync(file);
    sq.exec(`CREATE TABLE IF NOT EXISTS admin_auth (id INTEGER PRIMARY KEY, password_hash TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS giveaways (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, prize TEXT NOT NULL, ends_at TEXT NOT NULL, winners_count INTEGER NOT NULL DEFAULT 1, rules TEXT NOT NULL DEFAULT '', registration_link TEXT NOT NULL DEFAULT '', entries_open INTEGER NOT NULL DEFAULT 1, is_active INTEGER NOT NULL DEFAULT 1, winners_display_hours INTEGER NOT NULL DEFAULT 12, announced_at TEXT, winners_hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY AUTOINCREMENT, giveaway_id INTEGER NOT NULL, full_name TEXT, email TEXT, discord_username TEXT NOT NULL, username_lower TEXT NOT NULL, firm TEXT NOT NULL, proof BLOB NOT NULL, proof_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(giveaway_id, username_lower));
      CREATE TABLE IF NOT EXISTS winners (id INTEGER PRIMARY KEY AUTOINCREMENT, giveaway_id INTEGER NOT NULL, entry_id INTEGER NOT NULL, announced INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));`);
    // Backward-compatible migration for existing local SQLite databases.
    const cols = sq.prepare('PRAGMA table_info(giveaways)').all().map(c => c.name);
    if (!cols.includes('registration_link')) sq.exec(`ALTER TABLE giveaways ADD COLUMN registration_link TEXT NOT NULL DEFAULT ''`);
    if (!cols.includes('winners_display_hours')) sq.exec(`ALTER TABLE giveaways ADD COLUMN winners_display_hours INTEGER NOT NULL DEFAULT 12`);
    if (!cols.includes('announced_at')) sq.exec(`ALTER TABLE giveaways ADD COLUMN announced_at TEXT`);
    if (!cols.includes('winners_hidden')) sq.exec(`ALTER TABLE giveaways ADD COLUMN winners_hidden INTEGER NOT NULL DEFAULT 0`);
    const entryCols = sq.prepare('PRAGMA table_info(entries)').all().map(c => c.name);
    if (!entryCols.includes('full_name')) sq.exec(`ALTER TABLE entries ADD COLUMN full_name TEXT`);
    if (!entryCols.includes('email')) sq.exec(`ALTER TABLE entries ADD COLUMN email TEXT`);
    const conv = (sql) => { let i = 0; return sql.replace(/\$\d+/g, () => '?'); };
    db = { kind: 'sqlite', q: async (sql, p = []) => {
      const stmt = sq.prepare(conv(sql).replace(/RETURNING id/i, ''));
      const params = p.map(v => (v instanceof Buffer ? new Uint8Array(v) : (typeof v === 'boolean' ? (v ? 1 : 0) : v)));
      if (/^\s*SELECT/i.test(sql)) return stmt.all(...params);
      const r = stmt.run(...params);
      return /RETURNING id/i.test(sql) ? [{ id: Number(r.lastInsertRowid) }] : [];
    }};
    console.warn('[warn] DATABASE_URL not set - using local SQLite file. On Render free tier this data would be LOST on restart; set DATABASE_URL (Neon) in production.');
  }
  // Backfill: winners announced before this feature get their display
  // window starting from this boot, instead of vanishing immediately.
  await db.q('UPDATE giveaways SET announced_at = $1 WHERE announced_at IS NULL AND id IN (SELECT giveaway_id FROM winners WHERE announced = $2)',
    [new Date().toISOString(), db.kind === 'postgres' ? true : 1]);
  // Seed admin password from env on first boot (owner chooses it in hosting settings).
  const existing = await db.q('SELECT id FROM admin_auth WHERE id = 1');
  if (!existing.length && process.env.ADMIN_PASSWORD) {
    await db.q('INSERT INTO admin_auth (id, password_hash) VALUES (1, $1)', [hashPassword(process.env.ADMIN_PASSWORD)]);
    console.log('[ok] Admin password set from ADMIN_PASSWORD.');
  }
}
const bool = (v) => v === true || v === 1 || v === '1' || v === 'true';

/* ---------------- Security helpers ---------------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(pw, stored) {
  try {
    const [, salt, hash] = stored.split('$');
    const calc = crypto.scryptSync(pw, salt, 64);
    return crypto.timingSafeEqual(calc, Buffer.from(hash, 'hex'));
  } catch { return false; }
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// simple login rate-limit (per IP)
const loginFails = new Map();
function loginBlocked(ip) { const r = loginFails.get(ip); return r && r.count >= 8 && Date.now() - r.at < 15 * 60 * 1000; }
function loginFailed(ip) { const r = loginFails.get(ip) || { count: 0, at: Date.now() }; r.count++; r.at = Date.now(); loginFails.set(ip, r); }
// simple entry-status rate-limit (per IP): max 30 checks per 10 minutes
const statusHits = new Map();
function statusBlocked(ip) {
  const now = Date.now();
  const hits = (statusHits.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  hits.push(now); statusHits.set(ip, hits);
  return hits.length > 30;
}

/* ---------------- HTTP helpers ---------------- */
function sendJson(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}
function readBody(req, limit = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too-large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJson(req) { const t = await readBody(req); return t ? JSON.parse(t) : {}; }
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
async function isAdmin(req) {
  const token = cookies(req).vf_admin;
  if (!token) return false;
  const rows = await db.q('SELECT expires_at FROM sessions WHERE token_hash = $1', [sha256(token)]);
  return rows.length && new Date(rows[0].expires_at).getTime() > Date.now();
}
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
// Registration link: empty (placeholder shown publicly) or a valid http/https URL.
function validRegistrationLink(s) {
  if (!s) return true;
  if (s.length > 500) return false;
  try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:'; }
  catch { return false; }
}

function detectImage(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return null;
}

async function currentGiveaway() {
  const rows = await db.q('SELECT * FROM giveaways WHERE is_active = $1 ORDER BY id DESC LIMIT 1', [db.kind === 'postgres' ? true : 1]);
  return rows[0] || null;
}
const WINNERS_DISPLAY_OPTIONS = [6, 12, 24, 72, 0]; // hours; 0 = Always. Default 12.
function winnersDisplayHours(g) {
  const h = Number(g && g.winners_display_hours);
  return WINNERS_DISPLAY_OPTIONS.includes(h) ? h : 12;
}
// Winners are public only for the current giveaway, after announce, unless
// hidden by admin, and only inside the display window (timer starts at
// announce). Data is never deleted when the window expires.
function winnersVisibleUntil(g) {
  if (!g || !g.announced_at) return null;
  const h = winnersDisplayHours(g);
  if (h === 0) return null; // Always
  return new Date(new Date(g.announced_at).getTime() + h * 3600 * 1000).toISOString();
}
function winnersAreVisible(g) {
  if (!g || !g.announced_at || bool(g.winners_hidden)) return false;
  const until = winnersVisibleUntil(g);
  return !until || new Date(until).getTime() > Date.now();
}
function publicGiveaway(g) {
  if (!g) return null;
  return { id: g.id, title: g.title, prize: g.prize, endsAt: new Date(g.ends_at).toISOString(), winnersCount: g.winners_count, rules: g.rules, registrationLink: g.registration_link || '', entriesOpen: bool(g.entries_open) && new Date(g.ends_at).getTime() > Date.now(), winnersDisplayHours: winnersDisplayHours(g) };
}

/* ---------------- Routes ---------------- */
async function handleApi(req, res, url) {
  const p = url.pathname, m = req.method;
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  if (p === '/api/public' && m === 'GET') {
    const g = await currentGiveaway();
    // Only the current giveaway's winners, and only inside the display
    // window. A new giveaway starts with a fresh (empty) winners area;
    // expired/hidden winners stay saved for admin, just not public.
    let winners = [];
    if (g && winnersAreVisible(g)) {
      winners = await db.q(`SELECT w.id, e.discord_username, e.firm, g.title AS giveaway_title, g.prize
        FROM winners w JOIN entries e ON e.id = w.entry_id JOIN giveaways g ON g.id = w.giveaway_id
        WHERE w.announced = $1 AND w.giveaway_id = $2 ORDER BY w.id ASC LIMIT 50`, [db.kind === 'postgres' ? true : 1, g.id]);
    }
    return sendJson(res, 200, { giveaway: publicGiveaway(g), firms: FIRMS,
      winners: winners.map(w => ({ discordUsername: w.discord_username, firm: w.firm, giveawayTitle: w.giveaway_title, prize: w.prize })) });
  }

  if (p === '/api/entries' && m === 'POST') {
    const body = await readJson(req).catch(() => null);
    if (!body) return sendJson(res, 400, { error: 'Invalid request.' });
    const fullName = String(body.fullName ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const username = clean(body.discordUsername, 64);
    const firm = clean(body.firm, 64);
    if (fullName.length < 2 || fullName.length > 80) return sendJson(res, 400, { error: 'Please enter your full name.' });
    if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    if (!/^[A-Za-z0-9._# -]{2,64}$/.test(username)) return sendJson(res, 400, { error: 'Please enter a valid Discord username.' });
    if (!FIRMS.includes(firm)) return sendJson(res, 400, { error: 'Please choose your prop firm.' });
    const g = await currentGiveaway();
    if (!g || !bool(g.entries_open) || new Date(g.ends_at).getTime() <= Date.now())
      return sendJson(res, 400, { error: 'Entries are closed right now.' });
    const b64 = String(body.proofBase64 || '').replace(/^data:[^;]+;base64,/, '');
    if (!b64) return sendJson(res, 400, { error: 'Proof screenshot is required.' });
    let proof; try { proof = Buffer.from(b64, 'base64'); } catch { return sendJson(res, 400, { error: 'Proof screenshot could not be read.' }); }
    if (!proof.length || proof.length > MAX_PROOF_BYTES) return sendJson(res, 400, { error: 'Proof screenshot must be under 3 MB.' });
    const type = detectImage(proof);
    if (!type) return sendJson(res, 400, { error: 'Proof must be an image (PNG, JPG, WEBP or GIF).' });
    try {
      await db.q('INSERT INTO entries (giveaway_id, full_name, email, discord_username, username_lower, firm, proof, proof_type) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [g.id, fullName, email, username, username.toLowerCase(), firm, proof, type]);
    } catch (e) {
      if (/unique|duplicate/i.test(e.message)) return sendJson(res, 409, { error: 'This Discord username has already entered this giveaway.' });
      throw e;
    }
    return sendJson(res, 201, { ok: true, message: 'Entry submitted successfully. Good luck!' });
  }

  if (p === '/api/status' && m === 'GET') {
    if (statusBlocked(ip)) return sendJson(res, 429, { error: 'Too many checks. Please try again in a few minutes.' });
    const username = String(url.searchParams.get('username') ?? '').trim();
    if (username.length > 64 || !/^[A-Za-z0-9._# -]{2,64}$/.test(username)) return sendJson(res, 400, { error: 'Please enter a valid Discord username.' });
    const g = await currentGiveaway();
    if (!g) return sendJson(res, 200, { status: 'no_giveaway' });
    const rows = await db.q('SELECT status FROM entries WHERE giveaway_id = $1 AND username_lower = $2', [g.id, username.toLowerCase()]);
    if (!rows.length) return sendJson(res, 200, { status: 'not_found' });
    const status = ['pending', 'approved', 'rejected'].includes(rows[0].status) ? rows[0].status : 'pending';
    return sendJson(res, 200, { status });
  }

  /* ---- Admin ---- */
  if (p === '/api/admin/login' && m === 'POST') {
    if (loginBlocked(ip)) return sendJson(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const body = await readJson(req).catch(() => ({}));
    const rows = await db.q('SELECT password_hash FROM admin_auth WHERE id = 1');
    if (!rows.length) return sendJson(res, 400, { error: 'Admin password is not set yet. Set ADMIN_PASSWORD in hosting settings and restart.' });
    if (!verifyPassword(String(body.password || ''), rows[0].password_hash)) { loginFailed(ip); return sendJson(res, 401, { error: 'Incorrect password.' }); }
    loginFails.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    await db.q('INSERT INTO sessions (token_hash, expires_at) VALUES ($1,$2)', [sha256(token), expires]);
    const secure = (req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': `vf_admin=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secure}` });
  }
  if (!p.startsWith('/api/admin/')) return sendJson(res, 404, { error: 'Not found.' });
  if (!(await isAdmin(req))) return sendJson(res, 401, { error: 'Please log in as admin.' });

  if (p === '/api/admin/logout' && m === 'POST') {
    const token = cookies(req).vf_admin;
    if (token) await db.q('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'vf_admin=; HttpOnly; Path=/; Max-Age=0' });
  }
  if (p === '/api/admin/password' && m === 'POST') {
    const body = await readJson(req).catch(() => ({}));
    const pw = String(body.newPassword || '');
    if (pw.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    const rows = await db.q('SELECT id FROM admin_auth WHERE id = 1');
    if (rows.length) await db.q('UPDATE admin_auth SET password_hash = $1 WHERE id = 1', [hashPassword(pw)]);
    else await db.q('INSERT INTO admin_auth (id, password_hash) VALUES (1,$1)', [hashPassword(pw)]);
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/admin/state' && m === 'GET') {
    const giveaways = await db.q('SELECT * FROM giveaways ORDER BY id DESC');
    const entries = await db.q('SELECT id, giveaway_id, full_name, email, discord_username, firm, status, created_at FROM entries ORDER BY id ASC');
    const winners = await db.q(`SELECT w.id, w.giveaway_id, w.announced, e.discord_username, e.firm FROM winners w JOIN entries e ON e.id = w.entry_id ORDER BY w.id`);
    // Number entries 1,2,3... per giveaway in the order they entered, and
    // count totals so admin/sir can see the full list at a glance.
    const perGiveaway = {}, counts = { total: 0, approved: 0, pending: 0, rejected: 0 };
    const numbered = entries.map(e => {
      perGiveaway[e.giveaway_id] = perGiveaway[e.giveaway_id] || { n: 0, total: 0, approved: 0, pending: 0, rejected: 0 };
      const c = perGiveaway[e.giveaway_id];
      c.n++; c.total++; counts.total++;
      if (counts[e.status] !== undefined) { counts[e.status]++; c[e.status]++; }
      return { id: e.id, number: c.n, giveawayId: e.giveaway_id, fullName: e.full_name || '', email: e.email || '', discordUsername: e.discord_username, firm: e.firm, status: e.status, createdAt: e.created_at, proofUrl: `/api/admin/entries/${e.id}/proof` };
    });
    return sendJson(res, 200, {
      giveaways: giveaways.map(g => ({ ...publicGiveaway(g), entriesOpenRaw: bool(g.entries_open), isActive: bool(g.is_active),
        announcedAt: g.announced_at ? new Date(g.announced_at).toISOString() : null,
        winnersHidden: bool(g.winners_hidden), winnersVisible: winnersAreVisible(g),
        winnersVisibleUntil: winnersVisibleUntil(g),
        entryCounts: perGiveaway[g.id] ? { total: perGiveaway[g.id].total, approved: perGiveaway[g.id].approved, pending: perGiveaway[g.id].pending, rejected: perGiveaway[g.id].rejected } : { total: 0, approved: 0, pending: 0, rejected: 0 } })),
      entries: numbered,
      entryCounts: counts,
      winners: winners.map(w => ({ id: w.id, giveawayId: w.giveaway_id, announced: bool(w.announced), discordUsername: w.discord_username, firm: w.firm })),
    });
  }
  // Live Draw presentation data (admin-only: it lists entrant names, and is
  // meant to be screen-shared by sir on livestream after admin login).
  const liveMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/live$/);
  if (liveMatch && m === 'GET') {
    const gid = Number(liveMatch[1]);
    const gRows = await db.q('SELECT * FROM giveaways WHERE id = $1', [gid]);
    if (!gRows.length) return sendJson(res, 404, { error: 'Giveaway not found.' });
    const entries = await db.q('SELECT id, discord_username, firm, status FROM entries WHERE giveaway_id = $1 ORDER BY id ASC', [gid]);
    const counts = { total: entries.length, approved: 0, pending: 0, rejected: 0 };
    const participants = [];
    entries.forEach((e, i) => {
      if (counts[e.status] !== undefined) counts[e.status]++;
      if (e.status === 'approved') participants.push({ number: i + 1, discordUsername: e.discord_username, firm: e.firm });
    });
    const winners = await db.q(`SELECT w.announced, e.discord_username, e.firm FROM winners w JOIN entries e ON e.id = w.entry_id WHERE w.giveaway_id = $1 ORDER BY w.id`, [gid]);
    return sendJson(res, 200, {
      giveaway: publicGiveaway(gRows[0]),
      entryCounts: counts,
      participants,
      winners: winners.map(w => ({ discordUsername: w.discord_username, firm: w.firm, announced: bool(w.announced) })),
      announced: winners.length > 0 && winners.every(w => bool(w.announced)),
    });
  }
  const proofMatch = p.match(/^\/api\/admin\/entries\/(\d+)\/proof$/);
  if (proofMatch && m === 'GET') {
    const rows = await db.q('SELECT proof, proof_type FROM entries WHERE id = $1', [Number(proofMatch[1])]);
    if (!rows.length) return sendJson(res, 404, { error: 'Not found.' });
    const buf = Buffer.isBuffer(rows[0].proof) ? rows[0].proof : Buffer.from(rows[0].proof);
    res.writeHead(200, { 'Content-Type': rows[0].proof_type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    return res.end(buf);
  }
  const entryStatus = p.match(/^\/api\/admin\/entries\/(\d+)\/status$/);
  if (entryStatus && m === 'POST') {
    const body = await readJson(req).catch(() => ({}));
    if (!['approved', 'rejected', 'pending'].includes(body.status)) return sendJson(res, 400, { error: 'Invalid status.' });
    await db.q('UPDATE entries SET status = $1 WHERE id = $2', [body.status, Number(entryStatus[1])]);
    return sendJson(res, 200, { ok: true });
  }
  // Delete a single entry (with its proof) — admin only.
  const entryDelete = p.match(/^\/api\/admin\/entries\/(\d+)\/delete$/);
  if (entryDelete && m === 'POST') {
    const rows = await db.q('SELECT id, discord_username FROM entries WHERE id = $1', [Number(entryDelete[1])]);
    if (!rows.length) return sendJson(res, 404, { error: 'Entry not found.' });
    await db.q('DELETE FROM winners WHERE entry_id = $1', [Number(entryDelete[1])]);
    await db.q('DELETE FROM entries WHERE id = $1', [Number(entryDelete[1])]);
    return sendJson(res, 200, { ok: true, message: `Entry of ${rows[0].discord_username} deleted.` });
  }
  // Clear/refresh all entries of one giveaway for the next giveaway:
  // deletes entries + winners/draw state, reopens entries. Other
  // giveaways are untouched. Admin only, UI confirms first.
  const clearMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/clear-entries$/);
  if (clearMatch && m === 'POST') {
    const gid = Number(clearMatch[1]);
    const gRows = await db.q('SELECT id, title FROM giveaways WHERE id = $1', [gid]);
    if (!gRows.length) return sendJson(res, 404, { error: 'Giveaway not found.' });
    const cnt = await db.q('SELECT COUNT(*) AS n FROM entries WHERE giveaway_id = $1', [gid]);
    const deleted = Number(cnt[0].n);
    await db.q('DELETE FROM winners WHERE giveaway_id = $1', [gid]);
    await db.q('DELETE FROM entries WHERE giveaway_id = $1', [gid]);
    await db.q('UPDATE giveaways SET announced_at = NULL, winners_hidden = $1, entries_open = $2 WHERE id = $3',
      [db.kind === 'postgres' ? false : 0, db.kind === 'postgres' ? true : 1, gid]);
    return sendJson(res, 200, { ok: true, deleted, message: `${deleted} entr${deleted === 1 ? 'y' : 'ies'} cleared from "${gRows[0].title}". Entries are open again for the next giveaway.` });
  }
  if (p === '/api/admin/giveaways' && m === 'POST') {
    const body = await readJson(req).catch(() => ({}));
    const title = clean(body.title, 120), prize = clean(body.prize, 200), rules = clean(body.rules, 3000);
    const registrationLink = clean(body.registrationLink, 500);
    const endsAt = new Date(body.endsAt);
    const winnersCount = Math.min(100, Math.max(1, parseInt(body.winnersCount, 10) || 1));
    const displayHours = body.winnersDisplayHours === undefined ? 12 : Number(body.winnersDisplayHours);
    if (!WINNERS_DISPLAY_OPTIONS.includes(displayHours)) return sendJson(res, 400, { error: 'Winners display time must be 6 hours, 12 hours, 24 hours, 3 days or Always.' });
    if (!title || !prize || isNaN(endsAt)) return sendJson(res, 400, { error: 'Title, prize and a valid end date are required.' });
    if (!validRegistrationLink(registrationLink)) return sendJson(res, 400, { error: 'Registration link must be a valid http:// or https:// URL, or left empty.' });
    if (body.id) {
      await db.q('UPDATE giveaways SET title=$1, prize=$2, ends_at=$3, winners_count=$4, rules=$5, registration_link=$6, entries_open=$7, is_active=$8, winners_display_hours=$9 WHERE id=$10',
        [title, prize, endsAt.toISOString(), winnersCount, rules, registrationLink, !!body.entriesOpen, body.isActive !== false, displayHours, Number(body.id)]);
      return sendJson(res, 200, { ok: true, id: Number(body.id) });
    }
    // New giveaway becomes the active one; previous giveaways stay saved.
    await db.q('UPDATE giveaways SET is_active = $1', [db.kind === 'postgres' ? false : 0]);
    const rows = await db.q('INSERT INTO giveaways (title, prize, ends_at, winners_count, rules, registration_link, entries_open, is_active, winners_display_hours) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [title, prize, endsAt.toISOString(), winnersCount, rules, registrationLink, body.entriesOpen !== false, db.kind === 'postgres' ? true : 1, displayHours]);
    return sendJson(res, 201, { ok: true, id: rows[0].id });
  }
  const drawMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/draw$/);
  if (drawMatch && m === 'POST') {
    const gid = Number(drawMatch[1]);
    const gRows = await db.q('SELECT * FROM giveaways WHERE id = $1', [gid]);
    if (!gRows.length) return sendJson(res, 404, { error: 'Giveaway not found.' });
    const announced = await db.q('SELECT id FROM winners WHERE giveaway_id = $1 AND announced = $2', [gid, db.kind === 'postgres' ? true : 1]);
    if (announced.length) return sendJson(res, 400, { error: 'Winners are already announced for this giveaway.' });
    // Double-draw guard: if winners were already drawn (but not announced),
    // refuse unless admin explicitly confirms a re-draw. Prevents an
    // accidental second click on livestream changing the winners.
    const existing = await db.q(`SELECT e.discord_username FROM winners w JOIN entries e ON e.id = w.entry_id WHERE w.giveaway_id = $1 ORDER BY w.id`, [gid]);
    const drawBody = await readJson(req).catch(() => ({}));
    if (existing.length && drawBody.confirmRedraw !== true) {
      return sendJson(res, 409, { error: 'Winners are already drawn for this giveaway. Confirm to re-draw.', alreadyDrawn: true, winners: existing.map(w => w.discord_username) });
    }
    const approved = await db.q("SELECT id, discord_username, firm FROM entries WHERE giveaway_id = $1 AND status = 'approved' ORDER BY id ASC", [gid]);
    if (!approved.length) return sendJson(res, 400, { error: 'No approved entries yet. Approve entries before the draw.' });
    // Winner count chosen at draw time (e.g. 4 approved entries -> 2 winners).
    // Omitted = the giveaway's configured count (capped at approved, as before).
    let winnersCount;
    if (drawBody.winnersCount === undefined || drawBody.winnersCount === null || drawBody.winnersCount === '') {
      winnersCount = Math.min(gRows[0].winners_count, approved.length);
    } else {
      winnersCount = Number(drawBody.winnersCount);
      if (!Number.isInteger(winnersCount) || winnersCount < 1) {
        return sendJson(res, 400, { error: 'Number of winners must be a whole number of at least 1.' });
      }
      if (winnersCount > approved.length) {
        return sendJson(res, 400, { error: `Cannot draw ${winnersCount} winners from ${approved.length} approved participant${approved.length === 1 ? '' : 's'}. Choose ${approved.length} or fewer.` });
      }
    }
    // Cryptographically secure shuffle; only approved entries can win.
    const pool = [...approved];
    for (let i = pool.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const picked = pool.slice(0, winnersCount);
    await db.q('DELETE FROM winners WHERE giveaway_id = $1', [gid]);
    for (const w of picked) await db.q('INSERT INTO winners (giveaway_id, entry_id, announced) VALUES ($1,$2,$3)', [gid, w.id, db.kind === 'postgres' ? false : 0]);
    // Store the chosen count so the public page / announce match the draw.
    await db.q('UPDATE giveaways SET winners_count = $1 WHERE id = $2', [winnersCount, gid]);
    return sendJson(res, 200, { ok: true, winnersCount, winners: picked.map(w => w.discord_username),
      winnerDetails: picked.map(w => ({ discordUsername: w.discord_username, firm: w.firm })) });
  }
  const announceMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/announce$/);
  if (announceMatch && m === 'POST') {
    const gid = Number(announceMatch[1]);
    const rows = await db.q('SELECT id FROM winners WHERE giveaway_id = $1', [gid]);
    if (!rows.length) return sendJson(res, 400, { error: 'Draw the winners first, then announce.' });
    await db.q('UPDATE winners SET announced = $1 WHERE giveaway_id = $2', [db.kind === 'postgres' ? true : 1, gid]);
    // Display-window timer starts now; un-hide in case of a re-announce.
    await db.q('UPDATE giveaways SET entries_open = $1, announced_at = $2, winners_hidden = $3 WHERE id = $4',
      [db.kind === 'postgres' ? false : 0, new Date().toISOString(), db.kind === 'postgres' ? false : 0, gid]);
    return sendJson(res, 200, { ok: true });
  }
  // Emergency reset/refresh: clear drawn/announced winners and reopen
  // entries so the draw can be done again. Entries are NOT deleted.
  const resetMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/reset-winners$/);
  if (resetMatch && m === 'POST') {
    const gid = Number(resetMatch[1]);
    const gRows = await db.q('SELECT id FROM giveaways WHERE id = $1', [gid]);
    if (!gRows.length) return sendJson(res, 404, { error: 'Giveaway not found.' });
    await db.q('DELETE FROM winners WHERE giveaway_id = $1', [gid]);
    await db.q('UPDATE giveaways SET announced_at = NULL, winners_hidden = $1, entries_open = $2 WHERE id = $3',
      [db.kind === 'postgres' ? false : 0, db.kind === 'postgres' ? true : 1, gid]);
    return sendJson(res, 200, { ok: true, message: 'Winners reset. Entries are open again and the draw can be done again.' });
  }
  // Hide winners from the public page immediately (data stays for admin),
  // or show them again (restarts the display window from now).
  const hideMatch = p.match(/^\/api\/admin\/giveaways\/(\d+)\/(hide-winners|show-winners)$/);
  if (hideMatch && m === 'POST') {
    const gid = Number(hideMatch[1]);
    const gRows = await db.q('SELECT id FROM giveaways WHERE id = $1', [gid]);
    if (!gRows.length) return sendJson(res, 404, { error: 'Giveaway not found.' });
    if (hideMatch[2] === 'hide-winners') {
      await db.q('UPDATE giveaways SET winners_hidden = $1 WHERE id = $2', [db.kind === 'postgres' ? true : 1, gid]);
      return sendJson(res, 200, { ok: true, message: 'Winners hidden from the public page.' });
    }
    await db.q('UPDATE giveaways SET winners_hidden = $1, announced_at = $2 WHERE id = $3',
      [db.kind === 'postgres' ? false : 0, new Date().toISOString(), gid]);
    return sendJson(res, 200, { ok: true, message: 'Winners are visible on the public page again.' });
  }
  return sendJson(res, 404, { error: 'Not found.' });
}

/* ---------------- Static files ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/png' };
function serveStatic(req, res, url) {
  let file = url.pathname === '/' || url.pathname === '/admin' || url.pathname === '/live' ? '/index.html' : url.pathname;
  const full = path.normalize(path.join(PUBLIC_DIR, file));
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found');
  }
  // HTML/JS/CSS must never be cached long-term: a stale app.js paired with a
  // fresh index.html leaves new forms without handlers (native submit = page
  // reload/jump to top). Images can cache for a day.
  const ext = path.extname(full);
  const cacheControl = ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=86400';
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cacheControl });
  fs.createReadStream(full).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') return sendJson(res, 200, { ok: true, db: db.kind });
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong. Please try again.' });
  }
});

initDb().then(() => server.listen(PORT, () => console.log(`VINEETFOREX Giveaway running on port ${PORT} (db: ${db.kind})`)))
  .catch((e) => { console.error('Database init failed:', e.message); process.exit(1); });
