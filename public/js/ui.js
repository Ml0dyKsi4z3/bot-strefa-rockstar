class SafeHtml {
  constructor(value) {
    this.value = String(value);
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new SafeHtml(value ?? '');

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function interpolate(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(interpolate).join('');
  return esc(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i += 1) {
    out += interpolate(values[i]) + strings[i + 1];
  }
  return new SafeHtml(out);
}

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  gamepad: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59l-.8 8A3.5 3.5 0 0 0 5.38 20.5c1.1 0 2.14-.5 2.83-1.36L9.5 17.5h5l1.29 1.64a3.6 3.6 0 0 0 2.83 1.36 3.5 3.5 0 0 0 3.48-3.91l-.8-8A4 4 0 0 0 17.32 5z"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  award: '<circle cx="12" cy="8" r="6"/><path d="M15.5 13 17 22l-5-3-5 3 1.5-9"/>',
  bot: '<rect x="3" y="8" width="18" height="12" rx="3"/><path d="M12 8V4M9 4h6M8 13h.01M16 13h.01M8 17h8"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  refresh: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.93 4.93 14.14 14.14"/>',
  note: '<path d="M4 4h16v12l-4 4H4z"/><path d="M8 9h8M8 13h5M16 20v-4h4"/>',
  crown: '<path d="m2 18 2-11 5 5 3-8 3 8 5-5 2 11z"/><path d="M2 22h20"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"/>',
  play: '<path d="m5 3 14 9-14 9z"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7M19 12H5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
};

export function icon(name, size = 18, cls = '') {
  const path = ICONS[name] || ICONS.info;
  return raw(
    `<svg class="icon ${esc(cls)}" width="${Number(size) || 18}" height="${Number(size) || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`,
  );
}

const dtf = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
const nf = new Intl.NumberFormat('pl-PL');

export function fmtDateTime(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  return Number.isNaN(d.getTime()) ? '—' : dtf.format(d);
}

export function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  return Number.isNaN(d.getTime()) ? '—' : df.format(d);
}

export function fmtNumber(value) {
  return nf.format(Math.round(Number(value) || 0));
}

export function fmtRelative(ms) {
  if (!ms) return '—';
  const diff = Number(ms) - Date.now();
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('pl-PL', { numeric: 'auto' });
  if (abs < 60000) return rtf.format(Math.round(diff / 1000), 'second');
  if (abs < 3600000) return rtf.format(Math.round(diff / 60000), 'minute');
  if (abs < 86400000) return rtf.format(Math.round(diff / 3600000), 'hour');
  if (abs < 2592000000) return rtf.format(Math.round(diff / 86400000), 'day');
  return rtf.format(Math.round(diff / 2592000000), 'month');
}

export function fmtDuration(ms) {
  if (ms === null || ms === undefined) return 'na zawsze';
  const abs = Math.abs(Number(ms) || 0);
  if (abs < 1000) return 'chwilę';
  const units = [['d', 86400000], ['godz.', 3600000], ['min', 60000], ['sek.', 1000]];
  const parts = [];
  let rest = abs;
  for (const [label, size] of units) {
    const amount = Math.floor(rest / size);
    if (amount > 0) {
      parts.push(`${amount} ${label}`);
      rest -= amount * size;
    }
    if (parts.length === 2) break;
  }
  return parts.join(' ');
}

export function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export const CASE_TYPE_LABELS = {
  warn: 'Ostrzeżenie',
  timeout: 'Timeout',
  kick: 'Kick',
  ban: 'Ban',
  roles_add: 'Nadanie ról',
  roles_remove: 'Odebranie ról',
};

export const CASE_STATUS_LABELS = {
  active: 'Aktywna',
  completed: 'Zakończona',
  expired: 'Wygasła',
  revoked: 'Uchylona',
};

export function caseTypeBadge(type) {
  const cls = { warn: 'badge-gold', timeout: 'badge-orange', kick: 'badge-purple', ban: 'badge-danger', roles_add: 'badge-info', roles_remove: 'badge-muted' }[type] || 'badge-muted';
  return html`<span class="badge ${cls}">${CASE_TYPE_LABELS[type] || type}</span>`;
}

