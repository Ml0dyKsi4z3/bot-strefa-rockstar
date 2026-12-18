import { Router } from 'express';
import { HttpError } from '../lib/util.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import {
  PERMISSIONS,
  ROLE_PRESETS,
  can,
  normalizePermissions,
  rolePermissions,
} from '../lib/permissions.js';
import {
  adminActorId,
  decorateAccount,
  findAdminById,
  findAdminByUsername,
  getRoleById,
  listRoles,
} from './admins.js';
import { auditFromRequest, listAudit } from './activity.js';

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const PASSWORD_MIN = 10;
const PASSWORD_MAX = 256;
const ONLINE_WINDOW_MS = 15 * 60 * 1000;

function parseId(value) {
  const n = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function cleanText(value, max = 200) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function requirePerm(permission) {
  return (req, res, next) => {
    if (!can(req.account, permission)) {
      res.status(403).json({ error: `Brak uprawnienia: ${permission}.` });
      return;
    }
    next();
  };
}

function requireAny(...permissions) {
  return (req, res, next) => {
    if (!permissions.some((p) => can(req.account, p))) {
      res.status(403).json({ error: 'Brak wymaganych uprawnień do tej sekcji.' });
      return;
    }
    next();
  };
}

function safeAccount(account, extra = {}) {
  return {
    id: account.id,
    username: account.username,
    displayName: account.display_name || account.username,
    discordId: account.discord_id || null,
    role: account.role
      ? { id: account.role.id, key: account.role.key, name: account.role.name, isSystem: Boolean(account.role.is_system) }
      : null,
    roleKey: account.role_key,
    roleName: account.role_name,
    permissions: account.permissionsList,
    customPermissions: account.permissions !== null && account.permissions !== undefined,
    isActive: Boolean(account.is_active),
    mustChangePassword: Boolean(account.must_change_password),
    disabledAt: account.disabled_at || null,
    disabledReason: account.disabled_reason || null,
    createdAt: account.created_at,
    updatedAt: account.updated_at,
    lastLoginAt: account.last_login_at || null,
    passwordChangedAt: account.password_changed_at || null,
    ...extra,
  };
}

function activeOwnerCount(store, excludeId = null) {
  const row = excludeId
    ? store.get(
        "SELECT COUNT(*) AS count FROM admin_users a JOIN panel_roles r ON r.id = a.role_id WHERE r.key = 'OWNER' AND a.is_active = 1 AND a.id != ?",
        excludeId,
      )
    : store.get(
        "SELECT COUNT(*) AS count FROM admin_users a JOIN panel_roles r ON r.id = a.role_id WHERE r.key = 'OWNER' AND a.is_active = 1",
      );
  return Number(row?.count) || 0;
}

function roleKeyOf(account) {
  return account?.role?.key || account?.role_key || 'CUSTOM';
}

export function createAccountsRouter({ store, config, guildId }) {
  const router = Router();

  function audit(req, action, targetType = null, targetId = null, details = {}, result = 'success', targetLabel = null) {
    auditFromRequest(store, guildId, req, { action, targetType, targetId, targetLabel, details, result });
  }

  function getAccountOr404(idParam) {
    const id = parseId(idParam);
    const account = id ? findAdminById(store, id) : null;
    if (!account) throw new HttpError(404, 'Konto nie istnieje.');
    return decorateAccount(store, account);
  }

  function assertActorIsOwner(req) {
    return roleKeyOf(req.account) === 'OWNER';
  }

  function assertTargetManageable(req, target) {
    const actorIsOwner = assertActorIsOwner(req);
    if (roleKeyOf(target) === 'OWNER' && !actorIsOwner) {
      throw new HttpError(403, 'Tylko właściciel może zarządzać kontem właściciela.');
    }
    if (!actorIsOwner) {
      const targetPerms = target.permissionsList || [];
      const actorPerms = new Set(req.account.permissionsList || []);
      if (targetPerms.some((p) => !actorPerms.has(p))) {
        throw new HttpError(403, 'Nie możesz zarządzać kontem o wyższych lub innych uprawnieniach niż własne.');
      }
    }
  }

  function assertCanGrant(req, permissions) {
    if (assertActorIsOwner(req)) return;
    const actorPerms = new Set(req.account.permissionsList || []);
    const missing = permissions.filter((p) => !actorPerms.has(p));
    if (missing.length) {
      throw new HttpError(403, `Nie możesz nadać uprawnień, których sam nie posiadasz: ${missing.join(', ')}.`);
    }
  }

  function validatePassword(password) {
    const value = String(password ?? '');
    if (value.length < PASSWORD_MIN) throw new HttpError(400, `Hasło musi mieć co najmniej ${PASSWORD_MIN} znaków.`);
    if (value.length > PASSWORD_MAX) throw new HttpError(400, `Hasło może mieć maksymalnie ${PASSWORD_MAX} znaków.`);
    return value;
  }

  function sessionStats() {
    const now = Date.now();
    const rows = store.all(
      'SELECT account_id, COUNT(*) AS active, MAX(last_seen_at) AS last_seen FROM sessions WHERE expires_at > ? AND account_id IS NOT NULL GROUP BY account_id',
      now,
    );
    const map = new Map();
    for (const row of rows) {
      map.set(row.account_id, {
        activeSessions: Number(row.active) || 0,
        lastSeenAt: row.last_seen || null,
        online: Number(row.last_seen || 0) >= now - ONLINE_WINDOW_MS,
      });
    }
    return map;
  }

  function listAccountSessions(accountId, req) {
    const now = Date.now();
    return store
      .all('SELECT token_hash, created_at, expires_at, last_seen_at, ip, user_agent FROM sessions WHERE account_id = ? AND expires_at > ? ORDER BY last_seen_at DESC', accountId, now)
      .map((row) => ({
        id: String(row.token_hash).slice(0, 12),
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        lastSeenAt: row.last_seen_at,
        ip: row.ip || null,
        userAgent: row.user_agent || null,
        current: row.token_hash === req.session.token_hash,
      }));
  }

  // ---------- Własny profil (każde zalogowane konto) ----------

  router.get('/profile', (req, res) => {
    const account = decorateAccount(store, findAdminById(store, req.account.id));
    const { items, total } = listAudit(store, {
      where: ['(a.account_id = ? OR (a.account_id IS NULL AND a.admin_id = ?))'],
      params: [account.id, adminActorId(account)],
      limit: 50,
      offset: 0,
    });
    res.json({
      account: safeAccount(account, {
        activeSessions: listAccountSessions(account.id, req).length,
      }),
      permissionsCatalog: PERMISSIONS,
      permissions: account.permissionsList,
      sessions: listAccountSessions(account.id, req),
      activity: { items, total },
      sessionTtlHours: config.sessionTtlHours,
    });
  });

  router.post('/profile/password', (req, res) => {
    const account = findAdminById(store, req.account.id);
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = validatePassword(req.body?.newPassword);
    if (!verifyPassword(currentPassword, account.password_hash)) {
      audit(req, 'account.password.change', 'account', account.id, { reason: 'bad_current_password' }, 'failure', account.username);
      throw new HttpError(400, 'Obecne hasło jest nieprawidłowe.');
    }
    if (currentPassword === newPassword) {
      throw new HttpError(400, 'Nowe hasło musi różnić się od obecnego.');
    }
    const now = Date.now();
    store.run('UPDATE admin_users SET password_hash = ?, password_changed_at = ?, must_change_password = 0, updated_at = ? WHERE id = ?', hashPassword(newPassword), now, now, account.id);
    store.run('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?', account.id, req.session.token_hash);
    audit(req, 'account.password.change', 'account', account.id, {}, 'success', account.username);
    res.json({ ok: true, message: 'Hasło zostało zmienione. Pozostałe sesje zostały wylogowane.' });
  });

  router.post('/profile/logout-others', (req, res) => {
    const result = store.run('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?', req.account.id, req.session.token_hash);
    const count = Number(result?.changes ?? 0);
    audit(req, 'account.sessions.revoke_others', 'account', req.account.id, { count }, 'success', req.account.username);
    res.json({ ok: true, revoked: count, message: count ? `Wylogowano ${count} pozostałych sesji.` : 'Brak innych aktywnych sesji.' });
  });

  // ---------- Role i uprawnienia ----------

  function rolesPayload() {
    const counts = new Map(
      store.all('SELECT role_id, COUNT(*) AS count FROM admin_users GROUP BY role_id').map((r) => [r.role_id, Number(r.count)]),
    );
    return {
      roles: listRoles(store).map((role) => ({
        id: role.id,
        key: role.key || null,
        name: role.name,
        description: role.description || '',
        permissions: role.key === 'OWNER' ? [...PERMISSIONS.map((p) => p.key)] : rolePermissions(role),
        isSystem: Boolean(role.is_system),
        accountsCount: counts.get(role.id) || 0,
        createdAt: role.created_at,
        updatedAt: role.updated_at,
      })),
      permissionsCatalog: PERMISSIONS,
      presets: ROLE_PRESETS,
    };
  }

  router.get('/accounts/roles', requireAny('accounts.view', 'accounts.permissions'), (req, res) => {
    res.json(rolesPayload());
  });

  router.post('/accounts/roles', requirePerm('accounts.permissions'), (req, res) => {
    const name = cleanText(req.body?.name, 40);
    if (name.length < 2) throw new HttpError(400, 'Nazwa roli musi mieć co najmniej 2 znaki.');
    const description = cleanText(req.body?.description, 200);
    const permissions = normalizePermissions(req.body?.permissions);
    if (!permissions.length) throw new HttpError(400, 'Zaznacz co najmniej jedno uprawnienie.');
    assertCanGrant(req, permissions);
    const exists = store.get('SELECT id FROM panel_roles WHERE lower(name) = lower(?)', name);
    if (exists) throw new HttpError(409, 'Rola o tej nazwie już istnieje.');
    const now = Date.now();
    const id = store.insert(
      'INSERT INTO panel_roles (key, name, description, permissions, is_system, created_at, updated_at) VALUES (NULL, ?, ?, ?, 0, ?, ?)',
      name,
      description,
      JSON.stringify(permissions),
      now,
      now,
    );
    audit(req, 'role.create', 'role', id, { name, permissions }, 'success', name);
    res.status(201).json({ role: rolesPayload().roles.find((r) => r.id === id), ...rolesPayload() });
  });

  router.patch('/accounts/roles/:id', requirePerm('accounts.permissions'), (req, res) => {
    const id = parseId(req.params.id);
    const role = id ? getRoleById(store, id) : null;
    if (!role) throw new HttpError(404, 'Rola nie istnieje.');
    if (role.is_system) throw new HttpError(400, 'Ról systemowych (Właściciel, Administrator, Moderator, Helper) nie można edytować. Utwórz rolę własną.');
    const name = 'name' in (req.body || {}) ? cleanText(req.body.name, 40) : role.name;
    if (name.length < 2) throw new HttpError(400, 'Nazwa roli musi mieć co najmniej 2 znaki.');
    const description = 'description' in (req.body || {}) ? cleanText(req.body.description, 200) : role.description;
    const permissions = 'permissions' in (req.body || {}) ? normalizePermissions(req.body.permissions) : rolePermissions(role);
    if (!permissions.length) throw new HttpError(400, 'Rola musi mieć co najmniej jedno uprawnienie.');
    assertCanGrant(req, permissions);
    const duplicate = store.get('SELECT id FROM panel_roles WHERE lower(name) = lower(?) AND id != ?', name, id);
    if (duplicate) throw new HttpError(409, 'Rola o tej nazwie już istnieje.');
    store.run('UPDATE panel_roles SET name = ?, description = ?, permissions = ?, updated_at = ? WHERE id = ?', name, description, JSON.stringify(permissions), Date.now(), id);
    audit(req, 'role.update', 'role', id, { name, permissions }, 'success', name);
    res.json(rolesPayload());
  });

  router.delete('/accounts/roles/:id', requirePerm('accounts.permissions'), (req, res) => {
    const id = parseId(req.params.id);
    const role = id ? getRoleById(store, id) : null;
    if (!role) throw new HttpError(404, 'Rola nie istnieje.');
    if (role.is_system) throw new HttpError(400, 'Nie można usunąć roli systemowej.');
    const assigned = store.get('SELECT COUNT(*) AS count FROM admin_users WHERE role_id = ?', id).count;
    if (assigned > 0) throw new HttpError(409, `Nie można usunąć roli — jest przypisana do ${assigned} kont. Przypisz tym kontom inną rolę.`);
    store.run('DELETE FROM panel_roles WHERE id = ?', id);
    audit(req, 'role.delete', 'role', id, { name: role.name }, 'success', role.name);
    res.json(rolesPayload());
  });

  // ---------- Lista i szczegóły kont ----------

  router.get('/accounts', requirePerm('accounts.view'), (req, res) => {
    const stats = sessionStats();
    const rows = store
      .all('SELECT * FROM admin_users ORDER BY created_at ASC, id ASC')
      .map((row) => {
        const account = decorateAccount(store, row);
        const stat = stats.get(account.id) || { activeSessions: 0, lastSeenAt: null, online: false };
        return safeAccount(account, stat);
      });
    res.json({ items: rows, total: rows.length });
  });

  router.get('/accounts/:id', requirePerm('accounts.view'), (req, res) => {
    const account = getAccountOr404(req.params.id);
    const sessions = listAccountSessions(account.id, req);
    const { items, total } = listAudit(store, {
      where: ['(a.account_id = ? OR a.admin_id = ? OR (a.target_type = ? AND a.target_id = ?))'],
      params: [account.id, adminActorId(account), 'account', String(account.id)],
      limit: 30,
      offset: 0,
    });
    res.json({
      account: safeAccount(account, {
        activeSessions: sessions.length,
        lastSeenAt: sessions[0]?.lastSeenAt || null,
        online: sessions.some((s) => (s.lastSeenAt || 0) >= Date.now() - ONLINE_WINDOW_MS),
      }),
      sessions,
      activity: { items, total },
    });
  });

  // ---------- Tworzenie konta ----------

  router.post('/accounts', requirePerm('accounts.create'), (req, res) => {
    const username = cleanText(req.body?.username, 32);
    if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Login musi mieć 3–32 znaki (litery, cyfry, . _ -).');
    if (findAdminByUsername(store, username)) throw new HttpError(409, 'Konto o tym loginie już istnieje.');
    const password = validatePassword(req.body?.password);
    const displayName = cleanText(req.body?.displayName, 60) || username;
    const discordIdRaw = cleanText(req.body?.discordId, 20);
    if (discordIdRaw && !/^\d{17,20}$/.test(discordIdRaw)) throw new HttpError(400, 'ID Discord musi mieć 17–20 cyfr.');
    const roleId = parseId(req.body?.roleId);
    const role = roleId ? getRoleById(store, roleId) : null;
    if (!role) throw new HttpError(400, 'Wybierz poprawną rolę.');
    if (role.key === 'OWNER' && !assertActorIsOwner(req)) throw new HttpError(403, 'Tylko właściciel może utworzyć kolejne konto właściciela.');
    if (!assertActorIsOwner(req)) assertCanGrant(req, rolePermissions(role));
    let permissionsJson = null;
    if (req.body?.permissions !== undefined && req.body?.permissions !== null) {
      if (role.key === 'OWNER') throw new HttpError(400, 'Konto właściciela zawsze ma pełne uprawnienia.');
      const permissions = normalizePermissions(req.body.permissions);
      assertCanGrant(req, permissions);
      permissionsJson = JSON.stringify(permissions);
    }
    const now = Date.now();
    const mustChange = req.body?.mustChangePassword === true ? 1 : 0;
    const id = store.insert(
      `INSERT INTO admin_users (username, display_name, password_hash, discord_id, role_id, permissions, is_active, created_at, updated_at, password_changed_at, last_login_at, created_by, must_change_password)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, NULL, ?, ?)`,
      username,
      displayName,
      hashPassword(password),
      discordIdRaw || null,
      role.id,
      permissionsJson,
      now,
      now,
      now,
      req.account.username,
      mustChange,
    );
    audit(req, 'account.create', 'account', id, { username, role: role.name, permissions: permissionsJson ? normalizePermissions(permissionsJson) : role.key === 'OWNER' ? 'all' : 'rola' }, 'success', username);
    const created = decorateAccount(store, findAdminById(store, id));
    res.status(201).json({ account: safeAccount(created) });
  });

  // ---------- Edycja konta / uprawnień ----------

  router.patch('/accounts/:id', requirePerm('accounts.edit'), (req, res) => {
    const target = getAccountOr404(req.params.id);
    const actor = req.account;
    const actorIsOwner = assertActorIsOwner(req);
    assertTargetManageable(req, target);
    const body = req.body || {};
    const touchingRoleOrPerms = 'roleId' in body || 'permissions' in body;
    if (!actorIsOwner && target.id === actor.id && touchingRoleOrPerms) {
      throw new HttpError(403, 'Nie możesz zmieniać własnej roli ani uprawnień.');
    }

    const updates = {};
    const details = {};

    if ('username' in body) {
      const username = cleanText(body.username, 32);
      if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Login musi mieć 3–32 znaki (litery, cyfry, . _ -).');
      const existing = findAdminByUsername(store, username);
      if (existing && existing.id !== target.id) throw new HttpError(409, 'Konto o tym loginie już istnieje.');
      if (username.toLowerCase() !== target.username.toLowerCase()) {
        updates.username = username;
        details.login = `${target.username} → ${username}`;
      }
    }
    if ('displayName' in body) {
      const displayName = cleanText(body.displayName, 60) || target.username;
      if (displayName !== (target.display_name || '')) {
        updates.display_name = displayName;
        details.nazwa = displayName;
      }
    }
    if ('discordId' in body) {
      const discordId = cleanText(body.discordId, 20);
      if (discordId && !/^\d{17,20}$/.test(discordId)) throw new HttpError(400, 'ID Discord musi mieć 17–20 cyfr.');
      if ((discordId || null) !== (target.discord_id || null)) {
        updates.discord_id = discordId || null;
        details.discordId = discordId || 'brak';
      }
    }

    let nextRole = target.role;
    let roleChanged = false;
    if ('roleId' in body) {
      const roleId = parseId(body.roleId);
      const role = roleId ? getRoleById(store, roleId) : null;
      if (!role) throw new HttpError(400, 'Wybierz poprawną rolę.');
      if (role.id !== target.role?.id) {
        if (role.key === 'OWNER' && !actorIsOwner) throw new HttpError(403, 'Tylko właściciel może nadać rolę właściciela.');
        if (!actorIsOwner) assertCanGrant(req, rolePermissions(role));
        if (roleKeyOf(target) === 'OWNER' && role.key !== 'OWNER') {
          if (target.is_active && activeOwnerCount(store, target.id) === 0) {
            throw new HttpError(409, 'Nie można odebrać roli ostatniemu aktywnemu kontu właściciela.');
          }
        }
        nextRole = role;
        roleChanged = true;
        updates.role_id = role.id;
        details.rola = `${target.role_name} → ${role.name}`;
      }
    }

    let permissionsChanged = false;
    if ('permissions' in body) {
      if (nextRole?.key === 'OWNER') throw new HttpError(400, 'Konto właściciela zawsze ma pełne uprawnienia.');
      const permissions = normalizePermissions(body.permissions);
      if (!actorIsOwner) assertCanGrant(req, permissions);
      updates.permissions = JSON.stringify(permissions);
      permissionsChanged = true;
      details.uprawnienia = permissions;
    } else if (roleChanged) {
      updates.permissions = null;
    }

    if (roleKeyOf(target) === 'OWNER' && 'permissions' in body && nextRole?.key === 'OWNER') {
      // powyżej odrzucone
    }

    if (Object.keys(updates).length === 0) {
      res.json({ account: safeAccount(target) });
      return;
    }
    updates.updated_at = Date.now();
    const columns = Object.keys(updates);
    store.run(
      `UPDATE admin_users SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      ...columns.map((c) => updates[c]),
      target.id,
    );
    // Zmiana loginu lub roli unieważnia sesje, żeby uprawnienia i tożsamość odświeżyły się natychmiast.
    if (updates.username || roleChanged || permissionsChanged) {
      if (target.id === actor.id) {
        store.run('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?', target.id, req.session.token_hash);
        if (updates.username) {
          store.run('UPDATE sessions SET username = ? WHERE token_hash = ?', updates.username, req.session.token_hash);
        }
      } else {
        store.run('DELETE FROM sessions WHERE account_id = ?', target.id);
      }
      if (roleChanged || permissionsChanged) details.sesje = 'unieważnione';
    }
    const action = permissionsChanged || roleChanged ? 'account.update_permissions' : 'account.update';
    audit(req, action, 'account', target.id, details, 'success', updates.username || target.username);
    const updated = decorateAccount(store, findAdminById(store, target.id));
    res.json({ account: safeAccount(updated) });
  });

  // ---------- Reset hasła przez administratora ----------

  router.post('/accounts/:id/password', requirePerm('accounts.edit'), (req, res) => {
    const target = getAccountOr404(req.params.id);
    assertTargetManageable(req, target);
    const password = validatePassword(req.body?.password);
    const now = Date.now();
    const forceChange = req.body?.forceChange !== false ? 1 : 0;
    store.run('UPDATE admin_users SET password_hash = ?, password_changed_at = ?, must_change_password = ?, updated_at = ? WHERE id = ?', hashPassword(password), now, forceChange, now, target.id);
    let revoked = 0;
    if (target.id === req.account.id) {
      revoked = Number(store.run('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?', target.id, req.session.token_hash)?.changes ?? 0);
    } else {
      revoked = Number(store.run('DELETE FROM sessions WHERE account_id = ?', target.id)?.changes ?? 0);
    }
    audit(req, 'account.password.reset', 'account', target.id, { revokedSessions: revoked }, 'success', target.username);
    res.json({ ok: true, revokedSessions: revoked, message: `Hasło konta „${target.username}” zostało zresetowane. Sesje zostały unieważnione.` });
  });

  // ---------- Blokowanie / odblokowanie ----------

  router.post('/accounts/:id/block', requirePerm('accounts.edit'), (req, res) => {
    const target = getAccountOr404(req.params.id);
    const actorIsOwner = assertActorIsOwner(req);
    assertTargetManageable(req, target);
    const blocked = req.body?.blocked !== false;
    if (blocked) {
      if (target.id === req.account.id) throw new HttpError(400, 'Nie możesz zablokować własnego konta.');
      if (roleKeyOf(target) === 'OWNER' && !actorIsOwner) throw new HttpError(403, 'Tylko właściciel może zablokować konto właściciela.');
      if (roleKeyOf(target) === 'OWNER' && target.is_active && activeOwnerCount(store, target.id) === 0) {
        throw new HttpError(409, 'Nie można zablokować ostatniego aktywnego konta właściciela.');
      }
    }
    const reason = cleanText(req.body?.reason, 200) || null;
    const now = Date.now();
    if (blocked) {
      store.run('UPDATE admin_users SET is_active = 0, disabled_at = ?, disabled_reason = ?, updated_at = ? WHERE id = ?', now, reason, now, target.id);
      const revoked = Number(store.run('DELETE FROM sessions WHERE account_id = ?', target.id)?.changes ?? 0);
      audit(req, 'account.block', 'account', target.id, { reason, revokedSessions: revoked }, 'success', target.username);
    } else {
      store.run('UPDATE admin_users SET is_active = 1, disabled_at = NULL, disabled_reason = NULL, updated_at = ? WHERE id = ?', now, target.id);
      audit(req, 'account.unblock', 'account', target.id, {}, 'success', target.username);
    }
    const updated = decorateAccount(store, findAdminById(store, target.id));
    res.json({ account: safeAccount(updated) });
  });

  // ---------- Usuwanie konta ----------

  router.delete('/accounts/:id', requirePerm('accounts.delete'), (req, res) => {
    const target = getAccountOr404(req.params.id);
    const actorIsOwner = assertActorIsOwner(req);
    assertTargetManageable(req, target);
    if (target.id === req.account.id) throw new HttpError(400, 'Nie możesz usunąć własnego konta.');
    if (roleKeyOf(target) === 'OWNER') {
      if (!actorIsOwner) throw new HttpError(403, 'Tylko właściciel może usunąć konto właściciela.');
      if (target.is_active && activeOwnerCount(store, target.id) === 0) {
        throw new HttpError(409, 'Nie można usunąć ostatniego aktywnego konta właściciela.');
      }
    }
    const label = target.username;
    const details = { username: target.username, role: target.role_name };
    store.run('DELETE FROM sessions WHERE account_id = ?', target.id);
    store.run('DELETE FROM admin_users WHERE id = ?', target.id);
    audit(req, 'account.delete', 'account', target.id, details, 'success', label);
    res.json({ ok: true, message: `Konto „${label}” zostało usunięte.` });
  });

  // ---------- Wymuszenie wylogowania ze wszystkich urządzeń ----------

  router.post('/accounts/:id/logout-all', requirePerm('accounts.edit'), (req, res) => {
    const target = getAccountOr404(req.params.id);
    assertTargetManageable(req, target);
    const keepCurrent = target.id === req.account.id && req.body?.keepCurrent !== false;
    const result = keepCurrent
      ? store.run('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?', target.id, req.session.token_hash)
      : store.run('DELETE FROM sessions WHERE account_id = ?', target.id);
    const revoked = Number(result?.changes ?? 0);
    audit(req, 'account.sessions.revoke', 'account', target.id, { revoked }, 'success', target.username);
    res.json({ ok: true, revoked, message: revoked ? `Wylogowano konto „${target.username}” z ${revoked} sesji.` : 'Konto nie miało aktywnych sesji.' });
  });

  // ---------- Aktywność administratorów ----------

  router.get('/activity', requireAny('logs.view', 'accounts.view'), (req, res) => {
    const page = Math.max(1, parseId(req.query.page) || 1);
    const limit = Math.min(100, Math.max(5, parseId(req.query.limit) || 30));
    const offset = (page - 1) * limit;
    const where = [];
    const params = [];
    const accountId = parseId(req.query.accountId);
    if (accountId) {
      where.push('(a.account_id = ? OR a.target_id = ? OR a.admin_id = (SELECT discord_id FROM admin_users WHERE id = ?) OR a.admin_id = (SELECT \'local:\' || username FROM admin_users WHERE id = ?))');
      params.push(accountId, String(accountId), accountId, accountId);
    }
    if (req.query.action) {
      where.push('a.action = ?');
      params.push(String(req.query.action));
    }
    if (req.query.result && ['success', 'failure'].includes(String(req.query.result))) {
      where.push('a.result = ?');
      params.push(String(req.query.result));
    }
    if (req.query.search) {
      const q = `%${cleanText(req.query.search, 80).replace(/[%_]/g, '\\$&')}%`;
      where.push("(a.admin_username LIKE ? ESCAPE '\\' OR a.action LIKE ? ESCAPE '\\' OR a.target_label LIKE ? ESCAPE '\\' OR a.target_id LIKE ? ESCAPE '\\' OR a.details LIKE ? ESCAPE '\\')");
      params.push(q, q, q, q, q);
    }
    if (req.query.from) {
      const ts = Date.parse(`${req.query.from}T00:00:00.000Z`);
      if (Number.isFinite(ts)) {
        where.push('a.created_at >= ?');
        params.push(ts);
      }
    }
    if (req.query.to) {
      const ts = Date.parse(`${req.query.to}T23:59:59.999Z`);
      if (Number.isFinite(ts)) {
        where.push('a.created_at <= ?');
        params.push(ts);
      }
    }
    const { items, total } = listAudit(store, { where, params, limit, offset });
    const actions = store.all('SELECT DISTINCT action FROM audit_log ORDER BY action ASC').map((r) => r.action);
    res.json({ items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)), actions });
  });

  return router;
}
