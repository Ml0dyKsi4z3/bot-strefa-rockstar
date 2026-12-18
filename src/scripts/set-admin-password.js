import { config } from '../config.js';
import { openStore } from '../db/index.js';
import { hashPassword } from '../lib/passwords.js';

const [usernameArg, passwordArg, discordIdArg] = process.argv.slice(2);
const username = (usernameArg || config.admin.username || 'admin').trim();
const password = passwordArg || '';

if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
  console.error('Użycie: bun run src/scripts/set-admin-password.js <login> <hasło> [discord_id]');
  console.error('Login: 3–32 znaki (litery, cyfry, . _ -).');
  process.exit(1);
}
if (password.length < 10) {
  console.error('Hasło musi mieć co najmniej 10 znaków.');
  process.exit(1);
}
if (discordIdArg && !/^\d{17,20}$/.test(discordIdArg)) {
  console.error('discord_id musi być poprawnym ID użytkownika Discord (17–20 cyfr).');
  process.exit(1);
}

const store = openStore({
  databasePath: config.databasePath,
  backupDir: config.backupDir,
  backupKeep: config.backupKeep,
});

try {
  const now = Date.now();
  const hash = hashPassword(password);
  const ownerRole = store.get("SELECT * FROM panel_roles WHERE key = 'OWNER'");
  if (!ownerRole) {
    console.error('Brak ról panelu w bazie. Uruchom najpierw panel, aby wykonać migrację.');
    process.exit(1);
  }
  const existing = store.get('SELECT * FROM admin_users WHERE username = ? COLLATE NOCASE', username);
  if (existing) {
    store.run(
      'UPDATE admin_users SET password_hash = ?, password_changed_at = ?, discord_id = COALESCE(?, discord_id), role_id = COALESCE(role_id, ?), is_active = 1, disabled_at = NULL, disabled_reason = NULL, updated_at = ? WHERE id = ?',
      hash,
      now,
      discordIdArg || null,
      ownerRole.id,
      now,
      existing.id,
    );
    store.run('DELETE FROM sessions WHERE account_id = ? OR lower(username) = lower(?)', existing.id, username);
    console.log(`Zmieniono hasło administratora „${username}” i przywrócono dostęp. Sesje zostały unieważnione.`);
  } else {
    store.run(
      'INSERT INTO admin_users (username, display_name, password_hash, discord_id, role_id, permissions, is_active, created_at, updated_at, password_changed_at, last_login_at) VALUES (?, ?, ?, ?, ?, NULL, 1, ?, ?, ?, NULL)',
      username,
      username,
      hash,
      discordIdArg || config.admin.discordId || config.discord.superadminIds[0] || null,
      ownerRole.id,
      now,
      now,
      now,
    );
    console.log(`Utworzono konto WŁAŚCICIELA „${username}”.`);
  }
  console.log('Hasło zapisano jako hash scrypt w bazie SQLite. Zrestartuj panel: docker compose restart panel');
} finally {
  store.close();
}
