/* ==========================================================================
   Smart Expense Tracker — authentication client
   Talks to the real backend at /api/auth (HTTPS, httpOnly session cookies).
   ========================================================================== */
(function () {
  'use strict';

  const API = '/api/auth';
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* ------------------------------------------------------------------ *
   * Icons
   * ------------------------------------------------------------------ */
  const ICONS = {
    'shield-check': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    'lock': '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'clock': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    'key': '<circle cx="7.5" cy="15.5" r="3.5"/><path d="m10 13 8-8 2 2m-5 3 3 3"/>',
    'mail': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 6 10-6"/>',
    'user': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    'user-plus': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 21a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M22 11h-6"/>',
    'eye': '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M3 3l18 18"/><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.3 4"/><path d="M6.6 6.7A17 17 0 0 0 2 12s3.6 6 10 6a9.6 9.6 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    'arrow-right': '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    'alert': '<path d="M12 9v4"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
    'check': '<path d="m5 13 4 4L19 7"/>',
    'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
    'send': '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>'
  };

  function paintIcons(root) {
    $$('[data-icon]', root).forEach((el) => {
      const name = el.getAttribute('data-icon');
      if (ICONS[name]) {
        el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
        el.removeAttribute('data-icon');
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */
  const noticeEl = $('#notice');
  const noticeText = $('#noticeText');

  function showNotice(message, kind) {
    noticeEl.className = 'notice is-visible notice--' + (kind || 'error');
    noticeText.textContent = message;
  }
  function hideNotice() { noticeEl.className = 'notice'; }

  function setError(id, message) {
    const el = $('#err-' + id);
    if (!el) return;
    el.textContent = message || '';
    const input = $('#' + id);
    if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }
  function clearErrors(form) {
    $$('.field__error', form).forEach((e) => { e.textContent = ''; });
    $$('[aria-invalid]', form).forEach((e) => e.removeAttribute('aria-invalid'));
  }

  const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

  async function api(path, body, method) {
    const res = await fetch(API + path, {
      method: method || (body ? 'POST' : 'GET'),
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    let data = {};
    try { data = await res.json(); } catch (_) { /* no body */ }
    return { ok: res.ok, status: res.status, data };
  }

  function setLoading(btn, loading) {
    btn.disabled = loading;
    btn.setAttribute('data-loading', loading ? 'true' : 'false');
  }

  /* ------------------------------------------------------------------ *
   * Step router
   * ------------------------------------------------------------------ */
  const STEP_META = {
    login:    { badge: 'Secure access',   title: 'Welcome back',        sub: 'Sign in to continue to your dashboard.' },
    otp:      { badge: 'Two-step check',  title: 'Enter your code',     sub: 'One more step to keep your account safe.' },
    recovery: { badge: 'Account recovery',title: 'Recover access',      sub: 'Use a saved backup code to sign in.' },
    register: { badge: 'Create account',  title: 'Get started',         sub: 'Set up your account in under a minute.' },
    verify:   { badge: 'Email verification', title: 'Verify your email', sub: 'Activate your account to continue.' },
    forgot:   { badge: 'Account recovery', title: 'Reset your password', sub: 'We will email you a reset code.' },
    reset:    { badge: 'Account recovery', title: 'Choose a new password', sub: 'Enter the code and set a new password.' },
    done:     { badge: 'All set',         title: 'Password updated',    sub: 'You can sign in with your new password.' }
  };

  function showStep(name) {
    $$('.step').forEach((s) => s.classList.toggle('is-active', s.id === 'step-' + name));
    const meta = STEP_META[name];
    if (meta) {
      $('#cardBadge').textContent = meta.badge;
      $('#cardTitle').textContent = meta.title;
      $('#cardSub').textContent = meta.sub;
    }
    hideNotice();
    const first = $('.step.is-active input:not([readonly])');
    if (first) setTimeout(() => first.focus(), 60);
  }

  $$('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-goto');
      if (target === 'login') {
        prefillLogin();
        showStep('login');
      } else if (target === 'register') {
        const e = $('#loginEmail').value.trim();
        if (isEmail(e)) $('#regEmail').value = e;
        showStep('register');
      } else if (target === 'forgot') {
        const e = $('#loginEmail').value.trim();
        if (isEmail(e)) $('#forgotEmail').value = e;
        showStep('forgot');
      } else if (target === 'recovery') {
        const e = $('#loginEmail').value.trim();
        if (isEmail(e)) $('#recEmail').value = e;
        showStep('recovery');
      } else {
        showStep(target);
      }
    });
  });

  /* Password visibility toggles */
  $$('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = $('#' + btn.getAttribute('data-toggle'));
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${showing ? ICONS.eye : ICONS['eye-off']}</svg>`;
    });
  });

  /* ------------------------------------------------------------------ *
   * Password strength meter (registration)
   * ------------------------------------------------------------------ */
  function scorePassword(pw) {
    let score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
    if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
    return Math.min(4, score);
  }
  const LABELS = ['', 'Weak password', 'Fair password', 'Good password', 'Strong password'];
  $('#regPassword').addEventListener('input', (e) => {
    const level = scorePassword(e.target.value);
    $('#pwMeter').setAttribute('data-level', e.target.value ? String(level) : '0');
    $('#pwLabel').textContent = e.target.value
      ? LABELS[level] + ' · aim for 12+ characters with symbols.'
      : 'At least 8 characters, with letters and numbers.';
  });

  /* ------------------------------------------------------------------ *
   * OTP boxes
   * ------------------------------------------------------------------ */
  const otpInputs = [1, 2, 3, 4, 5, 6].map((i) => $('#otp' + i));

  function otpValue() { return otpInputs.map((i) => i.value).join(''); }
  function clearOtp() { otpInputs.forEach((i) => { i.value = ''; i.classList.remove('is-filled'); }); }
  function syncOtpFill() { otpInputs.forEach((i) => i.classList.toggle('is-filled', Boolean(i.value))); }

  async function fetchLatestDevCode(email, kind) {
    try {
      const res = await fetch('/api/dev/inbox', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      const message = (data.messages || []).find((m) =>
        String(m.to || '').trim().toLowerCase() === String(email || '').trim().toLowerCase() &&
        m.kind === kind &&
        /^\d{6}$/.test(String(m.code || ''))
      );
      return message ? String(message.code) : null;
    } catch (_) {
      return null;
    }
  }

  async function fillDevCode(email, kind, target) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = await fetchLatestDevCode(email, kind);
      if (code) {
        if (target === 'verify') {
          $('#verifyCode').value = code;
        } else if (target === 'otp') {
          clearOtp();
          [...code].forEach((digit, index) => {
            if (otpInputs[index]) otpInputs[index].value = digit;
          });
          syncOtpFill();
          otpInputs[0].focus();
        } else if (target === 'reset') {
          $('#resetCode').value = code;
        }
        showNotice('Development code received and filled automatically.', 'ok');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  otpInputs.forEach((input, idx) => {
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(0, 1);
      syncOtpFill();
      if (input.value && idx < otpInputs.length - 1) otpInputs[idx + 1].focus();
      if (otpValue().length === 6) $('#step-otp').requestSubmit();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !input.value && idx > 0) otpInputs[idx - 1].focus();
      if (e.key === 'ArrowLeft' && idx > 0) otpInputs[idx - 1].focus();
      if (e.key === 'ArrowRight' && idx < otpInputs.length - 1) otpInputs[idx + 1].focus();
    });
    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const digits = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6).split('');
      digits.forEach((d, i) => { if (otpInputs[i]) otpInputs[i].value = d; });
      syncOtpFill();
      const next = otpInputs[Math.min(digits.length, 5)];
      if (next) next.focus();
    });
  });

  /* ------------------------------------------------------------------ *
   * Countdowns
   * ------------------------------------------------------------------ */
  let countdownTimer = null;

  function fmt(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  function startCountdown(expiresAt, onExpire) {
    clearInterval(countdownTimer);
    const tick = () => {
      const left = expiresAt - Date.now();
      $('#otpCountdown').textContent = left > 0 ? `Expires in ${fmt(left)}` : 'Code expired';
      if (left <= 0) { clearInterval(countdownTimer); if (onExpire) onExpire(); }
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  let cooldownTimer = null;
  function startCooldown(ms) {
    clearInterval(cooldownTimer);
    const btn = $('#resendOtp');
    const until = Date.now() + ms;
    btn.disabled = true;
    const tick = () => {
      const left = until - Date.now();
      if (left <= 0) {
        clearInterval(cooldownTimer);
        btn.disabled = false;
        btn.textContent = 'Resend code';
        return;
      }
      btn.textContent = `Resend in ${Math.ceil(left / 1000)}s`;
    };
    tick();
    cooldownTimer = setInterval(tick, 500);
  }

  /* ------------------------------------------------------------------ *
   * Flow state
   * ------------------------------------------------------------------ */
  const flow = { email: '', challengeId: '', pendingVerifyEmail: '' };

  function prefillLogin() {
    const e = flow.pendingVerifyEmail || flow.email;
    if (e) $('#loginEmail').value = e;
  }

  /* ------------------------------------------------------------------ *
   * Login (step 1)
   * ------------------------------------------------------------------ */
  $('#step-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(e.target);
    const email = $('#loginEmail').value.trim();
    const password = $('#loginPassword').value;
    if (!isEmail(email)) return setError('loginEmail', 'Enter a valid email address.');
    if (!password) return setError('loginPassword', 'Enter your password.');

    const btn = $('#loginSubmit');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/login', { email, password });
      if (!ok) {
        if (data.error === 'email_unverified') {
          flow.pendingVerifyEmail = email;
          $('#verifyEmail').textContent = email;
          showNotice('Please verify your email address to activate your account.', 'warn');
          showStep('verify');
          return;
        }
        showNotice(data.message || 'Unable to sign in.');
        return;
      }
      flow.email = email;
      if (data.mfaRequired) {
        flow.challengeId = data.challengeId;
        $('#otpEmail').textContent = email;
        clearOtp();
        showStep('otp');
        otpInputs[0].focus();
        startCountdown(data.expiresAt, () => showNotice('That code has expired. Request a new one.', 'warn'));
        startCooldown(data.resendCooldownMs || 60000);
        fillDevCode(email, 'login', 'otp');
      } else {
        location.replace('/');
      }
    } catch (_) {
      showNotice('Network error. Please check your connection and try again.');
    } finally {
      setLoading(btn, false);
    }
  });

  /* ------------------------------------------------------------------ *
   * OTP (step 2)
   * ------------------------------------------------------------------ */
  let otpSubmitting = false;
  $('#step-otp').addEventListener('submit', async (e) => {
    e.preventDefault();
    // The form auto-submits once the sixth digit lands, so guard against a
    // duplicate submission consuming the single-use code before the first
    // request has settled.
    if (otpSubmitting) return;
    clearErrors(e.target);
    const code = otpValue();
    if (code.length !== 6) {
      setError('otp', 'Enter the 6-digit code.');
      $('#otpGroup').setAttribute('aria-invalid', 'true');
      return;
    }
    const btn = $('#otpSubmit');
    otpSubmitting = true;
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/verify-otp', { challengeId: flow.challengeId, code });
      if (!ok) {
        setError('otp', data.message || 'That code is not correct.');
        $('#otpGroup').setAttribute('aria-invalid', 'true');
        clearOtp();
        otpInputs[0].focus();
        if (data.error === 'expired' || data.error === 'too_many_attempts') {
          showNotice(data.message || 'Request a new code.', 'warn');
        }
        return;
      }
      location.replace('/');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      otpSubmitting = false;
      setLoading(btn, false);
    }
  });

  $('#resendOtp').addEventListener('click', async () => {
    const btn = $('#resendOtp');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/resend-otp', { challengeId: flow.challengeId });
      if (!ok) {
        showNotice(data.message || 'Could not resend the code.', 'warn');
        if (data.retryAfterMs) startCooldown(data.retryAfterMs);
        return;
      }
      clearOtp();
      otpInputs[0].focus();
      showNotice('A new code is on its way to your email.', 'ok');
      startCountdown(data.expiresAt, () => showNotice('That code has expired. Request a new one.', 'warn'));
      startCooldown(data.resendCooldownMs || 60000);
      fillDevCode(flow.email, 'login', 'otp');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      setLoading(btn, false);
    }
  });

  /* ------------------------------------------------------------------ *
   * Recovery-code sign-in
   * ------------------------------------------------------------------ */
  $('#step-recovery').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(e.target);
    const email = $('#recEmail').value.trim();
    const password = $('#recPassword').value;
    const code = $('#recCode').value.trim().toUpperCase();
    if (!isEmail(email)) return setError('recEmail', 'Enter a valid email address.');
    if (!password) return setError('recPassword', 'Enter your password.');
    if (!code) return setError('recCode', 'Enter a recovery code.');

    const btn = $('#recSubmit');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/login-recovery', { email, password, code });
      if (!ok) { showNotice(data.message || 'Sign-in failed.'); return; }
      location.replace('/');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      setLoading(btn, false);
    }
  });

  /* ------------------------------------------------------------------ *
   * Registration
   * ------------------------------------------------------------------ */
  $('#step-register').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(e.target);
    const name = $('#regName').value.trim();
    const email = $('#regEmail').value.trim();
    const password = $('#regPassword').value;
    const confirm = $('#regConfirm').value;

    let bad = false;
    if (name.length < 2) { setError('regName', 'Please enter your name.'); bad = true; }
    if (!isEmail(email)) { setError('regEmail', 'Enter a valid email address.'); bad = true; }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setError('regPassword', 'Use at least 8 characters with letters and numbers.'); bad = true;
    }
    if (confirm !== password) { setError('regConfirm', 'Passwords do not match.'); bad = true; }
    if (bad) return;

    const btn = $('#regSubmit');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/register', { name, email, password });
      if (!ok) { showNotice(data.message || 'Registration failed.'); return; }
      flow.pendingVerifyEmail = email;
      $('#verifyEmail').textContent = email;
      $('#verifyCode').value = '';
      showStep('verify');
      showNotice('Account created. Check your email for the verification code.', 'ok');
      fillDevCode(email, 'verify_email', 'verify');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      setLoading(btn, false);
    }
  });

  /* ------------------------------------------------------------------ *
   * Email verification
   * ------------------------------------------------------------------ */
  async function submitVerifyCode(code) {
    const email = flow.pendingVerifyEmail;
    if (!isEmail(email)) { showStep('login'); return; }
    const btn = $('#verifySubmit');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/verify-email', { email, code });
      if (!ok) { showNotice(data.message || 'Verification failed.'); return; }
      flow.email = email;
      prefillLogin();
      showStep('login');
      showNotice('Email verified. Please sign in to continue.', 'ok');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      setLoading(btn, false);
    }
  }

  $('#step-verify').addEventListener('submit', (e) => {
    e.preventDefault();
    clearErrors(e.target);
    const code = $('#verifyCode').value.trim();
    if (!/^\d{6}$/.test(code)) { setError('verifyCode', 'Enter the 6-digit code.'); return; }
    submitVerifyCode(code);
  });

  $('#resendVerify').addEventListener('click', async () => {
    const email = flow.pendingVerifyEmail;
    if (!isEmail(email)) return;
    const { ok, data } = await api('/resend-verification', { email });
    showNotice(ok ? 'Verification email sent again.' : (data.message || 'Could not resend.'), ok ? 'ok' : 'error');
    if (ok) fillDevCode(email, 'verify_email', 'verify');
  });

  /* ------------------------------------------------------------------ *
   * Forgot / reset password
   * ------------------------------------------------------------------ */
  $('#step-forgot').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(e.target);
    const email = $('#forgotEmail').value.trim();
    if (!isEmail(email)) return setError('forgotEmail', 'Enter a valid email address.');

    const btn = $('#forgotSubmit');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/forgot-password', { email });
      if (!ok) { showNotice(data.message || 'Could not send the reset code.'); return; }
      flow.email = email;
      localStorage.setItem('set:resetEmail', email);
      $('#resetCode').value = '';
      showStep('reset');
      showNotice('If that email is registered, a reset code is on its way.', 'ok');
      fillDevCode(email, 'reset_password', 'reset');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      setLoading(btn, false);
    }
  });

  $('#step-reset').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(e.target);
    const email = flow.email || localStorage.getItem('set:resetEmail') || '';
    const code = $('#resetCode').value.trim();
    const newPassword = $('#resetPassword').value;
    const confirm = $('#resetConfirm').value;

    let bad = false;
    if (!/^\d{6}$/.test(code)) { setError('resetCode', 'Enter the 6-digit reset code.'); bad = true; }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setError('resetPassword', 'Use at least 8 characters with letters and numbers.'); bad = true;
    }
    if (confirm !== newPassword) { setError('resetConfirm', 'Passwords do not match.'); bad = true; }
    if (bad) return;

    const btn = $('#resetSubmit');
    setLoading(btn, true);
    try {
      const { ok, data } = await api('/reset-password', { email, code, newPassword });
      if (!ok) { showNotice(data.message || 'Could not reset your password.'); return; }
      localStorage.removeItem('set:resetEmail');
      $('#doneText').textContent = 'Your password has been updated. You can now sign in.';
      showStep('done');
    } catch (_) {
      showNotice('Network error. Please try again.');
    } finally {
      setLoading(btn, false);
    }
  });

  $('#doneContinue').addEventListener('click', () => {
    prefillLogin();
    $('#loginPassword').value = '';
    showStep('login');
  });

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  function showDevHintIfLocal() {
    fetch('/api/dev/inbox', { credentials: 'same-origin' })
      .then((r) => { if (r.ok) $('#devHint').classList.add('is-visible'); })
      .catch(() => {});
  }

  function boot() {
    $('#year').textContent = String(new Date().getFullYear());
    paintIcons();
    showDevHintIfLocal();

    const params = new URLSearchParams(location.search);
    const verifyCode = params.get('verify');
    const resetCode = params.get('reset');
    const emailParam = params.get('email') || '';

    // Already signed in? Skip straight to the app.
    api('/me').then(({ ok }) => {
      if (ok) { location.replace('/'); return; }

      if (verifyCode && emailParam) {
        flow.pendingVerifyEmail = emailParam.toLowerCase();
        $('#verifyEmail').textContent = emailParam;
        $('#verifyCode').value = verifyCode;
        showStep('verify');
        submitVerifyCode(verifyCode);
      } else if (resetCode && emailParam) {
        flow.email = emailParam.toLowerCase();
        $('#resetCode').value = resetCode;
        showStep('reset');
      } else {
        if (isEmail(emailParam)) $('#loginEmail').value = emailParam;
        showStep('login');
      }
    }).catch(() => showStep('login'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
