import crypto from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const MAX_MEM = 64 * 1024 * 1024;

/** Haszuje hasło algorytmem scrypt z losową solą. Format: scrypt$N$r$p$sól$hash. */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password).normalize('NFKC'), salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export function isPasswordHash(value) {
  return typeof value === 'string' && /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(value);
}

/** Sprawdza hasło bez wycieku czasu (stała długość porównania). */
export function verifyPassword(password, stored) {
  try {
    if (!isPasswordHash(stored)) return false;
    const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = stored.split('$');
    const n = Number.parseInt(nRaw, 10);
    const r = Number.parseInt(rRaw, 10);
    const p = Number.parseInt(pRaw, 10);
    if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
    const expected = Buffer.from(hashRaw, 'base64url');
    if (expected.length === 0) return false;
    const actual = crypto.scryptSync(String(password).normalize('NFKC'), Buffer.from(saltRaw, 'base64url'), expected.length, {
      N: n,
      r,
      p,
      maxmem: MAX_MEM,
    });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
