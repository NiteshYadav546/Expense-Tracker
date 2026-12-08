'use strict';

/**
 * Cryptography, sessions and abuse-prevention helpers.
 *
 *  - Passwords: scrypt (memory-hard KDF) with a per-user random salt.
 *  - OTPs / recovery codes: scrypt hashed — never stored in plain text.
 *  - Session tokens: 256-bit random values; only their SHA-256 hash is stored.
 *  - CSRF: server-side synchronizer token bound to the session.
 */

const crypto = require('node:crypto');
const config = require('./config');
const { db, now } = require('./db');

/* ------------------------------------------------------------------ *
 * Password / secret hashing (scrypt)
 * ------------------------------------------------------------------ */
const STRONG = { N: 1 << 15, r: 8, p: 1, keylen: 64, maxmem: 96 * 1024 * 1024 }; // passwords
const FAST = { N: 1 << 14, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 };  // short codes

function derive(value, salt, params) {
  return crypto.scryptSync(String(value), salt, params.keylen, {
    N: params.N, r: params.r, p: params.p, maxmem: params.maxmem
  });
}

function hashWith(value, params) {
  const salt = crypto.randomBytes(16);
  const hash = derive(value, salt, params);
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

function verifyWith(value, stored, params) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    const actual = crypto.scryptSync(String(value), salt, expected.length, {
      N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]), maxmem: params.maxmem
    });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const hashPassword = (password) => hashWith(password, STRONG);
const verifyPassword = (password, stored) => verifyWith(password, stored, STRONG);
const hashSecret = (value) => hashWith(value, FAST);
const verifySecret = (value, stored) => verifyWith(value, stored, FAST);

/* ------------------------------------------------------------------ *
 * Random values
 * ------------------------------------------------------------------ */
function randomDigits(length) {
  let out = '';
  for (let i = 0; i < length; i++) out += crypto.randomInt(0, 10);
  return out;
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function fingerprint(req) {
  const ip = clientIp(req);
  const ua = String(req.headers['user-agent'] || 'unknown');
  return sha256(config.appSecret + '|' + ip + '|' + ua).slice(0, 40);
}

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
}

/* ------------------------------------------------------------------ *
 * Sessions
 * ------------------------------------------------------------------ */
function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    secure: config.secureCookies,   // HTTPS-only in production; relaxed for the local HTTP preview
    sameSite: 'lax',
    path: '/',
    maxAge
  };
}

function csrfCookieOptions(maxAge) {
  return { httpOnly: false, secure: config.secureCookies, sameSite: 'lax', path: '/', maxAge };
}

function createSession(user, req) {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const t = now();
  const id = randomToken(12);
  db.prepare(`INSERT INTO sessions
      (id, user_id, token_hash, csrf_hash, created_at, last_seen, expires_at, ip, user_agent, fingerprint, revoked)
      VALUES (?,?,?,?,?,?,?,?,?,?,0)`)
    .run(id, user.id, sha256(token), sha256(csrf), t, t, t + config.session.absoluteMs,
      clientIp(req), String(req.headers['user-agent'] || '').slice(0, 300), fingerprint(req));
  return { id, token, csrf };
}

function findSessionByToken(token) {
  if (!token) return null;
  return db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND revoked = 0').get(sha256(token));
}

/** Returns { session, user } or { error } — enforces inactivity + absolute expiry. */
function resolveSession(token) {
  const session = findSessionByToken(token);
  if (!session) return { error: 'invalid_session' };
  const t = now();
  if (session.expires_at <= t) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(session.id);
    return { error: 'session_expired' };
  }
  if (t - session.last_seen > config.session.idleMs) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(session.id);
    return { error: 'session_expired' };
  }
  db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').run(t, session.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
  if (!user) return { error: 'invalid_session' };
  return { session, user };
}

function verifyCsrf(session, provided) {
  return Boolean(provided) && sha256(provided) === session.csrf_hash;
}

function revokeSession(sessionId) {
  db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(sessionId);
}

function revokeAllSessions(userId, exceptId) {
  if (exceptId) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ? AND id <> ?').run(userId, exceptId);
  } else {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?').run(userId);
  }
}

function activeSessionCount(userId) {
  return db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE user_id = ? AND revoked = 0 AND expires_at > ?')
    .get(userId, now()).c;
}

/* ------------------------------------------------------------------ *
 * Brute-force throttling
 * ------------------------------------------------------------------ */
function throttleStatus(key) {
  const row = db.prepare('SELECT * FROM throttle WHERE key = ?').get(key);
  if (!row) return { locked: false, count: 0 };
  if (row.locked_until > now()) return { locked: true, retryAfterMs: row.locked_until - now(), count: row.count };
  return { locked: false, count: row.count };
}

function throttleFail(key, windowMs, max, lockMs) {
  const t = now();
  const row = db.prepare('SELECT * FROM throttle WHERE key = ?').get(key);
  if (!row || t - row.first_at > windowMs) {
    db.prepare(`INSERT INTO throttle (key, count, first_at, locked_until) VALUES (?, 1, ?, 0)
                ON CONFLICT(key) DO UPDATE SET count = 1, first_at = ?, locked_until = 0`).run(key, t, t);
    return { count: 1, locked: false };
  }
  const count = row.count + 1;
  if (count >= max) {
    db.prepare('UPDATE throttle SET count = ?, locked_until = ? WHERE key = ?').run(count, t + lockMs, key);
    return { count, locked: true, retryAfterMs: lockMs };
  }
  db.prepare('UPDATE throttle SET count = ? WHERE key = ?').run(count, key);
  return { count, locked: false };
}

function throttleReset(key) {
  db.prepare('DELETE FROM throttle WHERE key = ?').run(key);
}

/* ------------------------------------------------------------------ *
 * Recovery-code generation
 * ------------------------------------------------------------------ */
function generateRecoveryCodes(count = 10) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase(); // 10 hex chars
    codes.push(raw.slice(0, 5) + '-' + raw.slice(5, 10));
  }
  return codes;
}

/* ------------------------------------------------------------------ *
 * Audit trail
 * ------------------------------------------------------------------ */
function audit(userId, event, detail, req) {
  db.prepare('INSERT INTO audit_log (user_id, event, detail, ip, created_at) VALUES (?,?,?,?,?)')
    .run(userId || null, event, detail ? String(detail).slice(0, 500) : null,
      req ? clientIp(req) : null, now());
}

module.exports = {
  hashPassword, verifyPassword, hashSecret, verifySecret,
  randomDigits, randomToken, sha256, fingerprint, clientIp,
  cookieOptions, csrfCookieOptions,
  createSession, findSessionByToken, resolveSession, verifyCsrf,
  revokeSession, revokeAllSessions, activeSessionCount,
  throttleStatus, throttleFail, throttleReset,
  generateRecoveryCodes, audit
};
