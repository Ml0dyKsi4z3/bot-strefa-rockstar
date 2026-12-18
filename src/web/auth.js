import crypto from 'node:crypto';
import { Router } from 'express';
import { createLogger } from '../logger.js';
import { HttpError } from '../lib/util.js';
import { verifyPassword } from '../lib/passwords.js';
import { adminActorId, decorateAccount, findAdminById, findAdminByUsername } from './admins.js';
import { writeAudit } from './activity.js';

const log = createLogger('auth');
const SESSION_COOKIE = 'cr_session';
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const MAX_USER_FAILURES = 8;
const MAX_IP_FAILURES = 40;
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA';

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function timingSafeEqualStrings(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length === 0 || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function createAuth({ store, config, bridge, panelLogs }) {
  const router = Router();
  const loginFailures = new Map();
  const sessionTtlMs = config.sessionTtlHours * 3600 * 1000;

  const cookieBase = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  };

  function cleanup() {
    const now = Date.now();
    store.run('DELETE FROM sessions WHERE expires_at <= ?', now);
    for (const [key, value] of loginFailures) if (now - value.at > LOGIN_WINDOW_MS) loginFailures.delete(key);
  }

  function audit(entry) {
    try {
      writeAudit(store, config.guildId, entry);
    } catch (error) {
      log.error('Nie udało się zapisać wpisu aktywności', error);
    }
  }

  function createSession(res, req, admin) {
    const raw = randomToken(32);
    const csrf = randomToken(32);
    const now = Date.now();
    const expiresAt = now + sessionTtlMs;
    const actorId = adminActorId(admin);
    store.run(
      `INSERT INTO sessions (token_hash, user_id, username, global_name, avatar, is_superadmin, csrf_token, created_at, expires_at, last_seen_at, ip, user_agent, account_id, role_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      sha256(raw),
      actorId,
      admin.username,
      null,
      null,
      admin.role_key === 'OWNER' ? 1 : 0,
      csrf,
      now,
      expiresAt,
      now,
      req.ip || null,
      String(req.get('user-agent') || '').slice(0, 300),
      admin.id,
      admin.role_key,
    );
    res.cookie(SESSION_COOKIE, raw, { ...cookieBase, maxAge: sessionTtlMs });
    audit({
      adminId: actorId,
      username: admin.username,
      accountId: admin.id,
      action: 'auth.login',
      targetType: 'account',
      targetId: admin.id,
      targetLabel: admin.username,
      details: { ip: req.ip || null },
      ip: req.ip || null,
      result: 'success',
    });
    return { csrf, expiresAt, actorId };
  }

  function loadSession(req) {
    const raw = req.cookies?.[SESSION_COOKIE];
    if (!raw || typeof raw !== 'string' || raw.length < 20) return null;
    const row = store.get('SELECT * FROM sessions WHERE token_hash = ?', sha256(raw));
    if (!row) return null;
    if (Number(row.expires_at) <= Date.now()) {
      store.run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash);
      return null;
    }
    const account = row.account_id ? findAdminById(store, row.account_id) : findAdminByUsername(store, row.username);
    if (!account || !account.is_active) {
      store.run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash);
      return null;
    }
    if (!row.account_id && adminActorId(account) !== row.user_id) {
      store.run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash);
      return null;
    }
    return { session: row, account };
  }

  function sameOrigin(req) {
    const origin = req.get('origin');
    if (!origin) return true;
    try {
      const originHost = new URL(origin).host;
      const allowed = new Set([new URL(config.publicUrl).host, req.get('host')]);
      return allowed.has(originHost);
    } catch {
      return false;
    }
  }

  function rateLimitKey(req, username) {
    return `${req.ip || 'unknown'}|${String(username || '').toLowerCase()}`;
  }

  function getFailures(key) {
    const now = Date.now();
    const entry = loginFailures.get(key);
    if (!entry || now - entry.at > LOGIN_WINDOW_MS) {
      const fresh = { count: 0, at: now };
      loginFailures.set(key, fresh);
      return fresh;
    }
    return entry;
  }

  router.post('/auth/login', async (req, res) => {
    cleanup();
    if (!sameOrigin(req)) {
      res.status(403).json({ error: 'Żądanie pochodzi z niedozwolonego źródła.' });
      return;
    }
    const username = String(req.body?.username ?? '').trim().slice(0, 64);
    const password = String(req.body?.password ?? '');
    if (!username || !password) {
      res.status(400).json({ error: 'Podaj nazwę użytkownika i hasło.' });
      return;
    }
    if (password.length > 512) {
      res.status(400).json({ error: 'Nieprawidłowe dane logowania.' });
      return;
    }

    const ipKey = `${req.ip || 'unknown'}|*`;
    const userKey = rateLimitKey(req, username);
    const ipEntry = getFailures(ipKey);
    const userEntry = getFailures(userKey);
    if (ipEntry.count >= MAX_IP_FAILURES || userEntry.count >= MAX_USER_FAILURES) {
      const retryMinutes = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (Date.now() - Math.max(ipEntry.at, userEntry.at))) / 60000));
      audit({
        adminId: `local:${username}`,
        username,
        action: 'auth.login_failed',
        targetType: 'account',
        targetId: username,
        targetLabel: username,
        details: { reason: 'rate_limited', ip: req.ip || null },
        ip: req.ip || null,
        result: 'failure',
      });
      res.status(429).json({ error: `Zbyt wiele nieudanych prób logowania. Odczekaj ${retryMinutes} min i spróbuj ponownie.` });
      return;
    }

    const admin = findAdminByUsername(store, username);
    // Zawsze wykonuj weryfikację scrypt, żeby nie ujawniać istnienia konta po czasie odpowiedzi.
    const valid = admin ? verifyPassword(password, admin.password_hash) : verifyPassword(password, DUMMY_HASH);
    if (!admin || !valid) {
      const now = Date.now();
      ipEntry.count += 1;
      ipEntry.at = now;
      userEntry.count += 1;
      userEntry.at = now;
      loginFailures.set(ipKey, ipEntry);
      loginFailures.set(userKey, userEntry);
      log.warn('Nieudane logowanie do panelu', { username, ip: req.ip || null });
      audit({
        adminId: admin ? adminActorId(admin) : `local:${username}`,
        username,
        accountId: admin?.id ?? null,
        action: 'auth.login_failed',
        targetType: 'account',
        targetId: admin?.id ?? username,
        targetLabel: username,
        details: { reason: 'bad_credentials', ip: req.ip || null },
        ip: req.ip || null,
        result: 'failure',
      });
      res.status(401).json({ error: 'Nieprawidłowa nazwa użytkownika lub hasło.' });
      return;
    }

    if (!admin.is_active) {
      audit({
        adminId: adminActorId(admin),
        username: admin.username,
        accountId: admin.id,
        action: 'auth.login_blocked',
        targetType: 'account',
        targetId: admin.id,
        targetLabel: admin.username,
        details: { reason: admin.disabled_reason || null, ip: req.ip || null },
        ip: req.ip || null,
        result: 'failure',
      });
      res.status(403).json({ error: 'To konto zostało zablokowane. Skontaktuj się z właścicielem panelu.' });
      return;
    }

    loginFailures.delete(userKey);
    try {
      const decorated = decorateAccount(store, admin);
      const { actorId } = createSession(res, req, decorated);
      store.run('UPDATE admin_users SET last_login_at = ? WHERE id = ?', Date.now(), admin.id);
      log.info(`Konto ${admin.username} zalogowało się do panelu`, { ip: req.ip || null, role: decorated.role_key });
      res.json({
        ok: true,
        user: {
          id: actorId,
          accountId: admin.id,
          username: admin.username,
          displayName: admin.display_name || admin.username,
          role: { id: decorated.role?.id, key: decorated.role_key, name: decorated.role_name },
          permissions: decorated.permissionsList,
          isOwner: decorated.role_key === 'OWNER',
          mustChangePassword: Boolean(admin.must_change_password),
        },
      });
    } catch (error) {
      log.error('Nie udało się utworzyć sesji', error);
      res.status(500).json({ error: 'Nie udało się utworzyć sesji. Spróbuj ponownie.' });
    }
  });

  function requireAuth(req, res, next) {
    const loaded = loadSession(req);
    if (!loaded) {
      res.status(401).json({ error: 'Sesja wygasła. Zaloguj się ponownie.' });
      return;
    }
    const account = decorateAccount(store, loaded.account);
    req.session = loaded.session;
    req.account = account;
    store.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', Date.now(), loaded.session.token_hash);
    next();
  }

  function requireCsrf(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      next();
      return;
    }
    const header = req.get('x-csrf-token') || '';
    if (!timingSafeEqualStrings(header, req.session?.csrf_token)) {
      res.status(403).json({ error: 'Nieprawidłowy token CSRF. Odśwież stronę i spróbuj ponownie.' });
      return;
    }
    if (!sameOrigin(req)) {
      res.status(403).json({ error: 'Żądanie pochodzi z niedozwolonego źródła.' });
      return;
    }
    next();
  }

  router.post('/auth/logout', (req, res) => {
    const loaded = loadSession(req);
    if (loaded) {
      const { session, account } = loaded;
      const header = req.get('x-csrf-token') || '';
      if (!timingSafeEqualStrings(header, session.csrf_token)) {
        res.status(403).json({ error: 'Nieprawidłowy token CSRF.' });
        return;
      }
      store.run('DELETE FROM sessions WHERE token_hash = ?', session.token_hash);
      audit({
        adminId: session.user_id,
        username: account.username,
        accountId: account.id,
        action: 'auth.logout',
        targetType: 'session',
        targetId: account.id,
        targetLabel: account.username,
        details: { ip: req.ip || null },
        ip: req.ip || null,
        result: 'success',
      });
    }
    res.clearCookie(SESSION_COOKIE, cookieBase);
    res.json({ ok: true });
  });

  function sessionInfo(req) {
    const session = req.session;
    const account = req.account;
    return {
      id: session.user_id,
      accountId: account?.id ?? null,
      username: account?.username || session.username,
      displayName: account?.display_name || account?.username || session.username,
      avatarUrl: null,
      role: account?.role ? { id: account.role.id, key: account.role_key, name: account.role_name } : null,
      permissions: account?.permissionsList || [],
      isOwner: account?.role_key === 'OWNER',
      isSuperadmin: account?.role_key === 'OWNER',
    };
  }

  void bridge;
  void panelLogs;
  return { router, requireAuth, requireCsrf, sessionInfo, cleanup, SESSION_COOKIE };
}

export { SESSION_COOKIE, HttpError };
