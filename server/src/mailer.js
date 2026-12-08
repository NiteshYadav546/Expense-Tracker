'use strict';

/**
 * Email delivery.
 *
 * Emails are sent over real SMTP with nodemailer. In development (no SMTP_HOST
 * configured) they are delivered to a local SMTP sink that this process starts,
 * so every message is genuinely transmitted and inspectable at /dev-inbox.
 * Set SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS to use a real provider instead.
 */

const fs = require('node:fs');
const path = require('node:path');
const nodemailer = require('nodemailer');
const { SMTPServer } = require('smtp-server');
const config = require('./config');

const sentLog = [];           // most recent messages (in-memory) for the dev inbox
const MAX_LOG = 100;

/* ------------------------------------------------------------------ *
 * Transport
 * ------------------------------------------------------------------ */
const transportOptions = config.smtp.external
  ? {
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined
    }
  : {
      host: config.smtp.host,
      port: config.smtp.port,
      secure: false,
      ignoreTLS: true,
      tls: { rejectUnauthorized: false }
    };

const transport = nodemailer.createTransport(transportOptions);

/* ------------------------------------------------------------------ *
 * Local SMTP sink (development only)
 * ------------------------------------------------------------------ */
let sink = null;

function startDevInbox() {
  if (config.smtp.external) return; // a real provider is configured
  const rawDir = path.join(config.devInboxDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  sink = new SMTPServer({
    disabledCommands: ['STARTTLS', 'AUTH'],
    authOptional: true,
    size: 2 * 1024 * 1024,
    logger: false,
    onData(stream, session, callback) {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => {
        try {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          fs.writeFileSync(path.join(rawDir, `${stamp}.eml`), Buffer.concat(chunks));
        } catch (err) {
          console.error('[mail] failed to persist raw message:', err.message);
        }
        callback();
      });
    }
  });

  sink.on('error', (err) => console.error('[mail] SMTP sink error:', err.message));
  sink.listen(config.smtp.port, '127.0.0.1', () => {
    console.log(`[mail] local SMTP sink listening on 127.0.0.1:${config.smtp.port}`);
  });
}

/* ------------------------------------------------------------------ *
 * Templates
 * ------------------------------------------------------------------ */
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function layout(heading, introHtml, codeBlockHtml, footerHtml) {
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:520px;margin:0 auto;padding:32px 16px;">
    <div style="background:#ffffff;border:1px solid #e6eaf1;border-radius:16px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#6366f1,#4338ca);padding:22px 26px;">
        <div style="color:#ffffff;font-size:17px;font-weight:800;letter-spacing:-.02em;">Smart Expense Tracker</div>
        <div style="color:rgba(255,255,255,.8);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;margin-top:2px;">Security notification</div>
      </div>
      <div style="padding:26px;">
        <h1 style="margin:0 0 10px;font-size:19px;color:#0f172a;">${heading}</h1>
        <div style="color:#475569;font-size:14px;line-height:1.6;">${introHtml}</div>
        ${codeBlockHtml || ''}
        <div style="color:#94a3b8;font-size:12.5px;line-height:1.6;margin-top:22px;">${footerHtml || ''}</div>
      </div>
    </div>
    <div style="text-align:center;color:#94a3b8;font-size:11.5px;margin-top:16px;">Sent by Smart Expense Tracker. If you did not request this, you can safely ignore it.</div>
  </div></body></html>`;
}

function codeBox(code) {
  return `<div style="margin:20px 0;padding:18px;background:#f1f3ff;border:1px solid #dfe3ff;border-radius:12px;text-align:center;">
      <div style="color:#64748b;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;margin-bottom:8px;">Your verification code</div>
      <div style="font-size:32px;font-weight:800;letter-spacing:.28em;color:#4338ca;">${escapeHtml(code)}</div>
    </div>`;
}

function button(href, label) {
  return `<div style="margin:20px 0;"><a href="${escapeHtml(href)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px;">${escapeHtml(label)}</a></div>`;
}

/* ------------------------------------------------------------------ *
 * Sending
 * ------------------------------------------------------------------ */
async function send({ to, subject, html, text, record }) {
  const info = await transport.sendMail({
    from: config.from,
    to,
    subject,
    text: text || undefined,
    html
  });

  sentLog.unshift({
    id: String(info.messageId || Date.now()),
    to,
    subject,
    html,
    text: text || '',
    at: Date.now(),
    ...(record || {})
  });
  if (sentLog.length > MAX_LOG) sentLog.length = MAX_LOG;

  // Persist a readable copy for the dev inbox.
  try {
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${(to || 'unknown').replace(/[^a-z0-9@._-]/gi, '_')}.html`;
    fs.writeFileSync(path.join(config.devInboxDir, name), html);
  } catch (err) {
    console.error('[mail] failed to write inbox copy:', err.message);
  }

  return info;
}

function getInbox() {
  return sentLog.map(({ id, to, subject, at, code, kind }) => ({ id, to, subject, at, code, kind, html: sentLog.find((m) => m.id === id).html }));
}

function getMessage(id) {
  return sentLog.find((m) => m.id === id) || null;
}

module.exports = { transport, startDevInbox, send, getInbox, getMessage, layout, codeBox, button, escapeHtml };
