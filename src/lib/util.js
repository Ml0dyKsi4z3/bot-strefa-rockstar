export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}

export const now = () => Date.now();
export const DAY_MS = 24 * 60 * 60 * 1000;

export function toInt(value, fallback = 0) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function isSnowflake(value) {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

export function asString(value, max = 1000) {
  if (value === null || value === undefined) return '';
  return String(value).slice(0, max);
}

export function cleanText(value, max = 1000) {
  return asString(value, max).replace(/\u0000/g, '').trim();
}

export function cleanMultiline(value, max = 4000) {
  return asString(value, max).replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim();
}

export function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function dayString(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

export function dayStartMs(day) {
  const ts = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isFinite(ts) ? ts : null;
}

export function hourStartMs(ts = Date.now()) {
  return Math.floor(ts / 3600000) * 3600000;
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripDiacritics(value) {
  const map = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ø: 'o', Ø: 'O', ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE' };
  return String(value ?? '')
    .replace(/[łŁđĐøØßæÆœŒ]/g, (ch) => map[ch] || ch)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Zamienia wpis gracza w pojedyncze słowo gry.
 * Usuwa skrajną interpunkcję, zachowuje polskie znaki, wymaga jednego tokenu.
 */
export function parseSingleWord(input, { minLength = 2, maxLength = 40 } = {}) {
  let raw = String(input ?? '').normalize('NFC').trim();
  if (!raw || /\s/.test(raw)) return null;
  raw = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!raw) return null;
  if (!/^[\p{L}]+(?:['-][\p{L}]+)*$/u.test(raw)) return null;
  const word = raw.toLocaleLowerCase('pl-PL');
  if ([...word].length < minLength || [...word].length > maxLength) return null;
  return word;
}

export function firstLetter(word) {
  const plain = stripDiacritics(String(word ?? '').trim());
  const first = [...plain][0];
  return first ? first.toLocaleUpperCase('pl-PL') : '';
}

export function lastLetter(word) {
  const plain = stripDiacritics(String(word ?? '').trim()).replace(/[^A-Za-z]+$/g, '');
  const chars = [...plain];
  const last = chars[chars.length - 1];
  return last ? last.toLocaleUpperCase('pl-PL') : '';
}

export function normalizeAnswer(value) {
  return stripDiacritics(normalizeText(value))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function avatarUrl(userId, avatar, size = 128) {
  if (avatar) {
    const ext = String(avatar).startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(userId)}/${encodeURIComponent(avatar)}.${ext}?size=${size}`;
  }
  let index = 0;
  try {
    index = Number((BigInt(userId) >> 22n) % 6n);
  } catch {
    index = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export function isValidHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function hexToInt(value) {
  if (!isValidHexColor(value)) return 0;
  return Number.parseInt(value.slice(1), 16);
}

export function intToHex(value) {
  return `#${(Number(value) || 0).toString(16).padStart(6, '0').toUpperCase()}`;
}

export function isHttpUrl(value) {
  if (typeof value !== 'string' || value.length > 1500) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined) return 'na zawsze';
  const abs = Math.abs(Number(ms));
  if (!Number.isFinite(abs) || abs < 1000) return 'chwilę';
  const units = [
    ['d', 86400000],
    ['godz.', 3600000],
    ['min', 60000],
    ['sek.', 1000],
  ];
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

export function isValidDateString(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

export function uniqueStrings(values, max = 200) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((v) => typeof v === 'string' && v.length > 0 && v.length <= 300))].slice(0, max);
}

export function pick(obj, keys) {
  const out = {};
  for (const key of keys) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, key)) out[key] = obj[key];
  }
  return out;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function truncate(value, max = 1024) {
  const s = String(value ?? '');
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s;
}

export function escapeSqlLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

export function pageParams(query, { defaultLimit = 25, maxLimit = 100 } = {}) {
  const page = Math.max(1, toInt(query.page, 1));
  const limit = clamp(toInt(query.limit, defaultLimit), 1, maxLimit);
  return { page, limit, offset: (page - 1) * limit };
}

export function tags(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function splitList(value, max = 50) {
  if (Array.isArray(value)) return uniqueStrings(value.map((s) => String(s).trim()), max);
  return uniqueStrings(String(value ?? '').split(/[\n,]+/).map((s) => s.trim()), max);
}
