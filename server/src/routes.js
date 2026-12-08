'use strict';

/**
 * Authentication + account API.
 *
 * Flow: register -> verify email -> login (password) -> OTP emailed -> session.
 * Nothing is ever stored in plain text: passwords and one-time codes are scrypt
 * hashed, session/CSRF tokens are stored only as SHA-256 hashes.
 */

const express = require('express');
const config = require('./config');
const { db, now } = require('./db');
const sec = require('./security');
const mail = require('./mailer');

const router = express.Router();

/* In-memory copy of recently issued OTPs, exposed only through the local dev
   assistant endpoint (disabled in production). Codes are still stored hashed. */
const devOtpLog = [];

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */
const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) && v.length <= 254;

function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must include letters and numbers.';
  return null;
}

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  emailVerified: Boolean(u.email_verified),
  twoFactorEnabled: Boolean(u.two_factor_enabled),
  notifyNewDevice: Boolean(u.notify_new_device),
  createdAt: u.created_at
});

function deviceLabel(req) {
  const ua = String(req.headers['user-agent'] || '');
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown device';
  return `${browser} on ${os}`;
}

function setSessionCookies(res, token, csrf) {
  res.cookie(config.session.cookieName, token, sec.cookieOptions(config.session.absoluteMs));
  res.cookie(config.session.csrfCookieName, csrf, sec.csrfCookieOptions(config.session.absoluteMs));
}
function clearSessionCookies(res) {
  res.clearCookie(config.session.cookieName, { path: '/' });
  res.clearCookie(config.session.csrfCookieName, { path: '/' });
}

/** Per-IP throttle for public endpoints. */
function ipThrottle(name, max, windowMs, lockMs) {
  return (req, res, next) => {
    const key = `${name}:ip:${sec.clientIp(req)}`;
    const status = sec.throttleStatus(key);
    if (status.locked) return res.status(429).json({ error: 'too_many_requests', retryAfterMs: status.retryAfterMs });
    const r = sec.throttleFail(key, windowMs, max, lockMs);
    if (r.locked) return res.status(429).json({ error: 'too_many_requests', retryAfterMs: r.retryAfterMs });
    next();
  };
}

/* ------------------------------------------------------------------ *
 * Email-token helpers (email verification / password reset / email change)
 * ------------------------------------------------------------------ */
function createEmailToken(userId, type, meta, ttlMs) {
  const code = sec.randomDigits(6);
  const t = now();
  db.prepare('INSERT INTO email_tokens (user_id, type, code_hash, meta, expires_at, used, created_at) VALUES (?,?,?,?,?,0,?)')
    .run(userId, type, sec.hashSecret(code), meta ? JSON.stringify(meta) : null, t + ttlMs, t);
  return code;
}

function consumeEmailToken(userId, type, code) {
  const row = db.prepare(`SELECT * FROM email_tokens WHERE user_id = ? AND type = ? AND used = 0
                          ORDER BY id DESC LIMIT 1`).get(userId, type);
  if (!row) return { ok: false, reason: 'invalid_code' };
  if (row.expires_at <= now()) return { ok: false, reason: 'expired' };
  if (!sec.verifySecret(code, row.code_hash)) return { ok: false, reason: 'invalid_code' };
  db.prepare('UPDATE email_tokens SET used = 1 WHERE id = ?').run(row.id);
  return { ok: true, meta: row.meta ? JSON.parse(row.meta) : null };
}

/* ------------------------------------------------------------------ *
 * OTP helpers
 * ------------------------------------------------------------------ */
function issueOtp(user, purpose) {
  const id = sec.randomToken(16);
  const code = sec.randomDigits(config.otp.length);
  const t = now();
  db.prepare(`INSERT INTO otp_challenges (id, user_id, code_hash, expires_at, attempts, consumed, created_at, last_sent_at)
              VALUES (?,?,?,?,0,0,?,?)`)
    .run(id, user.id, sec.hashSecret(code), t + config.otp.ttlMs, t, t);
  devOtpLog.unshift({ email: user.email, code, purpose, challengeId: id, at: t });
  if (devOtpLog.length > 50) devOtpLog.length = 50;
  return { id, code };
}