export function caseStatusBadge(status, expiresAt = null) {
  let label = CASE_STATUS_LABELS[status] || status;
  let cls = { active: 'badge-danger', completed: 'badge-muted', expired: 'badge-warning', revoked: 'badge-info' }[status] || 'badge-muted';
  if (status === 'active' && expiresAt && Number(expiresAt) <= Date.now()) {
    label = 'Wygasła';
    cls = 'badge-warning';
  }
  return html`<span class="badge ${cls}">${label}</span>`;
}

export function badge(text, cls = 'badge-muted') {
  return html`<span class="badge ${cls}">${text}</span>`;
}

export function avatar(user, size = 36) {
  const src = user?.avatarUrl || '';
  const name = (user?.displayName || user?.display_name || user?.username || '?').trim();
  const initial = [...name][0]?.toUpperCase() || '?';
  if (!src) return html`<span class="avatar avatar-${size}" style="display:inline-flex;align-items:center;justify-content:center;background:#252a36;color:#f5b642;font-weight:700">${initial}</span>`;
  return html`<img class="avatar avatar-${size}" src="${src}" alt="" loading="lazy" referrerpolicy="no-referrer" />`;
}

export function userCell(user, { href = null, sub = null } = {}) {
  if (!user) return html`<span class="muted">Nieznany</span>`;
  const name = user.displayName || user.display_name || user.username || user.id || user.user_id;
  const nameEl = href ? html`<a class="user-name" href="${href}">${name}</a>` : html`<span class="user-name">${name}</span>`;
  const secondary = sub || (user.username ? `@${user.username}` : user.id || user.user_id || '');
  return html`<div class="user-cell">${avatar(user, 36)}<div class="user-cell-text">${nameEl}<span class="user-sub">${secondary}</span></div></div>`;
}

export function pageHead(title, subtitle = '', actions = raw('')) {
  return html`<div class="page-head"><div><h1 class="page-title">${title}</h1>${subtitle ? html`<p class="page-subtitle">${subtitle}</p>` : ''}</div>${actions ? html`<div class="page-actions">${actions}</div>` : ''}</div>`;
}

export function statCard({ label, value, meta = '', iconName = 'activity', color = '#F5B642' }) {
  return html`
    <div class="stat-card" style="--stat-color:${color}">
      <div class="stat-card-top"><span class="stat-label">${label}</span><span class="stat-icon">${icon(iconName, 20)}</span></div>
      <div class="stat-value">${value}</div>
      ${meta ? html`<div class="stat-meta">${meta}</div>` : ''}
    </div>`;
}

export function emptyState(text, { iconName = 'info', action = raw('') } = {}) {
  return html`<div class="empty-state"><div class="empty-icon">${icon(iconName, 26)}</div><p>${text}</p>${action}</div>`;
}

export function loadingBlock(text = 'Ładowanie danych…') {
  return html`<div class="loading-block"><span class="spinner"></span><span>${text}</span></div>`;
}

export function errorBlock(message) {
  return html`<div class="alert alert-danger">${icon('alert', 18)}<div><strong>Nie udało się wczytać danych.</strong><p>${message}</p></div></div>`;
}

