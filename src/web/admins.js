import { ConfigError } from '../config.js';
import { isPasswordHash, hashPassword, verifyPassword } from '../lib/passwords.js';
import { effectivePermissions, normalizePermissions, rolePermissions } from '../lib/permissions.js';

function resolveDiscordId(config) {
  if (config.admin.discordId) return config.admin.discordId;
  const fallback = config.discord.superadminIds.find((id) => /^\d{17,20}$/.test(id));
  return fallback || null;
}

export function getRoleById(store, id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return null;
  return store.get('SELECT * FROM panel_roles WHERE id = ?', n);
}

export function getRoleByKey(store, key) {
  return store.get('SELECT * FROM panel_roles WHERE key = ?', String(key || ''));
}

export function listRoles(store) {
  return store.all("SELECT * FROM panel_roles ORDER BY is_system DESC, CASE key WHEN 'OWNER' THEN 1 WHEN 'ADMIN' THEN 2 WHEN 'MODERATOR' THEN 3 WHEN 'HELPER' THEN 4 ELSE 5 END, id ASC");
}

/** Zwraca konto z dołączoną rolą i listą skutecznych uprawnień. */
export function decorateAccount(store, account, roleRow = null) {
  if (!account) return null;
  const role = roleRow || (account.role_id ? getRoleById(store, account.role_id) : getRoleByKey(store, 'HELPER')) || getRoleByKey(store, 'HELPER');
  const permissionsList = effectivePermissions(account, role);
  return {
    ...account,
    role: role || null,
    role_key: role?.key || 'CUSTOM',
    role_name: role?.name || 'Bez roli',
    permissionsList,
  };
}

export function findAdminByUsername(store, username) {
  return store.get('SELECT * FROM admin_users WHERE username = ? COLLATE NOCASE', String(username || '').trim());
}

export function findAdminById(store, id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return null;
  return store.get('SELECT * FROM admin_users WHERE id = ?', n);
}

export function adminActorId(admin) {
  return admin.discord_id || `local:${admin.username}`;
}

/**
 * Tworzy lub aktualizuje konto administratora panelu na podstawie .env.
 * Hasło jest zawsze zapisywane w bazie jako hash scrypt.
 * Istniejące konto zachowuje swoją rolę, uprawnienia i status.
 */
export function ensureAdminUser(store, config, log) {
  const username = String(config.admin.username || '').trim();
  const password = config.admin.password || '';
  const passwordHash = config.admin.passwordHash || '';
  const discordId = resolveDiscordId(config);

  if (!username) {
    throw new ConfigError(['Brak PANEL_ADMIN_USERNAME w pliku .env.']);
  }

  const existing = store.get('SELECT * FROM admin_users WHERE username = ? COLLATE NOCASE', username);
  const ownerRole = getRoleByKey(store, 'OWNER');
  if (!ownerRole) {
    throw new ConfigError(['Brak ról panelu w bazie. Uruchom ponownie panel, aby wykonać migrację.']);
  }
  const now = Date.now();

  if (password || passwordHash) {
    if (passwordHash && !isPasswordHash(passwordHash)) {
      throw new ConfigError(['PANEL_ADMIN_PASSWORD_HASH ma nieprawidłowy format (scrypt).']);
    }
    if (password && password.length < 10) {
      throw new ConfigError(['PANEL_ADMIN_PASSWORD musi mieć co najmniej 10 znaków.']);
    }

    const newHash = passwordHash || hashPassword(password);
    if (!existing) {
      store.run(
        `INSERT INTO admin_users (username, display_name, password_hash, discord_id, role_id, permissions, is_active, must_change_password, created_at, updated_at, password_changed_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, NULL, 1, 1, ?, ?, ?, NULL)`,
        username,
        username,
        newHash,
        discordId,
        ownerRole.id,
        now,
        now,
        now,
      );
      if (log) log.info(`Utworzono konto WŁAŚCICIELA panelu: ${username}`, { hashed: true, discordActor: Boolean(discordId) });
    } else {
      const samePassword = password ? verifyPassword(password, existing.password_hash) : existing.password_hash === newHash;
      const changes = {};
      if (!samePassword) {
        changes.password_hash = newHash;
        changes.password_changed_at = now;
      }
      if (discordId && existing.discord_id !== discordId) changes.discord_id = discordId;
      if (!existing.role_id) changes.role_id = ownerRole.id;
      if (!existing.display_name) changes.display_name = existing.username;
      if (!changes.password_hash && existing.role_id && !existing.is_active) {
        // Konto główne z .env nie może zostać przypadkiem zablokowane po restarcie.
        changes.is_active = 1;
        changes.disabled_at = null;
        changes.disabled_reason = null;
      }
      if (Object.keys(changes).length > 0) {
        const next = {
          password_hash: changes.password_hash || existing.password_hash,
          password_changed_at: changes.password_changed_at || existing.password_changed_at || existing.updated_at,
          discord_id: changes.discord_id || existing.discord_id,
          role_id: changes.role_id || existing.role_id,
          display_name: changes.display_name || existing.display_name,
          is_active: 'is_active' in changes ? changes.is_active : existing.is_active,
          disabled_at: 'disabled_at' in changes ? changes.disabled_at : existing.disabled_at,
          disabled_reason: 'disabled_reason' in changes ? changes.disabled_reason : existing.disabled_reason,
        };
        store.run(
          `UPDATE admin_users SET password_hash = ?, password_changed_at = ?, discord_id = ?, role_id = ?, display_name = ?, is_active = ?, disabled_at = ?, disabled_reason = ?, updated_at = ? WHERE id = ?`,
          next.password_hash,
          next.password_changed_at,
          next.discord_id,
          next.role_id,
          next.display_name,
          next.is_active,
          next.disabled_at,
          next.disabled_reason,
          now,
          existing.id,
        );
        if (changes.password_hash) {
          store.run('DELETE FROM sessions WHERE account_id = ? OR lower(username) = lower(?)', existing.id, existing.username);
          if (log) log.info(`Zmieniono hasło konta panelu z .env: ${username}. Sesje zostały unieważnione.`);
          store.run('UPDATE admin_users SET must_change_password = 1 WHERE id = ?', existing.id);
        }
      }
    }
  } else if (!existing) {
    const count = store.get('SELECT COUNT(*) AS count FROM admin_users').count;
    if (count === 0) {
      throw new ConfigError([
        'Brak konta administratora panelu. Ustaw PANEL_ADMIN_USERNAME i PANEL_ADMIN_PASSWORD (albo PANEL_ADMIN_PASSWORD_HASH) w pliku .env i uruchom ponownie panel.',
      ]);
    }
  }

  if (!discordId && log) {
    log.warn('Brak PANEL_ADMIN_DISCORD_ID i SUPERADMIN_IDS. Akcje moderacyjne z panelu mogą zostać odrzucone przez starszą wersję bota.');
  }

  const row = store.get('SELECT * FROM admin_users WHERE username = ? COLLATE NOCASE', username);
  const target = row || store.get('SELECT * FROM admin_users ORDER BY id ASC LIMIT 1');
  return decorateAccount(store, target);
}

export { rolePermissions, normalizePermissions };