function refreshOtp(challengeId) {
  const ch = db.prepare('SELECT * FROM otp_challenges WHERE id = ?').get(challengeId);
  if (!ch || ch.consumed || ch.expires_at <= now()) return null;
  const code = sec.randomDigits(config.otp.length);
  const t = now();
  db.prepare('UPDATE otp_challenges SET code_hash = ?, expires_at = ?, attempts = 0, last_sent_at = ? WHERE id = ?')
    .run(sec.hashSecret(code), t + config.otp.ttlMs, t, challengeId);
  return { code, lastSentAt: t };
}

function checkOtp(challengeId, code) {
  const ch = db.prepare('SELECT * FROM otp_challenges WHERE id = ?').get(challengeId);
  if (!ch || ch.consumed) return { ok: false, reason: 'invalid_code' };
  if (ch.expires_at <= now()) return { ok: false, reason: 'expired' };
  if (ch.attempts >= config.otp.maxAttempts) return { ok: false, reason: 'too_many_attempts' };
  if (!sec.verifySecret(code, ch.code_hash)) {
    db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(challengeId);
    return { ok: false, reason: 'invalid_code', attemptsRemaining: Math.max(0, config.otp.maxAttempts - (ch.attempts + 1)) };
  }
  db.prepare('UPDATE otp_challenges SET consumed = 1 WHERE id = ?').run(challengeId); // single use
  return { ok: true, userId: ch.user_id };
}

/* ------------------------------------------------------------------ *
 * Email content
 * ------------------------------------------------------------------ */
async function sendOtpEmail(user, code, purpose) {
  const titles = {
    login: 'Your sign-in verification code',
    recovery: 'Recovery code verification'
  };
  const heading = titles[purpose] || 'Your verification code';
  const intro = `Use the code below to finish signing in${purpose === 'login' ? ' to your account' : ''}. It expires in ${Math.round(config.otp.ttlMs / 60000)} minutes.`;
  const html = mail.layout(
    heading,
    `<p style="margin:0;">${intro}</p>`,
    mail.codeBox(code),
    `<p style="margin:0;">This code can only be used once. If you did not try to sign in, change your password immediately.</p>`
  );
  await mail.send({ to: user.email, subject: `${heading}`, html, text: `${heading}: ${code}`, record: { kind: purpose, code } });
}

async function sendVerificationEmail(user, code, emailOverride) {
  const to = emailOverride || user.email;
  const link = `${config.urls.origin}/login.html?verify=${encodeURIComponent(code)}&email=${encodeURIComponent(to)}`;
  const html = mail.layout(
    'Confirm your email address',
    `<p style="margin:0;">Welcome to Smart Expense Tracker. Enter the code below (or use the button) to activate your account.</p>`,
    mail.codeBox(code) + mail.button(link, 'Verify my account'),
    `<p style="margin:0;">This code expires in 24 hours. If you did not create this account, you can ignore this email.</p>`
  );
  await mail.send({ to, subject: 'Confirm your email address', html, text: `Your verification code is ${code}`, record: { kind: 'verify_email', code } });
}

async function sendPasswordResetEmail(user, code) {
  const link = `${config.urls.origin}/login.html?reset=${encodeURIComponent(code)}&email=${encodeURIComponent(user.email)}`;
  const html = mail.layout(
    'Reset your password',
    `<p style="margin:0;">We received a request to reset your password. Enter the code below or use the button to choose a new password.</p>`,
    mail.codeBox(code) + mail.button(link, 'Reset my password'),
    `<p style="margin:0;">This code expires in ${Math.round(config.emailToken.resetTtlMs / 60000)} minutes and can only be used once. If you did not request it, no action is needed.</p>`
  );
  await mail.send({ to: user.email, subject: 'Reset your password', html, text: `Your password reset code is ${code}`, record: { kind: 'reset_password', code } });
}

async function sendNewDeviceEmail(user, req) {
  const html = mail.layout(
    'New sign-in detected',
    `<p style="margin:0;">Your account was just accessed from a new device or location.</p>`,
    `<div style="margin:18px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e6eaf1;border-radius:12px;font-size:13.5px;color:#475569;">
        <div><strong>Device:</strong> ${mail.escapeHtml(deviceLabel(req))}</div>
        <div style="margin-top:4px;"><strong>IP address:</strong> ${mail.escapeHtml(sec.clientIp(req))}</div>
        <div style="margin-top:4px;"><strong>Time:</strong> ${mail.escapeHtml(new Date().toLocaleString())}</div>
      </div>`,
    `<p style="margin:0;">If this was you, no action is needed. If not, reset your password and sign out of all devices immediately.</p>`
  );
  await mail.send({ to: user.email, subject: 'New sign-in to your account', html, record: { kind: 'new_device' } });
}

