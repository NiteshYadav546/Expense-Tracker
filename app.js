/* ==========================================================================
   Smart Expense Tracker – Application logic
   Vanilla JS · localStorage persistence · custom SVG charts
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 1. Constants
   * ------------------------------------------------------------------ */
  const STORAGE_KEY = 'smart-expense-tracker.v1';

  const INCOME_CATEGORIES = ['Salary', 'Business', 'Freelancing', 'Gift', 'Investment', 'Other'];
  const EXPENSE_CATEGORIES = ['Food', 'Shopping', 'Education', 'Transport', 'Entertainment', 'Health', 'Bills', 'Other'];

  const CATEGORY_META = {
    Salary:        { emoji: '💼', color: '#10b981', type: 'income' },
    Business:      { emoji: '🏢', color: '#0ea5e9', type: 'income' },
    Freelancing:   { emoji: '💻', color: '#8b5cf6', type: 'income' },
    Gift:          { emoji: '🎁', color: '#ec4899', type: 'income' },
    Investment:    { emoji: '📈', color: '#14b8a6', type: 'income' },
    Food:          { emoji: '🍔', color: '#f59e0b', type: 'expense' },
    Shopping:      { emoji: '🛍️', color: '#ec4899', type: 'expense' },
    Education:     { emoji: '🎓', color: '#6366f1', type: 'expense' },
    Transport:     { emoji: '🚗', color: '#0ea5e9', type: 'expense' },
    Entertainment: { emoji: '🎬', color: '#f43f5e', type: 'expense' },
    Health:        { emoji: '🏥', color: '#10b981', type: 'expense' },
    Bills:         { emoji: '🧾', color: '#8b5cf6', type: 'expense' },
    Other:         { emoji: '✨', color: '#64748b', type: 'expense' }
  };

  const CURRENCIES = {
    INR: { code: 'INR', symbol: '₹', locale: 'en-IN', label: 'Indian Rupee (₹)' },
    USD: { code: 'USD', symbol: '$', locale: 'en-US', label: 'US Dollar ($)' },
    EUR: { code: 'EUR', symbol: '€', locale: 'de-DE', label: 'Euro (€)' },
    GBP: { code: 'GBP', symbol: '£', locale: 'en-GB', label: 'British Pound (£)' },
    JPY: { code: 'JPY', symbol: '¥', locale: 'ja-JP', label: 'Japanese Yen (¥)' },
    AUD: { code: 'AUD', symbol: 'A$', locale: 'en-AU', label: 'Australian Dollar (A$)' },
    CAD: { code: 'CAD', symbol: 'C$', locale: 'en-CA', label: 'Canadian Dollar (C$)' },
    SGD: { code: 'SGD', symbol: 'S$', locale: 'en-SG', label: 'Singapore Dollar (S$)' },
    AED: { code: 'AED', symbol: 'د.إ', locale: 'en-AE', label: 'UAE Dirham (د.إ)' }
  };

  const TYPE_COLORS = { income: '#10b981', expense: '#f43f5e' };

  const VIEW_META = {
    dashboard:    { title: 'Dashboard',    sub: 'Your financial overview at a glance' },
    income:       { title: 'Add Income',   sub: 'Record money you received' },
    expense:      { title: 'Add Expense',  sub: 'Record money you spent' },
    transactions: { title: 'Transactions', sub: 'Search, filter and manage your history' },
    analytics:    { title: 'Analytics',    sub: 'Reports, charts and spending trends' },
    budget:       { title: 'Budgets',      sub: 'Set limits and monitor your spending' },
    profile:      { title: 'Profile',      sub: 'Preferences, exports and data' },
    security:     { title: 'Security',     sub: 'Two-factor authentication and account protection' }
  };

  /* ------------------------------------------------------------------ *
   * 2. Tiny helpers
   * ------------------------------------------------------------------ */
  const $  = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const uid = () => 'tx-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  function pad2(n) { return String(n).padStart(2, '0'); }
  function toISO(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function parseISO(iso) {
    const p = String(iso).split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1, 12, 0, 0);
  }
  function todayISO() { return toISO(new Date()); }
  function monthKeyOf(iso) { return String(iso).slice(0, 7); }
  function currentMonthKey() { return toISO(new Date()).slice(0, 7); }
  function monthLabel(key) {
    const d = parseISO(key + '-01');
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  function shortMonth(key) {
    const d = parseISO(key + '-01');
    return d.toLocaleDateString(undefined, { month: 'short' });
  }
  function fmtDate(iso) {
    return parseISO(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtDateShort(iso) {
    return parseISO(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
  }
  function daysInMonth(year, monthIdx) { return new Date(year, monthIdx + 1, 0).getDate(); }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function addMonths(d, n) { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; }
  function startOfWeek(d) { const x = new Date(d); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); x.setHours(12, 0, 0, 0); return x; }
  function compactNumber(n) {
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }
  function niceMax(v) {
    if (!v || v <= 0) return 100;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10];
    for (let i = 0; i < steps.length; i++) if (n <= steps[i]) return steps[i] * p;
    return 10 * p;
  }
  function meta(cat) { return CATEGORY_META[cat] || { emoji: '💠', color: '#64748b' }; }

  /* ------------------------------------------------------------------ *
   * 3. State + storage
   * ------------------------------------------------------------------ */
  const DEFAULT_STATE = {
    transactions: [],
    budgets: {},
    settings: {
      currency: 'INR',
      theme: 'light',
      profile: { name: '', email: '' },
      seeded: false
    }
  };

  /* ------------------------------------------------------------------ *
   * 3b. Backend session + API
   *     Real authentication (server-issued httpOnly session cookie) and
   *     per-user, server-side storage of every transaction and setting.
   * ------------------------------------------------------------------ */
  const API = '/api/auth';
  let session = null;          // { user, session, recoveryCodesRemaining }
  let saveTimer = null;

  function csrfToken() {
    const m = document.cookie.match(/(?:^|;\s*)set_csrf=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function redirectToLogin() { location.replace('login.html'); }

  async function api(path, opts) {
    const options = opts || {};
    const method = options.method || (options.body !== undefined ? 'POST' : 'GET');
    const headers = {};
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrfToken();
    const res = await fetch(API + path, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
    let data = {};
    try { data = await res.json(); } catch (_) { /* empty body */ }
    if (res.status === 401) { redirectToLogin(); throw new Error('unauthenticated'); }
    return { ok: res.ok, status: res.status, data };
  }

  function normalizeState(parsed) {
    const merged = structuredClone(DEFAULT_STATE);
    if (!parsed || typeof parsed !== 'object') return merged;
    merged.transactions = Array.isArray(parsed.transactions) ? parsed.transactions : [];
    merged.budgets = parsed.budgets && typeof parsed.budgets === 'object' ? parsed.budgets : {};
    merged.settings = Object.assign(merged.settings, parsed.settings || {});
    merged.settings.profile = Object.assign({ name: '', email: '' }, (parsed.settings || {}).profile || {});
    return merged;
  }

  let state = structuredClone(DEFAULT_STATE);

  /* Persist to the signed-in user's account. Writes are debounced so rapid
     edits collapse into a single request. localStorage is kept only as a
     throwaway cache for the current tab. */
  function save() {
    state.settings.seeded = true;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) { /* cache is optional */ }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api('/state', { method: 'PUT', body: { state } })
        .then((r) => { if (!r.ok) toast('Could not sync your changes to the server.', 'error'); })
        .catch(() => { /* unauthenticated / offline — api() handles redirects */ });
    }, 400);
  }

  function discardCache() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* ignore */ }
  }

  /* Seed a realistic starting dataset on the very first visit so every
     chart and report is populated right away. */
  function withSeed(s) {
    const now = new Date();
    const at = (monthsBack, day) => toISO(new Date(now.getFullYear(), now.getMonth() - monthsBack, day, 12));
    let n = 0;
    const add = (type, amount, category, date, description) =>
      s.transactions.push({ id: uid() + '-' + (n++), type, amount, category, date, description, createdAt: parseISO(date).getTime() });

    for (let m = 2; m >= 0; m--) {
      add('income', 65000, 'Salary', at(m, 1), 'Monthly salary');
      add('expense', 18000, 'Bills', at(m, 5), 'Rent & utilities');
      add('expense', 8500, 'Food', at(m, 8), 'Groceries & dining');
      add('expense', 3200, 'Transport', at(m, 12), 'Fuel & cab');
      add('expense', 4500, 'Shopping', at(m, 15), 'Clothing & accessories');
      add('expense', 1500, 'Entertainment', at(m, 18), 'Movie night');
      add('expense', 2200, 'Health', at(m, 21), 'Pharmacy');
    }
    add('income', 12000, 'Freelancing', at(1, 22), 'Website project');
    add('income', 5000, 'Gift', at(0, 10), 'Birthday gift');
    add('expense', 3000, 'Education', at(0, 11), 'Online course');
    add('expense', 1800, 'Food', at(0, 13), 'Team lunch');

    const mk = currentMonthKey();
    s.budgets[mk] = { overall: 45000, categories: { Food: 10000, Shopping: 6000, Bills: 20000, Transport: 5000 } };
    return s;
  }

  /* ------------------------------------------------------------------ *
   * 4. Money formatting
   * ------------------------------------------------------------------ */
  function currency() { return CURRENCIES[state.settings.currency] || CURRENCIES.INR; }
  function fmtMoney(n) {
    const c = currency();
    try {
      return new Intl.NumberFormat(c.locale, {
        style: 'currency', currency: c.code, maximumFractionDigits: 2, minimumFractionDigits: 0
      }).format(Number(n) || 0);
    } catch (e) {
      return c.symbol + (Number(n) || 0).toLocaleString();
    }
  }
  function fmtMoneySigned(n) { return (n > 0 ? '+' : '') + fmtMoney(n); }

  /* ------------------------------------------------------------------ *
   * 5. Derived data
   * ------------------------------------------------------------------ */
  function totals(list) {
    let income = 0, expense = 0;
    (list || state.transactions).forEach(t => { if (t.type === 'income') income += t.amount; else expense += t.amount; });
    return { income: round2(income), expense: round2(expense), balance: round2(income - expense) };
  }
  function inRange(iso, fromISO, toISOStr) {
    if (fromISO && iso < fromISO) return false;
    if (toISOStr && iso > toISOStr) return false;
    return true;
  }
  function txOfMonth(monthKey) { return state.transactions.filter(t => monthKeyOf(t.date) === monthKey); }
  function monthTotals(monthKey) { return totals(txOfMonth(monthKey)); }

  function expenseByCategory(list) {
    const map = {};
    (list || state.transactions).forEach(t => {
      if (t.type !== 'expense') return;
      map[t.category] = round2((map[t.category] || 0) + t.amount);
    });
    return Object.keys(map)
      .map(cat => ({ label: cat, value: map[cat], color: meta(cat).color, emoji: meta(cat).emoji }))
      .sort((a, b) => b.value - a.value);
  }
  function incomeByCategory(list) {
    const map = {};
    (list || state.transactions).forEach(t => {
      if (t.type !== 'income') return;
      map[t.category] = round2((map[t.category] || 0) + t.amount);
    });
    return Object.keys(map)
      .map(cat => ({ label: cat, value: map[cat], color: meta(cat).color, emoji: meta(cat).emoji }))
      .sort((a, b) => b.value - a.value);
  }

  /* ------------------------------------------------------------------ *
   * 6. Chart builders (hand-rolled SVG)
   * ------------------------------------------------------------------ */
  let gradSeq = 0;

  function buildGroupedBars(labels, series) {
    const W = 700, H = 300, padL = 62, padR = 18, padT = 18, padB = 42;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const all = series.flatMap(s => s.values);
    const max = niceMax(Math.max.apply(null, all.concat([0])));
    const yFor = v => padT + plotH - (max ? (v / max) * plotH : 0);

    let grid = '';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const yy = padT + plotH - (i / ticks) * plotH;
      grid += `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/>`;
      grid += `<text class="bar-axis-text" x="${padL - 10}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${compactNumber(max * i / ticks)}</text>`;
    }
    const groupW = plotW / (labels.length || 1);
    const barW = Math.max(5, Math.min(24, (groupW * 0.6) / series.length));
    const gap = 4;
    let bars = '';
    labels.forEach((lb, i) => {
      const gx = padL + i * groupW + groupW / 2;
      const totalW = barW * series.length + gap * (series.length - 1);
      let sx = gx - totalW / 2;
      series.forEach(s => {
        const v = s.values[i] || 0;
        const h = max ? (v / max) * plotH : 0;
        bars += `<rect class="chart-anim" x="${sx.toFixed(1)}" y="${(padT + plotH - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(h, 0).toFixed(1)}" rx="4" fill="${s.color}">` +
          `<title>${esc(lb)} · ${esc(s.name)}: ${esc(fmtMoney(v))}</title></rect>`;
        sx += barW + gap;
      });
      bars += `<text class="bar-axis-text" x="${gx.toFixed(1)}" y="${H - padB + 22}" text-anchor="middle">${esc(lb)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet"><g class="bar-grid">${grid}</g>${bars}</svg>`;
  }

  function buildLine(labels, values, color) {
    const W = 700, H = 300, padL = 62, padR = 18, padT = 18, padB = 42;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const max = niceMax(Math.max.apply(null, values.concat([0])));
    const n = values.length || 1;
    const xFor = i => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const yFor = v => padT + plotH - (max ? (v / max) * plotH : 0);

    let grid = '';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const yy = padT + plotH - (i / ticks) * plotH;
      grid += `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/>`;
      grid += `<text class="bar-axis-text" x="${padL - 10}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${compactNumber(max * i / ticks)}</text>`;
    }

    const gid = 'lg' + (++gradSeq);
    const pts = values.map((v, i) => `${xFor(i).toFixed(1)} ${yFor(v).toFixed(1)}`);
    const linePath = pts.map((p, i) => (i ? 'L' : 'M') + p).join(' ');
    const areaPath = `M${padL} ${padT + plotH} L` + pts.join(' L') + ` L${xFor(n - 1).toFixed(1)} ${padT + plotH} Z`;

    const step = Math.max(1, Math.ceil(n / 8));
    let xLabels = '';
    labels.forEach((lb, i) => {
      if (i % step !== 0 && i !== n - 1) return;
      xLabels += `<text class="bar-axis-text" x="${xFor(i).toFixed(1)}" y="${H - padB + 22}" text-anchor="middle">${esc(lb)}</text>`;
    });

    let dots = '';
    values.forEach((v, i) => {
      dots += `<circle cx="${xFor(i).toFixed(1)}" cy="${yFor(v).toFixed(1)}" r="3.5" fill="${color}" style="stroke:var(--surface)" stroke-width="2">` +
        `<title>${esc(labels[i])}: ${esc(fmtMoney(v))}</title></circle>`;
    });

    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${color}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
      </linearGradient></defs>
      <g class="bar-grid">${grid}</g>
      <path d="${areaPath}" fill="url(#${gid})"/>
      <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}${xLabels}
    </svg>`;
  }

  function buildDonut(entries, centerLabel, centerValue) {
    const W = 220, H = 220, cx = 110, cy = 110, r = 76, sw = 26;
    const total = entries.reduce((a, e) => a + e.value, 0);
    const C = 2 * Math.PI * r;
    let offset = 0, segs = '';
    entries.forEach(e => {
      const frac = total ? e.value / total : 0;
      const len = frac * C;
      segs += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${e.color}" stroke-width="${sw}" ` +
        `stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" ` +
        `transform="rotate(-90 ${cx} ${cy})"><title>${esc(e.label)}: ${esc(fmtMoney(e.value))} (${(frac * 100).toFixed(1)}%)</title></circle>`;
      offset += len;
    });
    return `<svg viewBox="0 0 ${W} ${H}" style="max-width:250px;margin:0 auto;display:block" preserveAspectRatio="xMidYMid meet">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" style="stroke:var(--surface-3)" stroke-width="${sw}"/>
      ${segs}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" class="donut-center__label">${esc(centerLabel)}</text>
      <text x="${cx}" y="${cy + 22}" text-anchor="middle" class="donut-center__value">${esc(centerValue)}</text>
    </svg>`;
  }

  function donutLegend(entries) {
    const total = entries.reduce((a, e) => a + e.value, 0) || 1;
    return `<div class="chart-legend">` + entries.map(e =>
      `<span class="chart-legend__item"><span class="chart-legend__swatch" style="background:${e.color}"></span>${esc(e.label)}` +
      `<span class="chart-legend__val">${(e.value / total * 100).toFixed(0)}%</span></span>`).join('') + `</div>`;
  }

  function buildBarList(entries) {
    const max = Math.max.apply(null, entries.map(e => e.value).concat([1]));
    return `<div class="usage-list">` + entries.map(e => `
      <div class="usage-item">
        <div class="usage-item__top">
          <span class="usage-item__name">${e.emoji ? `<span class="cat-chip__emoji">${e.emoji}</span>` : ''}${esc(e.label)}</span>
          <span class="usage-item__amt">${esc(fmtMoney(e.value))}</span>
        </div>
        <div class="progress"><div class="progress__bar" style="width:${(e.value / max * 100).toFixed(1)}%;background:${e.color}"></div></div>
      </div>`).join('') + `</div>`;
  }

  const chartEmpty = (msg) => `<div class="chart-empty">${esc(msg || 'No data for this period yet.')}</div>`;

  /* ------------------------------------------------------------------ *
   * 7. Toasts & confirm dialog
   * ------------------------------------------------------------------ */
  function toast(message, kind, timeout) {
    const box = $('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast toast--' + (kind || 'info');
    const icon = kind === 'success' ? 'check-circle' : kind === 'error' ? 'alert' : 'info';
    el.innerHTML = `<span data-icon="${icon}"></span><span>${esc(message)}</span>`;
    box.appendChild(el);
    paintIcons(el);
    const t = setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 320);
    }, timeout || 3200);
    el.addEventListener('click', () => { clearTimeout(t); el.remove(); });
  }

  let confirmResolver = null;
  function showConfirm(opts) {
    const o = opts || {};
    $('#confirmTitle').textContent = o.title || 'Are you sure?';
    $('#confirmText').textContent = o.text || 'This action cannot be undone.';
    $('#confirmOk').textContent = o.okText || 'Delete';
    const modal = $('#confirmModal');
    modal.hidden = false;
    return new Promise(resolve => { confirmResolver = resolve; });
  }
  function closeConfirm(result) {
    const modal = $('#confirmModal');
    if (modal.hidden) return;
    modal.hidden = true;
    if (confirmResolver) { const r = confirmResolver; confirmResolver = null; r(result); }
  }

  /* ------------------------------------------------------------------ *
   * 8. Icons
   * ------------------------------------------------------------------ */
  const ICONS = {
    'grid': '<path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>',
    'arrow-down-circle': '<circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12l4 4 4-4"/>',
    'arrow-up-circle': '<circle cx="12" cy="12" r="10"/><path d="M12 16V8M8 12l4-4 4 4"/>',
    'list': '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    'chart': '<path d="M3 3v18h18"/><path d="M7 15l3-4 3 3 5-7"/>',
    'target': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    'user': '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    'menu': '<path d="M3 6h18M3 12h18M3 18h18"/>',
    'moon': '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    'sun': '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'check': '<path d="M20 6L9 17l-5-5"/>',
    'check-circle': '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4L12 14.01l-3-3"/>',
    'x': '<path d="M18 6L6 18M6 6l12 12"/>',
    'search': '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
    'upload': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/>',
    'file': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h6"/>',
    'trash': '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    'edit': '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>',
    'alert': '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    'info': '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    'inbox': '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.5h13l3.5 6.5v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
    'chevron-right': '<path d="M9 18l6-6-6-6"/>',
    'wallet': '<path d="M20 7H5a2 2 0 0 1-2-2 2 2 0 0 1 2-2h13v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V9H5"/><path d="M16 13h.01"/>',
    'piggy': '<path d="M19 9a3 3 0 0 0-3-3H8a5 5 0 0 0-5 5v2a4 4 0 0 0 4 4h1v3h3v-3h4v3h3v-3.2A5 5 0 0 0 21 13v-1h1V9z"/><path d="M16 10h.01"/>',
    'trending-up': '<path d="M23 6l-9.5 9.5-5-5L1 18"/><path d="M17 6h6v6"/>',
    'trending-down': '<path d="M23 18l-9.5-9.5-5 5L1 6"/><path d="M17 18h6v-6"/>',
    'calendar': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    'shield': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    'key': '<circle cx="7.5" cy="15.5" r="3.5"/><path d="m10 13 8-8 2 2m-5 3 3 3"/>',
    'mail': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 6 10-6"/>',
    'copy': '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    'monitor': '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'
  };

  function iconSvg(name) {
    const path = ICONS[name] || ICONS['info'];
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  }
  function paintIcons(root) {
    $$('[data-icon]', root || document).forEach(el => {
      const name = el.getAttribute('data-icon');
      if (el.dataset.iconPainted === name) return;
      el.innerHTML = iconSvg(name);
      el.dataset.iconPainted = name;
    });
  }

  /* ------------------------------------------------------------------ *
   * 9. Navigation
   * ------------------------------------------------------------------ */
  let activeView = 'dashboard';

  function showView(name, opts) {
    if (!VIEW_META[name]) name = 'dashboard';
    activeView = name;

    $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + name));
    $$('.nav-item').forEach(b => b.classList.toggle('is-active', b.dataset.view === name));

    const metaInfo = VIEW_META[name];
    $('#pageTitle').textContent = metaInfo.title;
    $('#pageSubtitle').textContent = metaInfo.sub;
    document.title = `${metaInfo.title} · Smart Expense Tracker`;

    closeSidebar();
    if (!opts || opts.render !== false) renderView(name);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openSidebar() { $('#sidebar').classList.add('is-open'); $('#overlay').classList.add('is-visible'); }
  function closeSidebar() { $('#sidebar').classList.remove('is-open'); $('#overlay').classList.remove('is-visible'); }

  /* ------------------------------------------------------------------ *
   * 10. Rendering
   * ------------------------------------------------------------------ */
  function renderView(name) {
    switch (name) {
      case 'dashboard': renderDashboard(); break;
      case 'income': renderRecentIncome(); break;
      case 'expense': renderRecentExpense(); break;
      case 'transactions': renderTransactions(); break;
      case 'analytics': renderAnalytics(); break;
      case 'budget': renderBudget(); break;
      case 'profile': renderProfile(); break;
      case 'security': renderSecurity(); break;
    }
    paintIcons();
  }

  function refresh() {
    updateCurrencyUI();
    renderMeta();
    renderView(activeView);
  }

  function updateCurrencyUI() {
    const sym = currency().symbol;
    $$('[data-currency-symbol]').forEach(el => { el.textContent = sym; });
    const sel = $('#currencyTop');
    if (sel) sel.value = state.settings.currency;
    const psel = $('#profileCurrency');
    if (psel) psel.value = state.settings.currency;
  }

  /* ---------- Stat cards ---------- */
  function renderStatCards() {
    const t = totals();
    const mk = currentMonthKey();
    const cm = monthTotals(mk);
    const pk = toISO(addMonths(new Date(), -1)).slice(0, 7);
    const pm = monthTotals(pk);

    let spendDelta = '';
    if (pm.expense > 0) {
      const diff = cm.expense - pm.expense;
      const pct = Math.abs(diff / pm.expense * 100).toFixed(0);
      spendDelta = diff >= 0
        ? `<span class="stat-card__delta delta--down">${iconSvg('trending-up')} ${pct}% vs last month</span>`
        : `<span class="stat-card__delta delta--up">${iconSvg('trending-down')} ${pct}% vs last month</span>`;
    } else {
      spendDelta = `<span class="stat-card__delta delta--flat">This month</span>`;
    }

    const netDelta = cm.balance >= 0
      ? `<span class="stat-card__delta delta--up">${cm.balance >= 0 ? 'Positive' : 'Negative'} this month · ${esc(fmtMoney(cm.balance))}</span>`
      : `<span class="stat-card__delta delta--down">Overspent by ${esc(fmtMoney(Math.abs(cm.balance)))}</span>`;

    const cards = [
      { label: 'Total Balance', value: fmtMoney(t.balance), icon: 'wallet', color: t.balance >= 0 ? 'var(--primary)' : 'var(--expense)', soft: t.balance >= 0 ? 'var(--primary-soft)' : 'var(--expense-soft)', delta: netDelta },
      { label: 'Total Income', value: fmtMoney(t.income), icon: 'arrow-down-circle', color: 'var(--income)', soft: 'var(--income-soft)', delta: `<span class="stat-card__delta delta--flat">Across all time</span>` },
      { label: 'Total Expenses', value: fmtMoney(t.expense), icon: 'arrow-up-circle', color: 'var(--expense)', soft: 'var(--expense-soft)', delta: `<span class="stat-card__delta delta--flat">Across all time</span>` },
      { label: 'Monthly Spending', value: fmtMoney(cm.expense), icon: 'calendar', color: 'var(--warning)', soft: 'var(--warning-soft)', delta: spendDelta }
    ];

    $('#statCards').innerHTML = cards.map(c => `
      <div class="stat-card" style="--accent:${c.color};--accent-soft:${c.soft}">
        <div class="stat-card__top">
          <span class="stat-card__icon">${iconSvg(c.icon)}</span>
        </div>
        <p class="stat-card__label">${esc(c.label)}</p>
        <p class="stat-card__value">${esc(c.value)}</p>
        ${c.delta}
      </div>`).join('');
  }

  function renderDashboard() {
    renderStatCards();

    /* Income vs expenses – last 6 months */
    const labels = [], inc = [], exp = [];
    for (let i = 5; i >= 0; i--) {
      const k = toISO(addMonths(new Date(), -i)).slice(0, 7);
      const mt = monthTotals(k);
      labels.push(shortMonth(k));
      inc.push(mt.income);
      exp.push(mt.expense);
    }
    const hasBars = inc.some(v => v > 0) || exp.some(v => v > 0);
    $('#chartMonthlyBars').innerHTML = hasBars
      ? buildGroupedBars(labels, [
          { name: 'Income', color: TYPE_COLORS.income, values: inc },
          { name: 'Expense', color: TYPE_COLORS.expense, values: exp }
        ])
      : chartEmpty('Add some transactions to see monthly comparisons.');

    const cm = monthTotals(currentMonthKey());
    $('#dashTrendBadge').textContent = cm.income === 0 && cm.expense === 0
      ? 'No activity'
      : (cm.balance >= 0 ? 'Surplus ' + fmtMoney(cm.balance) : 'Deficit ' + fmtMoney(Math.abs(cm.balance)));

    /* Current month donut */
    const catEntries = expenseByCategory(txOfMonth(currentMonthKey()));
    const totalSpent = catEntries.reduce((a, e) => a + e.value, 0);
    $('#chartDashDonut').innerHTML = catEntries.length
      ? buildDonut(catEntries, 'Spent', compactNumber(totalSpent)) + donutLegend(catEntries)
      : chartEmpty('No expenses recorded this month yet.');

    /* Recent transactions */
    const recent = state.transactions.slice().sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt)).slice(0, 6);
    $('#dashRecentList').innerHTML = recent.length ? miniListHTML(recent) : emptyHTML('inbox', 'No transactions yet. Add your first one!');

    /* Monthly summary */
    $('#dashSummaryMonth').textContent = monthLabel(currentMonthKey());
    const budget = state.budgets[currentMonthKey()] || {};
    const budgetLine = budget.overall
      ? `<div class="summary-row"><span class="summary-row__label"><span class="summary-row__dot" style="background:var(--primary)"></span>Budget remaining</span>
           <span class="summary-row__value" style="color:${(budget.overall - cm.expense) >= 0 ? 'var(--income)' : 'var(--expense)'}">${esc(fmtMoney(budget.overall - cm.expense))}</span></div>`
      : `<div class="summary-row"><span class="summary-row__label"><span class="summary-row__dot" style="background:var(--text-3)"></span>Monthly budget</span>
           <span class="summary-row__value"><button class="btn btn--soft btn--sm" data-goto="budget" type="button">Set budget</button></span></div>`;

    $('#dashSummary').innerHTML = `
      <div class="summary-row"><span class="summary-row__label"><span class="summary-row__dot" style="background:var(--income)"></span>Income</span><span class="summary-row__value amount--income">${esc(fmtMoney(cm.income))}</span></div>
      <div class="summary-row"><span class="summary-row__label"><span class="summary-row__dot" style="background:var(--expense)"></span>Expenses</span><span class="summary-row__value amount--expense">${esc(fmtMoney(cm.expense))}</span></div>
      ${budgetLine}
      <div class="summary-total"><span>Net savings</span><span style="color:${cm.balance >= 0 ? 'var(--income)' : 'var(--expense)'}">${esc(fmtMoneySigned(cm.balance))}</span></div>`;
  }

  function emptyHTML(icon, text) {
    return `<div class="empty"><span data-icon="${icon}"></span><p>${esc(text)}</p></div>`;
  }

  function miniListHTML(list) {
    return `<div class="mini-list">` + list.map(t => {
      const m = meta(t.category);
      return `<div class="mini-item">
        <span class="mini-item__icon">${m.emoji}</span>
        <span class="mini-item__main">
          <span class="mini-item__title">${esc(t.description || t.category)}</span>
          <span class="mini-item__meta">${esc(t.category)} · ${esc(fmtDateShort(t.date))}</span>
        </span>
        <span class="mini-item__amount ${t.type === 'income' ? 'amount--income' : 'amount--expense'}">${t.type === 'income' ? '+' : '−'}${esc(fmtMoney(t.amount))}</span>
      </div>`;
    }).join('') + `</div>`;
  }

  function renderRecentIncome() {
    const list = state.transactions.filter(t => t.type === 'income')
      .sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt)).slice(0, 5);
    $('#recentIncomeList').innerHTML = list.length ? miniListHTML(list) : emptyHTML('inbox', 'No income recorded yet.');
  }
  function renderRecentExpense() {
    const list = state.transactions.filter(t => t.type === 'expense')
      .sort((a, b) => (b.date.localeCompare(a.date)) || (b.createdAt - a.createdAt)).slice(0, 5);
    $('#recentExpenseList').innerHTML = list.length ? miniListHTML(list) : emptyHTML('inbox', 'No expenses recorded yet.');
  }

  /* ---------- Transactions ---------- */
  function getFilters() {
    return {
      q: ($('#txSearch').value || '').trim().toLowerCase(),
      type: $('#txType').value,
      category: $('#txCategory').value,
      sort: $('#txSort').value,
      from: $('#txFrom').value,
      to: $('#txTo').value
    };
  }

  function getFilteredTransactions() {
    const f = getFilters();
    let list = state.transactions.filter(t => {
      if (f.type !== 'all' && t.type !== f.type) return false;
      if (f.category !== 'all' && t.category !== f.category) return false;
      if (!inRange(t.date, f.from, f.to)) return false;
      if (f.q) {
        const hay = (t.description + ' ' + t.category).toLowerCase();
        if (!hay.includes(f.q)) return false;
      }
      return true;
    });
    const dir = f.sort.endsWith('asc') ? 1 : -1;
    if (f.sort.startsWith('amount')) {
      list.sort((a, b) => (a.amount - b.amount) * dir || a.date.localeCompare(b.date));
    } else {
      list.sort((a, b) => a.date.localeCompare(b.date) * dir || (a.createdAt - b.createdAt) * dir);
    }
    return list;
  }

  function renderTransactions() {
    const list = getFilteredTransactions();
    const body = $('#txTableBody');

    $('#txCount').textContent = list.length + (list.length === 1 ? ' transaction' : ' transactions');

    if (!list.length) {
      body.innerHTML = '';
      $('#txEmpty').hidden = false;
      $('#txTable').style.display = state.transactions.length ? '' : 'none';
    } else {
      $('#txEmpty').hidden = true;
      $('#txTable').style.display = '';
      body.innerHTML = list.map(t => {
        const m = meta(t.category);
        return `<tr data-id="${esc(t.id)}">
          <td>${esc(fmtDate(t.date))}</td>
          <td><span class="type-tag type-tag--${t.type}">${t.type === 'income' ? 'Income' : 'Expense'}</span></td>
          <td><span class="cat-chip"><span class="cat-chip__emoji">${m.emoji}</span>${esc(t.category)}</span></td>
          <td><span class="row-desc" title="${esc(t.description || '')}">${esc(t.description || '—')}</span></td>
          <td class="ta-right"><strong class="${t.type === 'income' ? 'amount--income' : 'amount--expense'}">${t.type === 'income' ? '+' : '−'}${esc(fmtMoney(t.amount))}</strong></td>
          <td class="ta-right">
            <span class="row-actions">
              <button class="row-btn" data-action="edit" data-id="${esc(t.id)}" title="Edit" type="button">${iconSvg('edit')}</button>
              <button class="row-btn row-btn--del" data-action="delete" data-id="${esc(t.id)}" title="Delete" type="button">${iconSvg('trash')}</button>
            </span>
          </td>
        </tr>`;
      }).join('');
    }
  }

  function renderCategoryFilter() {
    const sel = $('#txCategory');
    const current = sel.value || 'all';
    const cats = Array.from(new Set(INCOME_CATEGORIES.concat(EXPENSE_CATEGORIES)));
    sel.innerHTML = `<option value="all">All categories</option>` +
      cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    sel.value = (current === 'all' || cats.indexOf(current) !== -1) ? current : 'all';
  }

  /* ---------- Analytics ---------- */
  let reportRange = 'month';

  function getReportPeriod() {
    const now = new Date();
    if (reportRange === 'week') {
      const start = startOfWeek(now);
      const end = addDays(start, 6);
      return { start: toISO(start), end: toISO(end), label: 'This week', days: 7, startDate: start };
    }
    if (reportRange === 'year') {
      return { start: toISO(new Date(now.getFullYear(), 0, 1)), end: toISO(new Date(now.getFullYear(), 11, 31)), label: String(now.getFullYear()), months: 12 };
    }
    return { start: toISO(new Date(now.getFullYear(), now.getMonth(), 1)), end: toISO(new Date(now.getFullYear(), now.getMonth() + 1, 0)), label: monthLabel(currentMonthKey()) };
  }

  function renderAnalytics() {
    const p = getReportPeriod();
    const list = state.transactions.filter(t => inRange(t.date, p.start, p.end));
    const tt = totals(list);

    /* Summary */
    const daysSpan = Math.max(1, Math.round((parseISO(p.end) - parseISO(p.start)) / 86400000) + 1);
    const avg = round2(tt.expense / daysSpan);
    const savingRate = tt.income > 0 ? round2((tt.balance / tt.income) * 100) : 0;
    $('#reportSummary').innerHTML = `
      <div class="report-stat"><p class="report-stat__label">Income</p><p class="report-stat__value amount--income">${esc(fmtMoney(tt.income))}</p></div>
      <div class="report-stat"><p class="report-stat__label">Expenses</p><p class="report-stat__value amount--expense">${esc(fmtMoney(tt.expense))}</p></div>
      <div class="report-stat"><p class="report-stat__label">Net</p><p class="report-stat__value" style="color:${tt.balance >= 0 ? 'var(--income)' : 'var(--expense)'}">${esc(fmtMoneySigned(tt.balance))}</p></div>
      <div class="report-stat"><p class="report-stat__label">Saving rate</p><p class="report-stat__value">${savingRate}%</p></div>`;

    /* Bars */
    let labels = [], inc = [], exp = [];
    if (reportRange === 'year') {
      for (let m = 0; m < 12; m++) {
        const k = `${new Date().getFullYear()}-${pad2(m + 1)}`;
        const mt = monthTotals(k);
        labels.push(shortMonth(k)); inc.push(mt.income); exp.push(mt.expense);
      }
      $('#analyticsBarsSub').textContent = 'Monthly comparison for ' + new Date().getFullYear();
    } else if (reportRange === 'week') {
      const s = parseISO(p.start);
      for (let i = 0; i < 7; i++) {
        const d = addDays(s, i); const iso = toISO(d);
        const day = state.transactions.filter(t => t.date === iso);
        labels.push(d.toLocaleDateString(undefined, { weekday: 'short' }));
        inc.push(totals(day).income); exp.push(totals(day).expense);
      }
      $('#analyticsBarsSub').textContent = 'Daily comparison for this week';
    } else {
      const s = parseISO(p.start);
      const n = daysInMonth(s.getFullYear(), s.getMonth());
      for (let i = 1; i <= n; i++) {
        const iso = toISO(new Date(s.getFullYear(), s.getMonth(), i));
        const day = state.transactions.filter(t => t.date === iso);
        labels.push(String(i));
        inc.push(totals(day).income); exp.push(totals(day).expense);
      }
      $('#analyticsBarsSub').textContent = monthLabel(currentMonthKey());
    }
    const hasBars = inc.some(v => v > 0) || exp.some(v => v > 0);
    $('#chartAnalyticsBars').innerHTML = hasBars
      ? buildGroupedBars(labels, [
          { name: 'Income', color: TYPE_COLORS.income, values: inc },
          { name: 'Expense', color: TYPE_COLORS.expense, values: exp }
        ])
      : chartEmpty('No activity in this period.');

    /* Donut – expense categories */
    const cats = expenseByCategory(list);
    const totalSpent = cats.reduce((a, e) => a + e.value, 0);
    $('#chartAnalyticsDonut').innerHTML = cats.length
      ? buildDonut(cats, 'Total spent', compactNumber(totalSpent)) + donutLegend(cats)
      : chartEmpty('No expenses in this period.');

    /* Trend line */
    let trendLabels = [], trendValues = [];
    if (reportRange === 'year') {
      for (let m = 0; m < 12; m++) {
        const k = `${new Date().getFullYear()}-${pad2(m + 1)}`;
        trendLabels.push(shortMonth(k));
        trendValues.push(monthTotals(k).expense);
      }
      $('#analyticsTrendSub').textContent = 'Monthly expenses across the year';
    } else {
      const s = reportRange === 'week' ? parseISO(p.start) : parseISO(p.start);
      const n = reportRange === 'week' ? 7 : daysInMonth(s.getFullYear(), s.getMonth());
      for (let i = 0; i < n; i++) {
        const d = addDays(s, i); const iso = toISO(d);
        trendLabels.push(reportRange === 'week' ? d.toLocaleDateString(undefined, { weekday: 'short' }) : String(i + 1));
        trendValues.push(totals(state.transactions.filter(t => t.date === iso)).expense);
      }
      $('#analyticsTrendSub').textContent = reportRange === 'week' ? 'Daily expenses for this week' : 'Daily expenses this month';
    }
    $('#chartAnalyticsLine').innerHTML = trendValues.some(v => v > 0)
      ? buildLine(trendLabels, trendValues, TYPE_COLORS.expense)
      : chartEmpty('No spending trend to show yet.');

    /* Category breakdown bars */
    $('#chartAnalyticsHBars').innerHTML = cats.length ? buildBarList(cats) : chartEmpty('No categories to break down.');
  }

  /* ---------- Budget ---------- */
  function budgetMonthKey() { return $('#budgetMonth').value || currentMonthKey(); }

  function renderBudgetForm() {
    $('#budgetMonth').value = $('#budgetMonth').value || currentMonthKey();
    const sym = currency().symbol;
    $('#budgetCategoryFields').innerHTML = EXPENSE_CATEGORIES.map(c => `
      <div class="field">
        <label for="bud-${esc(c)}">${esc(meta(c).emoji)} ${esc(c)}</label>
        <div class="input-affix">
          <span class="affix">${esc(sym)}</span>
          <input type="number" id="bud-${esc(c)}" data-budget-cat="${esc(c)}" min="0" step="1" placeholder="0" inputmode="decimal" />
        </div>
      </div>`).join('');
  }

  function fillBudgetForm() {
    const b = state.budgets[budgetMonthKey()] || {};
    $('#budgetOverall').value = b.overall || '';
    EXPENSE_CATEGORIES.forEach(c => {
      const input = $('#bud-' + CSS.escape(c));
      if (input) input.value = (b.categories && b.categories[c]) || '';
    });
  }

  function renderBudgetUsage() {
    const key = budgetMonthKey();
    const b = state.budgets[key] || {};
    const list = txOfMonth(key);
    const spentTotal = totals(list).expense;
    const byCat = expenseByCategory(list);

    $('#budgetUsageMonth').textContent = monthLabel(key);

    /* Alerts */
    const alerts = [];
    if (b.overall) {
      const pct = spentTotal / b.overall * 100;
      if (pct >= 100) alerts.push({ kind: 'bad', text: `You have exceeded your overall budget by ${fmtMoney(spentTotal - b.overall)} (${pct.toFixed(0)}% used).` });
      else if (pct >= 80) alerts.push({ kind: 'warn', text: `Heads up — you have used ${pct.toFixed(0)}% of your overall budget. ${fmtMoney(b.overall - spentTotal)} remaining.` });
    }
    if (b.categories) {
      Object.keys(b.categories).forEach(c => {
        const lim = b.categories[c]; if (!lim) return;
        const spent = (byCat.find(e => e.label === c) || { value: 0 }).value;
        const pct = spent / lim * 100;
        if (pct >= 100) alerts.push({ kind: 'bad', text: `${c} budget exceeded — ${fmtMoney(spent)} spent of ${fmtMoney(lim)} (${pct.toFixed(0)}%).` });
        else if (pct >= 80) alerts.push({ kind: 'warn', text: `${c} is at ${pct.toFixed(0)}% of its ${fmtMoney(lim)} limit.` });
      });
    }
    if (!alerts.length) {
      const msg = b.overall ? 'You are within budget — nice work!' : 'Set a budget to start tracking your limits.';
      alerts.push({ kind: 'good', text: msg });
    }
    $('#budgetAlerts').innerHTML = alerts.map(a =>
      `<div class="alert alert--${a.kind}">${iconSvg(a.kind === 'good' ? 'check-circle' : 'alert')}<span>${esc(a.text)}</span></div>`).join('');

    /* Status badge */
    const badge = $('#budgetStatusBadge');
    if (!b.overall) { badge.className = 'badge'; badge.textContent = 'No budget set'; }
    else {
      const pct = spentTotal / b.overall * 100;
      if (pct >= 100) { badge.className = 'badge badge--bad'; badge.textContent = 'Over budget'; }
      else if (pct >= 80) { badge.className = 'badge badge--warn'; badge.textContent = 'Near limit'; }
      else { badge.className = 'badge badge--good'; badge.textContent = 'On track'; }
    }

    /* Usage list */
    let rows = '';
    if (b.overall) {
      const pct = b.overall ? spentTotal / b.overall * 100 : 0;
      rows += usageRowHTML('Overall budget', spentTotal, b.overall, pct, '💰');
    }
    if (b.categories) {
      Object.keys(b.categories).forEach(c => {
        const lim = b.categories[c]; if (!lim) return;
        const spent = (byCat.find(e => e.label === c) || { value: 0 }).value;
        rows += usageRowHTML(c, spent, lim, spent / lim * 100, meta(c).emoji);
      });
    }
    if (!rows) {
      rows = `<div class="chart-empty">No budget defined for ${esc(monthLabel(key))}. Fill the form to get started.</div>`;
    } else {
      rows += `<div class="summary-row" style="margin-top:4px"><span class="summary-row__label">Total spent this month</span><span class="summary-row__value amount--expense">${esc(fmtMoney(spentTotal))}</span></div>`;
    }
    $('#budgetUsage').innerHTML = rows;
  }

  function usageRowHTML(name, spent, limit, pct, emoji) {
    const cls = pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : 'good';
    const color = cls === 'bad' ? 'var(--expense)' : cls === 'warn' ? 'var(--warning)' : 'var(--income)';
    return `<div class="usage-item">
      <div class="usage-item__top">
        <span class="usage-item__name"><span class="cat-chip__emoji">${emoji || '💠'}</span>${esc(name)}</span>
        <span class="usage-item__amt">${esc(fmtMoney(spent))} <small>/ ${esc(fmtMoney(limit))}</small></span>
      </div>
      <div class="progress"><div class="progress__bar progress__bar--${cls}" style="width:${clamp(pct, 0, 100).toFixed(1)}%"></div></div>
      <span class="usage-pct" style="color:${color}">${pct.toFixed(0)}% used</span>
    </div>`;
  }

  function renderBudget() {
    renderBudgetForm();
    fillBudgetForm();
    renderBudgetUsage();
  }

  /* ---------- Profile ---------- */
  function renderProfile() {
    const p = state.settings.profile;
    const name = p.name || 'User';
    $('#profileName').value = p.name || '';
    $('#profileEmail').value = p.email || '';
    $('#profileNameDisplay').textContent = name;
    $('#profileEmailDisplay').textContent = p.email || 'you@example.com';
    const initials = name.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'U';
    $('#profileAvatar').textContent = initials;
    $('#avatarInitials').textContent = initials;
    updateCurrencyUI();
  }

  function renderMeta() {
    $('#metaTxCount').textContent = String(state.transactions.length);
    try {
      const bytes = new Blob([JSON.stringify(state)]).size;
      $('#metaSize').textContent = bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB';
    } catch (e) { $('#metaSize').textContent = '—'; }
    const earliest = state.transactions.slice().sort((a, b) => a.date.localeCompare(b.date))[0];
    $('#metaSince').textContent = earliest ? fmtDate(earliest.date) : '—';
  }

  /* ---------- Security ---------- */
  function setBadge(el, kind, text) {
    if (!el) return;
    el.className = 'badge ' + kind;
    el.textContent = text;
  }

  function fmtDateTime(ms) {
    try {
      return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_) { return '—'; }
  }

  function deviceLabel(ua) {
    const s = String(ua || '');
    const browser = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Browser';
    const os = /Mac OS X/.test(s) ? 'macOS' : /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iOS' : /Linux/.test(s) ? 'Linux' : 'Unknown device';
    return `${browser} on ${os}`;
  }

  function renderSecurity() {
    renderSecurityStatic();
    refreshSecurity();
    loadSessions();
  }

  function renderSecurityStatic() {
    const u = (session && session.user) || {};
    if ($('#twoFactorToggle')) $('#twoFactorToggle').checked = Boolean(u.twoFactorEnabled);
    if ($('#notifyDevicesToggle')) $('#notifyDevicesToggle').checked = Boolean(u.notifyNewDevice);
    setBadge($('#sec2faBadge'), u.twoFactorEnabled ? 'badge--good' : 'badge--bad', u.twoFactorEnabled ? 'Enabled' : 'Disabled');
    setBadge($('#secVerifyBadge'), u.emailVerified ? 'badge--good' : 'badge--warn', u.emailVerified ? 'Verified' : 'Unverified');

    const remaining = (session && typeof session.recoveryCodesRemaining === 'number') ? session.recoveryCodesRemaining : 0;
    $('#secAccountMeta').innerHTML = [
      ['Signed in as', esc(u.email || '—')],
      ['Two-factor method', u.twoFactorEnabled ? 'Email one-time codes' : 'Disabled'],
      ['Inactivity timeout', '30 minutes'],
      ['Recovery codes left', String(remaining)]
    ].map(([k, v]) => `<div class="security-meta__row"><span>${esc(k)}</span><strong>${v}</strong></div>`).join('');

    if ($('#recoverySub')) $('#recoverySub').textContent = remaining
      ? `${remaining} unused ${remaining === 1 ? 'code' : 'codes'}`
      : 'No recovery codes yet';
  }

  async function refreshSecurity() {
    try {
      const me = await api('/me');
      if (me.ok) session = me.data;
    } catch (_) { return; }
    renderSecurityStatic();
  }

  async function loadSessions() {
    const box = $('#sessionsList');
    if (!box) return;
    let res;
    try { res = await api('/sessions'); } catch (_) { return; }
    if (!res.ok) return;
    const list = res.data.sessions || [];
    $('#sessionsSub').textContent = `${list.length} active ${list.length === 1 ? 'session' : 'sessions'}`;
    box.innerHTML = list.map((s) => `
      <div class="session-item ${s.current ? 'session-item--current' : ''}">
        <div class="session-item__info">
          <strong>${iconSvg('monitor')} ${esc(deviceLabel(s.userAgent))}</strong>
          <small>${esc(s.ip || 'unknown')} · active ${esc(fmtDateTime(s.lastSeen))}</small>
        </div>
        ${s.current ? '<span class="tag-current">This device</span>' : ''}
      </div>`).join('') || '<p class="muted-text">No active sessions found.</p>';
  }

  function showRecoveryCodes(codes) {
    const box = $('#recoveryCodesBox');
    box.hidden = false;
    box.innerHTML = codes.map(c => `<code>${esc(c)}</code>`).join('');
    $('#copyRecoveryBtn').hidden = false;
  }

  async function doLogout(allDevices) {
    clearTimeout(saveTimer);
    try { await api(allDevices ? '/logout-all' : '/logout', { method: 'POST' }); } catch (_) { /* already signed out */ }
    discardCache();
    location.replace('login.html');
  }

  /* ------------------------------------------------------------------ *
   * 11. Forms – add income / expense
   * ------------------------------------------------------------------ */
  function clearErrors(form) {
    $$('.field__error', form).forEach(e => { e.textContent = ''; });
    $$('input, select', form).forEach(i => i.classList.remove('is-invalid'));
  }
  function setError(id, msg) {
    const input = document.getElementById(id);
    if (input) input.classList.add('is-invalid');
    const el = document.querySelector(`[data-error-for="${id}"]`);
    if (el) el.textContent = msg;
  }

  function validateAmount(id, value) {
    const n = Number(value);
    if (value === '' || value == null) { setError(id, 'Please enter an amount.'); return null; }
    if (!isFinite(n) || isNaN(n)) { setError(id, 'Enter a valid number.'); return null; }
    if (n <= 0) { setError(id, 'Amount must be greater than zero.'); return null; }
    if (n > 1e12) { setError(id, 'Amount is unrealistically large.'); return null; }
    return round2(n);
  }

  function handleAdd(e, type) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const prefix = type === 'income' ? 'income' : 'expense';
    const amountEl = document.getElementById(prefix + 'Amount');
    const catEl = document.getElementById(prefix + 'Category');
    const dateEl = document.getElementById(prefix + 'Date');
    const descEl = document.getElementById(prefix + 'Description');

    const amount = validateAmount(prefix + 'Amount', amountEl.value);
    let ok = amount !== null;
    if (!catEl.value) { setError(prefix + 'Category', 'Please choose a category.'); ok = false; }
    if (!dateEl.value) { setError(prefix + 'Date', 'Please pick a date.'); ok = false; }
    else if (dateEl.value > todayISO()) { setError(prefix + 'Date', 'Date cannot be in the future.'); ok = false; }
    if (!ok) { toast('Please fix the highlighted fields.', 'error'); return; }

    state.transactions.push({
      id: uid(), type, amount, category: catEl.value,
      date: dateEl.value, description: descEl.value.trim(),
      createdAt: Date.now()
    });
    save();
    form.reset();
    dateEl.value = todayISO();
    toast(`${type === 'income' ? 'Income' : 'Expense'} added successfully.`, 'success');
    refresh();
  }

  /* ------------------------------------------------------------------ *
   * 12. Edit / delete
   * ------------------------------------------------------------------ */
  let editType = 'expense';

  function setEditTypeOptions(type) {
    editType = type;
    const cats = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    $('#editCategory').innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $$('#editTypeSeg .segmented__btn').forEach(b => b.classList.toggle('is-active', b.dataset.type === type));
  }

  function openEdit(id) {
    const t = state.transactions.find(x => x.id === id);
    if (!t) return;
    $('#editId').value = t.id;
    setEditTypeOptions(t.type);
    $('#editAmount').value = t.amount;
    $('#editCategory').value = t.category;
    $('#editDate').value = t.date;
    $('#editDescription').value = t.description || '';
    clearErrors($('#editForm'));
    $('#editModal').hidden = false;
    setTimeout(() => $('#editAmount').focus(), 50);
  }
  function closeEdit() { $('#editModal').hidden = true; }

  function handleEditSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const id = $('#editId').value;
    const t = state.transactions.find(x => x.id === id);
    if (!t) { closeEdit(); return; }

    const amount = validateAmount('editAmount', $('#editAmount').value);
    let ok = amount !== null;
    if (!$('#editDate').value) { setError('editDate', 'Please pick a date.'); ok = false; }
    if (!$('#editCategory').value) { setError('editCategory', 'Please choose a category.'); ok = false; }
    if (!ok) { toast('Please fix the highlighted fields.', 'error'); return; }

    t.type = editType;
    t.amount = amount;
    t.category = $('#editCategory').value;
    t.date = $('#editDate').value;
    t.description = $('#editDescription').value.trim();
    save();
    closeEdit();
    toast('Transaction updated.', 'success');
    refresh();
  }

  async function deleteTransaction(id) {
    const t = state.transactions.find(x => x.id === id);
    if (!t) return;
    const ok = await showConfirm({
      title: 'Delete transaction?',
      text: `${t.type === 'income' ? 'Income' : 'Expense'} of ${fmtMoney(t.amount)} (${t.category}) on ${fmtDate(t.date)} will be permanently removed.`,
      okText: 'Delete'
    });
    if (!ok) return;
    state.transactions = state.transactions.filter(x => x.id !== id);
    save();
    toast('Transaction deleted.', 'success');
    refresh();
  }

  /* ------------------------------------------------------------------ *
   * 13. Budget actions
   * ------------------------------------------------------------------ */
  function saveBudget() {
    const key = budgetMonthKey();
    const overall = round2(Number($('#budgetOverall').value) || 0);
    const categories = {};
    $$('[data-budget-cat]').forEach(inp => {
      const v = round2(Number(inp.value) || 0);
      if (v > 0) categories[inp.dataset.budgetCat] = v;
    });
    if (overall <= 0 && Object.keys(categories).length === 0) {
      delete state.budgets[key];
      save();
      toast('Budget cleared for ' + monthLabel(key) + '.', 'info');
      renderBudgetUsage();
      return;
    }
    state.budgets[key] = { overall, categories };
    save();
    toast('Budget saved for ' + monthLabel(key) + '.', 'success');
    renderBudgetUsage();
  }

  function clearBudget() {
    const key = budgetMonthKey();
    delete state.budgets[key];
    save();
    fillBudgetForm();
    renderBudgetUsage();
    toast('Budget cleared for ' + monthLabel(key) + '.', 'info');
  }

  /* ------------------------------------------------------------------ *
   * 14. Export / import / reports
   * ------------------------------------------------------------------ */
  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportCsv(all) {
    const list = all ? state.transactions.slice() : getFilteredTransactions();
    if (!list.length) { toast('No transactions to export.', 'info'); return; }
    list.sort((a, b) => a.date.localeCompare(b.date));
    const rows = [['Date', 'Type', 'Category', 'Description', 'Amount', 'Currency']];
    list.forEach(t => rows.push([t.date, t.type, t.category, t.description || '', t.amount, state.settings.currency]));
    const csv = rows.map(r => r.map(csvCell).join(',')).join('\r\n');
    download(`transactions-${todayISO()}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
    toast(`Exported ${list.length} transaction${list.length === 1 ? '' : 's'} to CSV.`, 'success');
  }

  function downloadReport() {
    const key = currentMonthKey();
    const list = txOfMonth(key).slice().sort((a, b) => a.date.localeCompare(b.date));
    const tt = totals(list);
    const cats = expenseByCategory(list);
    const b = state.budgets[key] || {};
    const p = state.settings.profile;
    const sym = currency().symbol;

    const catRows = cats.length
      ? cats.map(c => `<tr><td>${c.emoji} ${esc(c.label)}</td><td class="r">${esc(fmtMoney(c.value))}</td><td class="r">${(c.value / (tt.expense || 1) * 100).toFixed(1)}%</td></tr>`).join('')
      : `<tr><td colspan="3" class="c muted">No expenses this month</td></tr>`;

    const txRows = list.length
      ? list.map(t => `<tr><td>${esc(fmtDate(t.date))}</td><td>${t.type === 'income' ? 'Income' : 'Expense'}</td><td>${meta(t.category).emoji} ${esc(t.category)}</td><td>${esc(t.description || '—')}</td><td class="r ${t.type}">${t.type === 'income' ? '+' : '-'}${esc(fmtMoney(t.amount))}</td></tr>`).join('')
      : `<tr><td colspan="5" class="c muted">No transactions this month</td></tr>`;

    const budgetBlock = b.overall
      ? `<div class="kpi"><span>Monthly budget</span><strong>${esc(fmtMoney(b.overall))}</strong></div>
         <div class="kpi"><span>Budget remaining</span><strong>${esc(fmtMoney(b.overall - tt.expense))}</strong></div>`
      : '';

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Expense Report – ${esc(monthLabel(key))}</title>
<style>
  *{box-sizing:border-box}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;margin:0;padding:40px;background:#f4f6fb}
  .sheet{max-width:820px;margin:0 auto;background:#fff;border-radius:16px;padding:38px;box-shadow:0 12px 40px rgba(15,23,42,.12)}
  h1{font-size:24px;margin:0 0 4px}h2{font-size:15px;margin:30px 0 12px;text-transform:uppercase;letter-spacing:.06em;color:#6366f1}
  .sub{color:#64748b;font-size:14px;margin-bottom:8px}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:22px 0}
  .kpi{background:#f8fafc;border:1px solid #e6eaf1;border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:5px}
  .kpi span{font-size:12px;color:#64748b;font-weight:600}.kpi strong{font-size:19px}
  table{width:100%;border-collapse:collapse;font-size:14px}
  th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#94a3b8;padding:9px 10px;border-bottom:1px solid #e6eaf1}
  td{padding:10px;border-bottom:1px solid #eef2f7}.r{text-align:right}.c{text-align:center}
  .income{color:#10b981;font-weight:700}.expense{color:#f43f5e;font-weight:700}
  .muted{color:#94a3b8}
  footer{margin-top:34px;text-align:center;color:#94a3b8;font-size:12px}
  @media print{body{background:#fff;padding:0}.sheet{box-shadow:none;border-radius:0}}
</style></head><body><div class="sheet">
  <h1>Monthly Expense Report</h1>
  <p class="sub">${esc(monthLabel(key))}${p.name ? ' · ' + esc(p.name) : ''}</p>
  <div class="kpis">
    <div class="kpi"><span>Total Income</span><strong class="income">${esc(fmtMoney(tt.income))}</strong></div>
    <div class="kpi"><span>Total Expenses</span><strong class="expense">${esc(fmtMoney(tt.expense))}</strong></div>
    <div class="kpi"><span>Net Savings</span><strong>${esc(fmtMoney(tt.balance))}</strong></div>
    <div class="kpi"><span>Transactions</span><strong>${list.length}</strong></div>
    ${budgetBlock}
  </div>
  <h2>Spending by Category</h2>
  <table><thead><tr><th>Category</th><th class="r">Amount</th><th class="r">Share</th></tr></thead><tbody>${catRows}</tbody></table>
  <h2>Transactions (${list.length})</h2>
  <table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Description</th><th class="r">Amount</th></tr></thead><tbody>${txRows}</tbody></table>
  <footer>Generated by Smart Expense Tracker on ${esc(new Date().toLocaleString())} · Currency: ${esc(state.settings.currency)} (${esc(sym)})</footer>
</div></body></html>`;

    download(`expense-report-${key}.html`, html, 'text/html;charset=utf-8');
    toast('Monthly report downloaded.', 'success');
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.transactions)) throw new Error('Invalid file');
        const ok = await showConfirm({ title: 'Import data?', text: 'Your current data will be replaced by the imported backup.', okText: 'Import' });
        if (!ok) return;
        state.transactions = parsed.transactions;
        state.budgets = parsed.budgets && typeof parsed.budgets === 'object' ? parsed.budgets : {};
        state.settings = Object.assign(state.settings, parsed.settings || {});
        save();
        applyTheme(state.settings.theme);
        refresh();
        renderCategoryFilter();
        toast('Data imported successfully.', 'success');
      } catch (err) {
        toast('Could not import — the file is not a valid backup.', 'error');
      }
    };
    reader.readAsText(file);
  }

  async function clearAllData() {
    const ok = await showConfirm({
      title: 'Reset all data?',
      text: 'Every transaction, budget and preference will be permanently deleted from your account.',
      okText: 'Delete everything'
    });
    if (!ok) return;
    localStorage.removeItem(STORAGE_KEY);
    state = structuredClone(DEFAULT_STATE);
    state.settings.seeded = true;
    save();
    applyTheme('light');
    refresh();
    renderCategoryFilter();
    toast('All data has been reset.', 'info');
  }

  /* ------------------------------------------------------------------ *
   * 15. Theme + currency
   * ------------------------------------------------------------------ */
  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    state.settings.theme = t;
    const btn = $('#themeToggle');
    if (btn) { btn.innerHTML = iconSvg(t === 'dark' ? 'sun' : 'moon'); btn.dataset.iconPainted = ''; }
  }
  function toggleTheme() {
    applyTheme(state.settings.theme === 'dark' ? 'light' : 'dark');
    save();
  }

  function setCurrency(code) {
    if (!CURRENCIES[code]) return;
    state.settings.currency = code;
    save();
    updateCurrencyUI();
    refresh();
    renderCategoryFilter();
  }

  /* ------------------------------------------------------------------ *
   * 16. Wire up events
   * ------------------------------------------------------------------ */
  function bindEvents() {
    /* nav */
    $$('.nav-item').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
    document.addEventListener('click', (e) => {
      const g = e.target.closest('[data-goto]');
      if (g) showView(g.dataset.goto);
    });
    $('#menuBtn').addEventListener('click', openSidebar);
    $('#overlay').addEventListener('click', closeSidebar);
    $('#avatarBtn').addEventListener('click', () => showView('profile'));
    $('#themeToggle').addEventListener('click', toggleTheme);

    /* currency selects */
    const fillCurrency = (sel) => {
      sel.innerHTML = Object.keys(CURRENCIES).map(k => `<option value="${k}">${esc(CURRENCIES[k].label)}</option>`).join('');
      sel.value = state.settings.currency;
    };
    fillCurrency($('#currencyTop'));
    fillCurrency($('#profileCurrency'));
    $('#currencyTop').addEventListener('change', (e) => setCurrency(e.target.value));
    $('#profileCurrency').addEventListener('change', (e) => setCurrency(e.target.value));

    /* add forms */
    $('#incomeForm').addEventListener('submit', (e) => handleAdd(e, 'income'));
    $('#expenseForm').addEventListener('submit', (e) => handleAdd(e, 'expense'));

    /* transactions */
    $('#txSearch').addEventListener('input', renderTransactions);
    $('#txType').addEventListener('change', renderTransactions);
    $('#txCategory').addEventListener('change', renderTransactions);
    $('#txSort').addEventListener('change', renderTransactions);
    $('#txFrom').addEventListener('change', renderTransactions);
    $('#txTo').addEventListener('change', renderTransactions);
    $('#txClear').addEventListener('click', () => {
      $('#txSearch').value = ''; $('#txType').value = 'all'; $('#txCategory').value = 'all';
      $('#txSort').value = 'date-desc'; $('#txFrom').value = ''; $('#txTo').value = '';
      renderTransactions();
    });
    $('#txTableBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'edit') openEdit(btn.dataset.id);
      else if (btn.dataset.action === 'delete') deleteTransaction(btn.dataset.id);
    });
    $('#exportCsvBtn').addEventListener('click', () => exportCsv(false));
    $('#exportCsvBtn2').addEventListener('click', () => exportCsv(true));

    /* analytics range */
    $('#reportRange').addEventListener('click', (e) => {
      const btn = e.target.closest('.segmented__btn');
      if (!btn) return;
      $$('#reportRange .segmented__btn').forEach(b => b.classList.toggle('is-active', b === btn));
      reportRange = btn.dataset.range;
      renderAnalytics();
    });

    /* budget */
    $('#budgetMonth').addEventListener('change', () => { fillBudgetForm(); renderBudgetUsage(); });
    $('#saveBudgetBtn').addEventListener('click', saveBudget);
    $('#clearBudgetBtn').addEventListener('click', clearBudget);

    /* profile */
    $('#profileForm').addEventListener('submit', (e) => {
      e.preventDefault();
      clearErrors(e.currentTarget);
      const name = $('#profileName').value.trim();
      state.settings.profile = Object.assign({}, state.settings.profile, { name });
      save();
      renderProfile();
      toast('Profile saved.', 'success');
    });

    /* security */
    $('#logoutBtn').addEventListener('click', () => doLogout(false));
    $('#logoutAllBtn').addEventListener('click', () => doLogout(true));

    $('#twoFactorToggle').addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      e.target.disabled = true;
      const r = await api('/2fa', { body: { enabled } });
      e.target.disabled = false;
      if (!r.ok) { e.target.checked = !enabled; toast('Could not update two-factor authentication.', 'error'); return; }
      if (session && session.user) session.user.twoFactorEnabled = enabled;
      renderSecurityStatic();
      toast(enabled ? 'Two-factor authentication enabled.' : 'Two-factor authentication disabled.', enabled ? 'success' : 'info');
    });

    $('#notifyDevicesToggle').addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      e.target.disabled = true;
      const r = await api('/notify-devices', { body: { enabled } });
      e.target.disabled = false;
      if (!r.ok) { e.target.checked = !enabled; toast('Could not update notification settings.', 'error'); return; }
      if (session && session.user) session.user.notifyNewDevice = enabled;
      toast(enabled ? 'New device alerts enabled.' : 'New device alerts disabled.', 'success');
    });

    $('#changeEmailForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      clearErrors(e.currentTarget);
      const newEmail = $('#newEmail').value.trim();
      const password = $('#changeEmailPassword').value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { setError('newEmail', 'Enter a valid email address.'); return; }
      if (!password) { setError('changeEmailPassword', 'Enter your password.'); return; }
      const btn = $('#changeEmailBtn');
      btn.disabled = true;
      const r = await api('/change-email/request', { body: { newEmail, password } });
      btn.disabled = false;
      if (!r.ok) { toast(r.data.message || 'Could not start the email change.', 'error'); return; }
      $('#changeEmailConfirmWrap').hidden = false;
      $('#changeEmailCode').value = '';
      toast(r.data.message || 'Verification code sent.', 'success');
    });

    $('#changeEmailConfirmBtn').addEventListener('click', async () => {
      const errorEl = document.querySelector('[data-error-for="changeEmailCode"]');
      if (errorEl) errorEl.textContent = '';
      const code = $('#changeEmailCode').value.trim();
      if (!/^\d{6}$/.test(code)) { setError('changeEmailCode', 'Enter the 6-digit code.'); return; }
      const btn = $('#changeEmailConfirmBtn');
      btn.disabled = true;
      const r = await api('/change-email/confirm', { body: { code } });
      btn.disabled = false;
      if (!r.ok) { toast(r.data.message || 'Could not confirm the new email.', 'error'); return; }
      if (session && session.user) session.user.email = r.data.email;
      state.settings.profile.email = r.data.email;
      save();
      $('#changeEmailConfirmWrap').hidden = true;
      $('#changeEmailForm').reset();
      renderProfile();
      renderSecurityStatic();
      toast('Email address updated.', 'success');
    });

    $('#generateRecoveryBtn').addEventListener('click', async () => {
      const errorEl = document.querySelector('[data-error-for="recoveryPassword"]');
      if (errorEl) errorEl.textContent = '';
      const password = $('#recoveryPassword').value;
      if (!password) { setError('recoveryPassword', 'Enter your password.'); return; }
      const btn = $('#generateRecoveryBtn');
      btn.disabled = true;
      const r = await api('/recovery-codes/generate', { body: { password } });
      btn.disabled = false;
      if (!r.ok) { toast(r.data.message || 'Could not generate recovery codes.', 'error'); return; }
      showRecoveryCodes(r.data.codes);
      $('#recoveryPassword').value = '';
      if (session) session.recoveryCodesRemaining = r.data.codes.length;
      renderSecurityStatic();
      toast('New recovery codes generated — save them now, they are shown only once.', 'success');
    });

    $('#copyRecoveryBtn').addEventListener('click', () => {
      const codes = $$('#recoveryCodesBox code').map(c => c.textContent).join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(codes).then(
          () => toast('Recovery codes copied.', 'success'),
          () => toast('Copy failed — select the codes and copy manually.', 'error'));
      } else {
        toast('Copy not supported here — select the codes and copy manually.', 'info');
      }
    });

    $('#downloadReportBtn').addEventListener('click', downloadReport);
    $('#importBtn').addEventListener('click', () => $('#importFile').click());
    $('#importFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (f) importData(f);
      e.target.value = '';
    });
    $('#clearDataBtn').addEventListener('click', clearAllData);

    /* edit modal */
    $('#editTypeSeg').addEventListener('click', (e) => {
      const btn = e.target.closest('.segmented__btn');
      if (!btn) return;
      const prevCat = $('#editCategory').value;
      setEditTypeOptions(btn.dataset.type);
      if ($('#editCategory').querySelector(`option[value="${CSS.escape(prevCat)}"]`)) $('#editCategory').value = prevCat;
    });
    $('#editForm').addEventListener('submit', handleEditSubmit);

    /* confirm modal */
    $$('[data-close-confirm]').forEach(el => el.addEventListener('click', () => closeConfirm(false)));
    $('#confirmOk').addEventListener('click', () => closeConfirm(true));

    /* edit modal close */
    $$('[data-close-edit]').forEach(el => el.addEventListener('click', closeEdit));

    /* keyboard */
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#confirmModal').hidden) closeConfirm(false);
        if (!$('#editModal').hidden) closeEdit();
        closeSidebar();
      }
    });

    /* re-render charts on resize (SVG is responsive, but keeps layout tidy) */
    let rt;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => { if (activeView === 'analytics' || activeView === 'dashboard') renderView(activeView); }, 250);
    });
  }

  /* ------------------------------------------------------------------ *
   * 17. Startup — authenticate, then load this user's data
   * ------------------------------------------------------------------ */
  function mountUi() {
    const t = todayISO();
    $('#incomeDate').value = t;
    $('#expenseDate').value = t;
    $('#budgetMonth').value = currentMonthKey();
    bindEvents();
  }

  function renderAll() {
    applyTheme(state.settings.theme);
    renderCategoryFilter();
    updateCurrencyUI();
    renderMeta();
    renderProfile();
    showView('dashboard');
    paintIcons();
  }

  async function startup() {
    let me;
    try {
      me = await api('/me');
    } catch (_) {
      redirectToLogin();   // not authenticated (api() already redirects on 401)
      return;
    }
    if (!me.ok) { redirectToLogin(); return; }
    session = me.data;

    try {
      const res = await api('/state');
      if (res.ok && res.data && res.data.state) state = normalizeState(res.data.state);
    } catch (_) { return; }

    // The authenticated identity is authoritative for the profile.
    state.settings.profile = Object.assign({}, state.settings.profile, {
      name: session.user.name || state.settings.profile.name,
      email: session.user.email || state.settings.profile.email
    });

    // First run for this account — seed a realistic dataset so the
    // dashboard and reports are populated immediately.
    if (!state.settings.seeded && !state.transactions.length) {
      state = withSeed(state);
      save();
    }

    mountUi();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startup);
  } else {
    startup();
  }
})();