export function pagination(page, totalPages, total, unit = 'pozycji') {
  const p = Number(page) || 1;
  const tp = Math.max(1, Number(totalPages) || 1);
  const totalText = html`<span class="pagination-total">Łącznie: <strong>${fmtNumber(total)}</strong> ${unit}</span>`;
  if (tp <= 1) return html`<div class="pagination">${totalText}</div>`;
  const buttons = [];
  const start = Math.max(1, p - 2);
  const end = Math.min(tp, p + 2);
  buttons.push(html`<button type="button" class="page-btn" data-page="${p - 1}" ${p <= 1 ? raw('disabled') : ''} aria-label="Poprzednia strona">${icon('chevronLeft', 16)}</button>`);
  if (start > 1) {
    buttons.push(html`<button type="button" class="page-btn" data-page="1">1</button>`);
    if (start > 2) buttons.push(html`<span class="page-gap">…</span>`);
  }
  for (let i = start; i <= end; i += 1) {
    buttons.push(html`<button type="button" class="page-btn ${i === p ? 'active' : ''}" data-page="${i}">${i}</button>`);
  }
  if (end < tp) {
    if (end < tp - 1) buttons.push(html`<span class="page-gap">…</span>`);
    buttons.push(html`<button type="button" class="page-btn" data-page="${tp}">${tp}</button>`);
  }
  buttons.push(html`<button type="button" class="page-btn" data-page="${p + 1}" ${p >= tp ? raw('disabled') : ''} aria-label="Następna strona">${icon('chevronRight', 16)}</button>`);
  return html`<div class="pagination">${totalText}<div class="pagination-buttons">${buttons}</div></div>`;
}

export function selectOptions(items, selected = '', { placeholder = null } = {}) {
  const list = [];
  if (placeholder !== null) list.push(html`<option value="">${placeholder}</option>`);
  const selectedSet = new Set(Array.isArray(selected) ? selected.map(String) : [String(selected ?? '')]);
  for (const item of items || []) {
    const opt = item && typeof item === 'object' ? item : { value: item, label: String(item ?? '') };
    const value = String(opt.value ?? '');
    list.push(html`<option value="${value}" ${selectedSet.has(value) ? raw('selected') : ''}>${opt.label ?? value}</option>`);
  }
  return raw(list.map((x) => x.toString()).join(''));
}

export function barChart(data, valueKey = 'messages', { color = '#F5B642', label = 'Wiadomości' } = {}) {
  const rows = data || [];
  const max = Math.max(1, ...rows.map((d) => Number(d[valueKey]) || 0));
  const total = rows.reduce((sum, d) => sum + (Number(d[valueKey]) || 0), 0);
  const bars = rows.map((d) => {
    const value = Number(d[valueKey]) || 0;
    const height = value > 0 ? Math.max(5, Math.round((value / max) * 100)) : 2;
    const day = String(d.day || '');
    const short = day.length >= 10 ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : day;
    return html`<div class="bar-col" title="${short}: ${fmtNumber(value)} (${label})">
      <div class="bar-value">${value > 0 ? fmtNumber(value) : ''}</div>
      <div class="bar-track"><div class="bar-fill" style="height:${height}%;background:${color}"></div></div>
      <div class="bar-label">${short}</div>
    </div>`;
  });
  return html`<div class="bar-chart-wrap"><div class="bar-chart" role="img" aria-label="Wykres: ${label}, suma ${total}">${bars}</div><div class="chart-foot">Suma w okresie: <strong>${fmtNumber(total)}</strong> • Maksimum dnia: <strong>${fmtNumber(Math.max(0, ...rows.map((d) => Number(d[valueKey]) || 0)))}</strong></div></div>`;
}

export function debounce(fn, ms = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function toast(message, type = 'info', timeout = 4500) {
  const root = document.getElementById('toasts');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : type === 'warning' ? 'alert' : 'info';
  el.innerHTML = html`<span class="toast-icon">${icon(iconName, 18)}</span><span class="toast-text">${message}</span><button type="button" class="toast-close" aria-label="Zamknij">${icon('x', 14)}</button>`.toString();
  root.appendChild(el);
  const remove = () => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 220);
  };
  el.querySelector('.toast-close')?.addEventListener('click', remove);
  setTimeout(remove, timeout);
}

export async function copyText(text, successMessage = 'Skopiowano do schowka.') {
  try {
    await navigator.clipboard.writeText(String(text));
    toast(successMessage, 'success', 2000);
    return true;
  } catch {
    toast('Nie udało się skopiować do schowka.', 'error');
    return false;
  }
}

let modalSeq = 0;