/* ------------------------------------------------------------------ *
 * Registration
 * ------------------------------------------------------------------ */
router.post('/register', ipThrottle('register', 10, 60 * 60 * 1000, 30 * 60 * 1000), async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = req.body.password;

    if (name.length < 2 || name.length > 60) return res.status(400).json({ error: 'invalid_name', message: 'Please enter your name.' });
    if (!isEmail(email)) return res.status(400).json({ error: 'invalid_email', message: 'Please enter a valid email address.' });
    const pwProblem = passwordProblem(password);
    if (pwProblem) return res.status(400).json({ error: 'weak_password', message: pwProblem });

    const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (existing) {
      if (existing.email_verified) return res.status(409).json({ error: 'email_exists', message: 'An account with this email already exists.' });
      // Re-send verification for an unverified account.
      const code = createEmailToken(existing.id, 'verify_email', null, config.emailToken.verifyTtlMs);
      await sendVerificationEmail(existing, code);
      return res.status(200).json({ ok: true, email, requiresVerification: true, resent: true });
    }

    const t = now();
    const info = db.prepare(`INSERT INTO users (name, email, email_verified, password_hash, two_factor_enabled, notify_new_device, created_at, updated_at)
                             VALUES (?,?,0,?,1,1,?,?)`)
      .run(name, email, sec.hashPassword(password), t, t);
    const userId = Number(info.lastInsertRowid);

    db.prepare('INSERT INTO user_state (user_id, data, updated_at) VALUES (?,?,?)')
      .run(userId, JSON.stringify({ transactions: [], budgets: {}, settings: { currency: 'INR', theme: 'light', profile: { name, email } } }), t);

    const code = createEmailToken(userId, 'verify_email', null, config.emailToken.verifyTtlMs);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    await sendVerificationEmail(user, code);
    sec.audit(userId, 'register', email, req);

    return res.status(201).json({ ok: true, email, requiresVerification: true });
  } catch (err) {
    console.error('[auth] register failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

router.post('/resend-verification', ipThrottle('resend-verify', 10, 60 * 60 * 1000, 30 * 60 * 1000), async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!isEmail(email)) return res.status(400).json({ error: 'invalid_email' });
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (user && !user.email_verified) {
      const code = createEmailToken(user.id, 'verify_email', null, config.emailToken.verifyTtlMs);
      await sendVerificationEmail(user, code);
    }
    return res.json({ ok: true }); // never reveal whether the account exists
  } catch (err) {
    console.error('[auth] resend-verification failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

router.post('/verify-email', ipThrottle('verify-email', 20, 60 * 60 * 1000, 30 * 60 * 1000), (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return res.status(400).json({ error: 'invalid_code', message: 'Invalid or expired code.' });
    if (user.email_verified) return res.json({ ok: true, alreadyVerified: true });

    const result = consumeEmailToken(user.id, 'verify_email', code);
    if (!result.ok) {
      return res.status(400).json({ error: result.reason, message: result.reason === 'expired' ? 'This code has expired. Request a new one.' : 'Invalid code. Please check and try again.' });
    }
    db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(now(), user.id);
    sec.audit(user.id, 'email_verified', email, req);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[auth] verify-email failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/* ------------------------------------------------------------------ *
 * Login: step 1 (password) -> step 2 (OTP)
 * ------------------------------------------------------------------ */
router.post('/login', ipThrottle('login', 30, 15 * 60 * 1000, 15 * 60 * 1000), async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!isEmail(email) || !password) return res.status(400).json({ error: 'invalid_input', message: 'Enter your email and password.' });

    const ip = sec.clientIp(req);
    const emailKey = `login:email:${email}`;
    // Distinct from the request-rate limiter key (login:ip:<ip>) so that
    // successful sign-ins never count towards the brute-force lockout.
    const ipKey = `login:fail:ip:${ip}`;
    for (const key of [emailKey, ipKey]) {
      const st = sec.throttleStatus(key);
      if (st.locked) {
        return res.status(429).json({ error: 'too_many_attempts', retryAfterMs: st.retryAfterMs, message: 'Too many failed attempts. Please try again later.' });
      }
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const okPassword = user ? sec.verifyPassword(password, user.password_hash) : false;

    if (!user || !okPassword) {
      sec.throttleFail(emailKey, 15 * 60 * 1000, config.login.maxFailures, config.login.lockMs);
      sec.throttleFail(ipKey, 15 * 60 * 1000, config.login.maxFailures, config.login.lockMs);
      sec.audit(user ? user.id : null, 'login_failed', email, req);
      return res.status(401).json({ error: 'invalid_credentials', message: 'Incorrect email or password.' });
    }

    if (!user.email_verified) {
      return res.status(403).json({ error: 'email_unverified', email, message: 'Please verify your email address before signing in.' });
    }

    sec.throttleReset(emailKey);

    if (!user.two_factor_enabled) {
      const { token, csrf } = sec.createSession(user, req);
      setSessionCookies(res, token, csrf);
      await afterSuccessfulLogin(user, req);
      sec.audit(user.id, 'login', 'single-step', req);
      return res.json({ ok: true, mfaRequired: false, user: publicUser(user), csrfToken: csrf });
    }

    const { id, code } = issueOtp(user, 'login');
    await sendOtpEmail(user, code, 'login');
    sec.audit(user.id, 'otp_issued', 'login', req);
    return res.json({
      ok: true,
      mfaRequired: true,
      challengeId: id,
      email: user.email,
      expiresAt: now() + config.otp.ttlMs,
      resendCooldownMs: config.otp.resendCooldownMs
    });
  } catch (err) {
    console.error('[auth] login failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

async function afterSuccessfulLogin(user, req) {
  if (!user.notify_new_device) return;
  const fp = sec.fingerprint(req);
  const t = now();
  const known = db.prepare('SELECT * FROM known_devices WHERE user_id = ? AND fingerprint = ?').get(user.id, fp);
  if (!known) {
    db.prepare('INSERT INTO known_devices (user_id, fingerprint, label, first_seen, last_seen) VALUES (?,?,?,?,?)')
      .run(user.id, fp, deviceLabel(req), t, t);
    try { await sendNewDeviceEmail(user, req); } catch (e) { console.error('[auth] new-device email failed', e.message); }
  } else {
    db.prepare('UPDATE known_devices SET last_seen = ? WHERE id = ?').run(t, known.id);
  }
}

router.post('/verify-otp', ipThrottle('verify-otp', 40, 15 * 60 * 1000, 15 * 60 * 1000), async (req, res) => {
  try {
    const challengeId = String(req.body.challengeId || '');
    const code = String(req.body.code || '').trim();
    if (!challengeId || !/^\d{4,8}$/.test(code)) return res.status(400).json({ error: 'invalid_code', message: 'Enter the code from your email.' });

    const result = checkOtp(challengeId, code);
    if (!result.ok) {
      const messages = {
        expired: 'This code has expired. Request a new one.',
        too_many_attempts: 'Too many incorrect attempts. Request a new code.',
        invalid_code: 'That code is not correct.'
      };
      sec.audit(null, 'otp_failed', result.reason, req);
      return res.status(400).json({ error: result.reason, attemptsRemaining: result.attemptsRemaining, message: messages[result.reason] });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.userId);
    if (!user) return res.status(400).json({ error: 'invalid_code' });

    const { token, csrf } = sec.createSession(user, req);
    setSessionCookies(res, token, csrf);
    await afterSuccessfulLogin(user, req);
    sec.audit(user.id, 'login', 'otp', req);
    return res.json({ ok: true, user: publicUser(user), csrfToken: csrf });
  } catch (err) {
    console.error('[auth] verify-otp failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

router.post('/resend-otp', ipThrottle('resend-otp', 20, 15 * 60 * 1000, 15 * 60 * 1000), async (req, res) => {
  try {
    const challengeId = String(req.body.challengeId || '');
    const ch = db.prepare('SELECT * FROM otp_challenges WHERE id = ?').get(challengeId);
    if (!ch || ch.consumed || ch.expires_at <= now()) {
      return res.status(410).json({ error: 'challenge_expired', message: 'Your session expired. Please sign in again.' });
    }
    const elapsed = now() - ch.last_sent_at;
    if (elapsed < config.otp.resendCooldownMs) {
      return res.status(429).json({ error: 'cooldown', retryAfterMs: config.otp.resendCooldownMs - elapsed, message: 'Please wait before requesting another code.' });
    }
    const refreshed = refreshOtp(challengeId);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(ch.user_id);
    await sendOtpEmail(user, refreshed.code, 'login');
    sec.audit(user.id, 'otp_resent', 'login', req);
    return res.json({ ok: true, challengeId, expiresAt: now() + config.otp.ttlMs, resendCooldownMs: config.otp.resendCooldownMs });
  } catch (err) {
    console.error('[auth] resend-otp failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/* ------------------------------------------------------------------ *
 * Recovery-code sign-in (used when the OTP channel is unavailable)
 * ------------------------------------------------------------------ */
router.post('/login-recovery', ipThrottle('login-recovery', 20, 15 * 60 * 1000, 15 * 60 * 1000), async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const code = String(req.body.code || '').trim().toUpperCase();

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !sec.verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: 'Incorrect email, password or recovery code.' });
    }
    if (!user.email_verified) return res.status(403).json({ error: 'email_unverified', email });

    const rows = db.prepare('SELECT * FROM recovery_codes WHERE user_id = ? AND used = 0').all(user.id);
    const match = rows.find((r) => sec.verifySecret(code, r.code_hash));
    if (!match) return res.status(400).json({ error: 'invalid_code', message: 'That recovery code is not valid.' });

    db.prepare('UPDATE recovery_codes SET used = 1 WHERE id = ?').run(match.id);
    const { token, csrf } = sec.createSession(user, req);
    setSessionCookies(res, token, csrf);
    await afterSuccessfulLogin(user, req);
    sec.audit(user.id, 'login', 'recovery_code', req);
    const remaining = rows.length - 1;
    return res.json({ ok: true, user: publicUser(user), csrfToken: csrf, recoveryCodesRemaining: remaining });
  } catch (err) {
    console.error('[auth] login-recovery failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/* ------------------------------------------------------------------ *
 * Forgot / reset password
 * ------------------------------------------------------------------ */
router.post('/forgot-password', ipThrottle('forgot', 10, 60 * 60 * 1000, 30 * 60 * 1000), async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!isEmail(email)) return res.status(400).json({ error: 'invalid_email', message: 'Enter a valid email address.' });
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (user) {
      const code = createEmailToken(user.id, 'reset_password', null, config.emailToken.resetTtlMs);
      await sendPasswordResetEmail(user, code);
      sec.audit(user.id, 'password_reset_requested', email, req);
    }
    return res.json({ ok: true, message: 'If that email is registered, a reset code has been sent.' });
  } catch (err) {
    console.error('[auth] forgot-password failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

router.post('/reset-password', ipThrottle('reset', 20, 60 * 60 * 1000, 30 * 60 * 1000), (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = req.body.newPassword;
    const pwProblem = passwordProblem(newPassword);
    if (pwProblem) return res.status(400).json({ error: 'weak_password', message: pwProblem });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return res.status(400).json({ error: 'invalid_code', message: 'Invalid or expired code.' });

    const result = consumeEmailToken(user.id, 'reset_password', code);
    if (!result.ok) {
      return res.status(400).json({ error: result.reason, message: result.reason === 'expired' ? 'This code has expired. Request a new one.' : 'Invalid code. Please try again.' });
    }
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(sec.hashPassword(newPassword), now(), user.id);
    sec.revokeAllSessions(user.id);               // sign out everywhere after a reset
    db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(user.id);
    sec.audit(user.id, 'password_reset', email, req);
    return res.json({ ok: true, message: 'Password updated. You can now sign in.' });
  } catch (err) {
    console.error('[auth] reset-password failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

/* ------------------------------------------------------------------ *
 * Authenticated middleware
 * ------------------------------------------------------------------ */
function requireAuth(req, res, next) {
  const token = req.cookies[config.session.cookieName];
  const result = sec.resolveSession(token);
  if (result.error) {
    clearSessionCookies(res);
    return res.status(401).json({ error: result.error, message: result.error === 'session_expired' ? 'Your session expired due to inactivity. Please sign in again.' : 'Not signed in.' });
  }
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (!sec.verifyCsrf(result.session, req.get('X-CSRF-Token'))) {
      return res.status(403).json({ error: 'csrf_failed', message: 'Security token mismatch. Please refresh the page.' });
    }
  }
  req.user = result.user;
  req.session = result.session;
  next();
}

router.get('/me', requireAuth, (req, res) => {
  res.json({
    ok: true,
    user: publicUser(req.user),
    csrfToken: req.cookies[config.session.csrfCookieName] || null,
    session: {
      id: req.session.id,
      createdAt: req.session.created_at,
      lastSeen: req.session.last_seen,
      expiresAt: req.session.expires_at,
      idleTimeoutMs: config.session.idleMs,
      activeSessions: sec.activeSessionCount(req.user.id)
    },
    recoveryCodesRemaining: db.prepare('SELECT COUNT(*) AS c FROM recovery_codes WHERE user_id = ? AND used = 0').get(req.user.id).c
  });
});

/* The CSRF token itself is re-issued on demand so the SPA can recover it
   after a page reload without ever exposing the session token. */
router.get('/csrf', requireAuth, (req, res) => {
  const csrf = sec.randomToken(24);
  db.prepare('UPDATE sessions SET csrf_hash = ? WHERE id = ?').run(sec.sha256(csrf), req.session.id);
  res.cookie(config.session.csrfCookieName, csrf, sec.csrfCookieOptions(config.session.absoluteMs));
  res.json({ ok: true, csrfToken: csrf });
});

router.post('/logout', requireAuth, (req, res) => {
  sec.revokeSession(req.session.id);
  sec.audit(req.user.id, 'logout', null, req);
  clearSessionCookies(res);
  res.json({ ok: true });
});

router.post('/logout-all', requireAuth, (req, res) => {
  sec.revokeAllSessions(req.user.id);
  sec.audit(req.user.id, 'logout_all', null, req);
  clearSessionCookies(res);
  res.json({ ok: true });
});

router.get('/sessions', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM sessions WHERE user_id = ? AND revoked = 0 AND expires_at > ? ORDER BY last_seen DESC')
    .all(req.user.id, now());
  res.json({
    ok: true,
    sessions: rows.map((s) => ({
      id: s.id,
      current: s.id === req.session.id,
      ip: s.ip,
      userAgent: s.user_agent,
      createdAt: s.created_at,
      lastSeen: s.last_seen
    }))
  });
});

/* ------------------------------------------------------------------ *
 * Security settings
 * ------------------------------------------------------------------ */
router.post('/2fa', requireAuth, (req, res) => {
  const enabled = Boolean(req.body.enabled);
  db.prepare('UPDATE users SET two_factor_enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, now(), req.user.id);
  sec.audit(req.user.id, 'two_factor_changed', enabled ? 'enabled' : 'disabled', req);
  res.json({ ok: true, twoFactorEnabled: enabled });
});

router.post('/notify-devices', requireAuth, (req, res) => {
  const enabled = Boolean(req.body.enabled);
  db.prepare('UPDATE users SET notify_new_device = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, now(), req.user.id);
  sec.audit(req.user.id, 'notify_devices_changed', enabled ? 'enabled' : 'disabled', req);
  res.json({ ok: true, notifyNewDevice: enabled });
});

router.post('/change-email/request', requireAuth, async (req, res) => {
  try {
    const password = String(req.body.password || '');
    const newEmail = String(req.body.newEmail || '').trim().toLowerCase();
    if (!sec.verifyPassword(password, req.user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: 'Your password is incorrect.' });
    }
    if (!isEmail(newEmail)) return res.status(400).json({ error: 'invalid_email', message: 'Enter a valid email address.' });
    if (newEmail === req.user.email.toLowerCase()) return res.status(400).json({ error: 'same_email', message: 'That is already your email address.' });
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(newEmail)) {
      return res.status(409).json({ error: 'email_exists', message: 'That email is already in use.' });
    }
    const code = createEmailToken(req.user.id, 'change_email', { newEmail }, config.emailToken.verifyTtlMs);
    await sendVerificationEmail({ email: newEmail }, code, newEmail);
    sec.audit(req.user.id, 'email_change_requested', newEmail, req);
    return res.json({ ok: true, pendingEmail: newEmail, message: `Verification code sent to ${newEmail}.` });
  } catch (err) {
    console.error('[auth] change-email/request failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

router.post('/change-email/confirm', requireAuth, (req, res) => {
  try {
    const code = String(req.body.code || '').trim();
    const result = consumeEmailToken(req.user.id, 'change_email', code);
    if (!result.ok) {
      return res.status(400).json({ error: result.reason, message: result.reason === 'expired' ? 'This code has expired.' : 'Invalid code.' });
    }
    const newEmail = result.meta && result.meta.newEmail;
    if (!newEmail || db.prepare('SELECT id FROM users WHERE email = ?').get(newEmail)) {
      return res.status(409).json({ error: 'email_exists', message: 'That email is no longer available.' });
    }
    db.prepare('UPDATE users SET email = ?, email_verified = 1, updated_at = ? WHERE id = ?').run(newEmail, now(), req.user.id);
    sec.audit(req.user.id, 'email_changed', newEmail, req);
    res.json({ ok: true, email: newEmail });
  } catch (err) {
    console.error('[auth] change-email/confirm failed', err);
    return res.status(500).json({ error: 'server_error' });
  }
});

router.get('/recovery-codes', requireAuth, (req, res) => {
  const remaining = db.prepare('SELECT COUNT(*) AS c FROM recovery_codes WHERE user_id = ? AND used = 0').get(req.user.id).c;
  res.json({ ok: true, remaining });
});

router.post('/recovery-codes/generate', requireAuth, (req, res) => {
  const password = String(req.body.password || '');
  if (!sec.verifyPassword(password, req.user.password_hash)) {
    return res.status(401).json({ error: 'invalid_credentials', message: 'Your password is incorrect.' });
  }
  const codes = sec.generateRecoveryCodes(10);
  db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(req.user.id);
  const stmt = db.prepare('INSERT INTO recovery_codes (user_id, code_hash, used, created_at) VALUES (?,?,0,?)');
  const t = now();
  for (const c of codes) stmt.run(req.user.id, sec.hashSecret(c), t);
  sec.audit(req.user.id, 'recovery_codes_generated', null, req);
  res.json({ ok: true, codes }); // shown once, never retrievable again
});

/* ------------------------------------------------------------------ *
 * Per-user application state (transactions / budgets / preferences)
 * ------------------------------------------------------------------ */
router.get('/state', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM user_state WHERE user_id = ?').get(req.user.id);
  const fallback = { transactions: [], budgets: {}, settings: { currency: 'INR', theme: 'light', profile: { name: req.user.name, email: req.user.email } } };
  let data = fallback;
  if (row) { try { data = JSON.parse(row.data); } catch { data = fallback; } }
  res.json({ ok: true, state: data, updatedAt: row ? row.updated_at : null });
});

router.put('/state', requireAuth, (req, res) => {
  const incoming = req.body && req.body.state;
  if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.transactions)) {
    return res.status(400).json({ error: 'invalid_state' });
  }
  if (incoming.transactions.length > 20000) return res.status(413).json({ error: 'too_many_transactions' });
  const payload = {
    transactions: incoming.transactions,
    budgets: incoming.budgets && typeof incoming.budgets === 'object' ? incoming.budgets : {},
    settings: incoming.settings && typeof incoming.settings === 'object' ? incoming.settings : {}
  };
  const t = now();
  db.prepare(`INSERT INTO user_state (user_id, data, updated_at) VALUES (?,?,?)
              ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
    .run(req.user.id, JSON.stringify(payload), t);
  res.json({ ok: true, updatedAt: t });
});

/* ------------------------------------------------------------------ *
 * Local development assistant (never enabled in production)
 * ------------------------------------------------------------------ */
router.get('/dev/otp', (req, res) => {
  if (config.isProduction) return res.status(404).json({ error: 'not_found' });
  const email = String(req.query.email || '').trim().toLowerCase();
  const item = email ? devOtpLog.find((o) => o.email === email) : devOtpLog[0];
  if (!item) return res.json({ ok: true, otp: null });
  res.json({ ok: true, otp: item.code, email: item.email, purpose: item.purpose, challengeId: item.challengeId, at: item.at });
});

module.exports = { router, requireAuth, publicUser };