export function openModal({ title, body, wide = false, onMount = null, onClose = null }) {
  const root = document.getElementById('modal-root');
  const id = `modal-${++modalSeq}`;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = html`<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${id}" tabindex="-1">
    <div class="modal-header"><h2 id="${id}">${title}</h2><button type="button" class="btn btn-icon btn-ghost" data-modal-close aria-label="Zamknij">${icon('x', 18)}</button></div>
    <div class="modal-body">${body}</div>
  </div>`.toString();
  let closed = false;
  const close = (result = undefined) => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    backdrop.classList.add('modal-closing');
    setTimeout(() => backdrop.remove(), 150);
    if (onClose) onClose(result);
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close(undefined);
  };
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close(undefined);
  });
  backdrop.querySelectorAll('[data-modal-close]').forEach((btn) => btn.addEventListener('click', () => close(undefined)));
  root.appendChild(backdrop);
  document.addEventListener('keydown', onKey);
  const modalEl = backdrop.querySelector('.modal');
  if (onMount) onMount(modalEl.querySelector('.modal-body'), close, modalEl);
  modalEl.focus();
  return { close, element: modalEl };
}

export function modal({ title, body, footer = null, wide = false }) {
  const handle = openModal({
    title,
    wide,
    body: html`${body}${footer ? html`<div class="modal-actions">${footer}</div>` : ''}`,
  });
  return { el: handle.element, close: handle.close };
}

export function confirmDialog({ title = 'Potwierdź operację', message = '', confirmText = 'Potwierdź', cancelText = 'Anuluj', danger = true }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    openModal({
      title,
      body: html`<p class="modal-text">${message}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-cancel>${cancelText}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${confirmText}</button>
        </div>`,
      onMount(bodyEl, close) {
        bodyEl.querySelector('[data-cancel]').addEventListener('click', () => {
          finish(false);
          close();
        });
        bodyEl.querySelector('[data-confirm]').addEventListener('click', () => {
          finish(true);
          close();
        });
      },
      onClose() {
        finish(false);
      },
    });
  });
}

export function promptDialog({ title = 'Podaj powód', label = 'Powód', placeholder = '', confirmText = 'Zatwierdź', cancelText = 'Anuluj', danger = false, required = false, value = '' }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    openModal({
      title,
      body: html`<div class="field"><label for="prompt-dialog-input">${label}</label>
          <textarea id="prompt-dialog-input" rows="3" maxlength="500" placeholder="${placeholder}">${value}</textarea>
          <span class="field-error" data-error></span>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-cancel>${cancelText}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${confirmText}</button>
        </div>`,
      onMount(bodyEl, close) {
        const input = bodyEl.querySelector('#prompt-dialog-input');
        const errorEl = bodyEl.querySelector('[data-error]');
        setTimeout(() => input.focus(), 30);
        bodyEl.querySelector('[data-cancel]').addEventListener('click', () => {
          finish(null);
          close();
        });
        bodyEl.querySelector('[data-confirm]').addEventListener('click', () => {
          const text = input.value.trim();
          if (required && !text) {
            errorEl.textContent = 'To pole jest wymagane.';
            input.focus();
            return;
          }
          finish(text);
          close();
        });
      },
      onClose() {
        finish(null);
      },
    });
  });
}

export function showFieldError(form, message) {
  let box = form.querySelector('.form-error-box');
  if (!box) {
    box = document.createElement('div');
    box.className = 'alert alert-danger form-error-box';
    form.prepend(box);
  }
  box.innerHTML = html`${icon('alert', 18)}<div>${message}</div>`.toString();
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function clearFieldError(form) {
  form.querySelector('.form-error-box')?.remove();
}

export const ui = {
  html,
  raw,
  esc,
  icon,
  fmtDateTime,
  fmtDate,
  fmtNumber,
  fmtRelative,
  fmtDuration,
  fmtSize,
  badge,
  avatar,
  userCell,
  pageHead,
  statCard,
  emptyState,
  loadingBlock,
  errorBlock,
  pagination,
  selectOptions,
  barChart,
  debounce,
  toast,
  copyText,
  openModal,
  modal,
  confirmDialog,
  promptDialog,
  showFieldError,
  clearFieldError,
  caseTypeBadge,
  caseStatusBadge,
  CASE_TYPE_LABELS,
  CASE_STATUS_LABELS,
};
