import { ROLE_DEFS, ROLE_PRESETS, PERMISSION_KEYS, normalizePermissions } from '../lib/permissions.js';
import { LEVEL_RANKS, LEVEL_THRESHOLDS } from '../lib/leveling.js';

export const MIGRATIONS = [
  {
    version: 1,
    name: 'initial_schema',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          guild_id TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          updated_by TEXT,
          PRIMARY KEY (guild_id, key)
        );

        CREATE TABLE IF NOT EXISTS users (
          guild_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          username TEXT NOT NULL DEFAULT '',
          global_name TEXT,
          display_name TEXT NOT NULL DEFAULT '',
          avatar TEXT,
          bot INTEGER NOT NULL DEFAULT 0,
          account_created_at INTEGER,
          joined_at INTEGER,
          in_guild INTEGER NOT NULL DEFAULT 1,
          left_at INTEGER,
          roles TEXT NOT NULL DEFAULT '[]',
          xp INTEGER NOT NULL DEFAULT 0,
          level INTEGER NOT NULL DEFAULT 0,
          message_count INTEGER NOT NULL DEFAULT 0,
          last_active_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (guild_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_users_xp ON users (guild_id, xp DESC);
        CREATE INDEX IF NOT EXISTS idx_users_username ON users (guild_id, username);
        CREATE INDEX IF NOT EXISTS idx_users_display ON users (guild_id, display_name);
        CREATE INDEX IF NOT EXISTS idx_users_active ON users (guild_id, last_active_at);

        CREATE TABLE IF NOT EXISTS activity_daily (
          guild_id TEXT NOT NULL,
          day TEXT NOT NULL,
          user_id TEXT NOT NULL,
          messages INTEGER NOT NULL DEFAULT 0,
          xp INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (guild_id, day, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_activity_day ON activity_daily (guild_id, day);

        CREATE TABLE IF NOT EXISTS xp_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          delta INTEGER NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          actor_id TEXT,
          actor_tag TEXT,
          level_before INTEGER NOT NULL DEFAULT 0,
          level_after INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_xp_history_user ON xp_history (guild_id, user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_xp_history_levelup ON xp_history (guild_id, level_after, created_at DESC);

        CREATE TABLE IF NOT EXISTS cases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          case_number TEXT UNIQUE,
          user_id TEXT NOT NULL,
          user_tag TEXT NOT NULL DEFAULT '',
          moderator_id TEXT NOT NULL,
          moderator_tag TEXT NOT NULL DEFAULT '',
          type TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active',
          created_at INTEGER NOT NULL,
          expires_at INTEGER,
          revoked_at INTEGER,
          revoke_reason TEXT,
          metadata TEXT NOT NULL DEFAULT '{}',
          source TEXT NOT NULL DEFAULT 'discord'
        );
        CREATE INDEX IF NOT EXISTS idx_cases_user ON cases (guild_id, user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_cases_status ON cases (guild_id, status, type);
        CREATE INDEX IF NOT EXISTS idx_cases_mod ON cases (guild_id, moderator_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_cases_created ON cases (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_cases_expires ON cases (guild_id, status, expires_at);

        CREATE TABLE IF NOT EXISTS case_notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          case_id INTEGER NOT NULL,
          guild_id TEXT NOT NULL,
          author_id TEXT NOT NULL,
          author_tag TEXT NOT NULL DEFAULT '',
          text TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_case_notes_case ON case_notes (case_id, created_at ASC);

        CREATE TABLE IF NOT EXISTS user_notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          author_id TEXT NOT NULL,
          author_tag TEXT NOT NULL DEFAULT '',
          text TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_user_notes_user ON user_notes (guild_id, user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS invites (
          guild_id TEXT NOT NULL,
          code TEXT NOT NULL,
          inviter_id TEXT,
          inviter_tag TEXT NOT NULL DEFAULT '',
          channel_id TEXT,
          uses INTEGER NOT NULL DEFAULT 0,
          max_uses INTEGER NOT NULL DEFAULT 0,
          max_age INTEGER NOT NULL DEFAULT 0,
          temporary INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER,
          last_seen_at INTEGER NOT NULL,
          PRIMARY KEY (guild_id, code)
        );

        CREATE TABLE IF NOT EXISTS invite_joins (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          inviter_id TEXT,
          invite_code TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'unknown',
          is_unknown INTEGER NOT NULL DEFAULT 0,
          joined_at INTEGER NOT NULL,
          left_at INTEGER,
          is_active INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_invite_joins_user ON invite_joins (guild_id, user_id, joined_at DESC);
        CREATE INDEX IF NOT EXISTS idx_invite_joins_inviter ON invite_joins (guild_id, inviter_id, is_active);
        CREATE INDEX IF NOT EXISTS idx_invite_joins_active ON invite_joins (guild_id, is_active);

        CREATE TABLE IF NOT EXISTS logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          type TEXT NOT NULL,
          category TEXT NOT NULL,
          actor_id TEXT,
          actor_tag TEXT,
          target_id TEXT,
          target_tag TEXT,
          channel_id TEXT,
          message_id TEXT,
          summary TEXT NOT NULL DEFAULT '',
          details TEXT NOT NULL DEFAULT '{}',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_logs_created ON logs (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_logs_type ON logs (guild_id, type, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_logs_actor ON logs (guild_id, actor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_logs_target ON logs (guild_id, target_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_logs_channel ON logs (guild_id, channel_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS ranks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#F5B642',
          xp_required INTEGER NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          description TEXT NOT NULL DEFAULT '',
          role_id TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ranks_xp ON ranks (guild_id, xp_required ASC);

        CREATE TABLE IF NOT EXISTS embed_templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          name TEXT NOT NULL,
          data TEXT NOT NULL DEFAULT '{}',
          created_by TEXT,
          created_by_tag TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_embed_templates_guild ON embed_templates (guild_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS button_roles (
          message_id TEXT NOT NULL,
          guild_id TEXT NOT NULL,
          role_id TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (message_id, role_id)
        );
        CREATE INDEX IF NOT EXISTS idx_button_roles_role ON button_roles (guild_id, role_id);

        CREATE TABLE IF NOT EXISTS game_states (
          guild_id TEXT NOT NULL,
          game TEXT NOT NULL,
          channel_id TEXT,
          state TEXT NOT NULL DEFAULT '{}',
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (guild_id, game)
        );

        CREATE TABLE IF NOT EXISTS game_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          game TEXT NOT NULL,
          channel_id TEXT,
          user_id TEXT,
          user_tag TEXT,
          action TEXT NOT NULL,
          input TEXT,
          correct INTEGER NOT NULL DEFAULT 0,
          details TEXT NOT NULL DEFAULT '{}',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_game_history ON game_history (guild_id, game, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_game_history_user ON game_history (guild_id, user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS game_prompts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          game TEXT NOT NULL DEFAULT 'dokoncz',
          prompt TEXT NOT NULL,
          expected TEXT NOT NULL DEFAULT '[]',
          active INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_game_prompts ON game_prompts (guild_id, game, active);

        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          username TEXT NOT NULL DEFAULT '',
          global_name TEXT,
          avatar TEXT,
          is_superadmin INTEGER NOT NULL DEFAULT 0,
          csrf_token TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          ip TEXT,
          user_agent TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

        CREATE TABLE IF NOT EXISTS oauth_states (
          state_hash TEXT PRIMARY KEY,
          verifier TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states (expires_at);

        CREATE TABLE IF NOT EXISTS audit_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT,
          admin_id TEXT NOT NULL,
          admin_username TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          target_type TEXT,
          target_id TEXT,
          details TEXT NOT NULL DEFAULT '{}',
          ip TEXT,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at DESC);
      `);
    },
  },
  {
    version: 2,
    name: 'panel_password_auth',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS admin_users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL COLLATE NOCASE UNIQUE,
          password_hash TEXT NOT NULL,
          discord_id TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          last_login_at INTEGER
        );
        DROP TABLE IF EXISTS oauth_states;
        DELETE FROM sessions;
      `);
    },
  },
  {
    version: 3,
    name: 'panel_accounts_rbac',
    up(db) {
      const now = Date.now();
      db.exec(`
        CREATE TABLE IF NOT EXISTS panel_roles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          key TEXT UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          permissions TEXT NOT NULL DEFAULT '[]',
          is_system INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        ALTER TABLE admin_users ADD COLUMN role_id INTEGER;
        ALTER TABLE admin_users ADD COLUMN permissions TEXT;
        ALTER TABLE admin_users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE admin_users ADD COLUMN disabled_at INTEGER;
        ALTER TABLE admin_users ADD COLUMN disabled_reason TEXT;
        ALTER TABLE admin_users ADD COLUMN display_name TEXT;
        ALTER TABLE admin_users ADD COLUMN created_by TEXT;
        ALTER TABLE admin_users ADD COLUMN password_changed_at INTEGER;

        ALTER TABLE sessions ADD COLUMN account_id INTEGER;
        ALTER TABLE sessions ADD COLUMN role_key TEXT;

        ALTER TABLE audit_log ADD COLUMN account_id INTEGER;
        ALTER TABLE audit_log ADD COLUMN result TEXT NOT NULL DEFAULT 'success';
        ALTER TABLE audit_log ADD COLUMN target_label TEXT;

        CREATE INDEX IF NOT EXISTS idx_admin_users_role ON admin_users (role_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions (account_id);
        CREATE INDEX IF NOT EXISTS idx_audit_account ON audit_log (account_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log (action, created_at DESC);
      `);

      const insertRole = db.query(
        'INSERT INTO panel_roles (key, name, description, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
      );
      for (const def of ROLE_DEFS) {
        insertRole.run(def.key, def.name, def.description, JSON.stringify(def.permissions), now, now);
      }
      // Zachowaj obecne konto administratora i nadaj mu rolę WŁAŚCICIELA.
      const owner = db.query("SELECT id FROM panel_roles WHERE key = 'OWNER'").get();
      db.query(
        "UPDATE admin_users SET role_id = ?, is_active = COALESCE(is_active, 1), display_name = COALESCE(NULLIF(display_name, ''), username), password_changed_at = COALESCE(password_changed_at, updated_at) WHERE role_id IS NULL",
      ).run(owner?.id ?? null);
    },
  },
  {
    version: 4,
    name: 'rockstar_leveling_system',
    up(db) {
      const now = Date.now();
      db.exec(`
        CREATE TABLE IF NOT EXISTS level_ranks (
          guild_id TEXT NOT NULL,
          level INTEGER NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#F5B642',
          icon TEXT NOT NULL DEFAULT '⭐',
          role_id TEXT,
          xp_required INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (guild_id, level)
        );

        CREATE TABLE IF NOT EXISTS voice_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          channel_id TEXT,
          started_at INTEGER NOT NULL,
          last_tick_at INTEGER NOT NULL,
          ended_at INTEGER,
          seconds INTEGER NOT NULL DEFAULT 0,
          xp_awarded INTEGER NOT NULL DEFAULT 0,
          paid_intervals INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'open',
          end_reason TEXT,
          UNIQUE (guild_id, user_id, status, started_at)
        );
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_open ON voice_sessions (guild_id, status, user_id);
        CREATE INDEX IF NOT EXISTS idx_voice_sessions_user ON voice_sessions (guild_id, user_id, started_at DESC);

        CREATE TABLE IF NOT EXISTS xp_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          multiplier REAL NOT NULL DEFAULT 2,
          sources TEXT NOT NULL DEFAULT 'both',
          start_at INTEGER NOT NULL,
          end_at INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'scheduled',
          announce_end INTEGER NOT NULL DEFAULT 1,
          announce_channel_id TEXT,
          start_announced INTEGER NOT NULL DEFAULT 0,
          end_announced INTEGER NOT NULL DEFAULT 0,
          ended_at INTEGER,
          created_by TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_xp_events_window ON xp_events (guild_id, status, start_at, end_at);

        ALTER TABLE users ADD COLUMN message_xp INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN voice_xp INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN voice_seconds INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN leveling_joined_at INTEGER;

        ALTER TABLE activity_daily ADD COLUMN voice_seconds INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE admin_users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;

        CREATE INDEX IF NOT EXISTS idx_users_voice ON users (guild_id, voice_seconds DESC);
        CREATE INDEX IF NOT EXISTS idx_users_level ON users (guild_id, level DESC);
        CREATE INDEX IF NOT EXISTS idx_xp_history_user_created ON xp_history (guild_id, user_id, created_at DESC);
      `);

      const guilds = db
        .query("SELECT guild_id FROM settings UNION SELECT guild_id FROM users UNION SELECT guild_id FROM ranks")
        .all()
        .map((r) => r.guild_id)
        .filter(Boolean);
      if (guilds.length === 0 && process.env.DISCORD_GUILD_ID) guilds.push(process.env.DISCORD_GUILD_ID.trim());
      const insertRank = db.query(
        'INSERT OR IGNORE INTO level_ranks (guild_id, level, name, color, icon, role_id, xp_required, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)',
      );
      for (const guildId of guilds) {
        for (const def of LEVEL_RANKS) {
          insertRank.run(guildId, def.level, def.name, def.color, def.icon, LEVEL_THRESHOLDS[def.level - 1] ?? 0, now, now);
        }
      }

      // Przelicz poziomy istniejących graczy według nowej krzywej (XP pozostaje bez zmian).
      const users = db.query('SELECT guild_id, user_id, xp, level FROM users').all();
      const updateUser = db.query('UPDATE users SET level = ?, leveling_joined_at = COALESCE(leveling_joined_at, joined_at), updated_at = ? WHERE guild_id = ? AND user_id = ?');
      for (const u of users) {
        const xp = Math.max(0, Number(u.xp) || 0);
        let lvl = 1;
        for (let i = 1; i < LEVEL_THRESHOLDS.length; i += 1) if (LEVEL_THRESHOLDS[i] <= xp) lvl = i + 1;
        if (lvl !== u.level) updateUser.run(lvl, now, u.guild_id, u.user_id);
      }

      // Nowe uprawnienia systemu levelingu dla ról systemowych.
      const roles = db.query("SELECT id, key, permissions FROM panel_roles WHERE key IN ('MODERATOR', 'HELPER')").all();
      const setRolePerms = db.query('UPDATE panel_roles SET permissions = ?, updated_at = ? WHERE id = ?');
      for (const role of roles) {
        const perms = normalizePermissions(role.permissions);
        if (!perms.includes('levels.view')) {
          perms.push('levels.view');
          setRolePerms.run(JSON.stringify(perms), now, role.id);
        }
      }
    },
  },
  {
    version: 5,
    name: 'discord_roles_permission',
    up(db) {
      const now = Date.now();
      const roles = db.query("SELECT id, key, permissions FROM panel_roles").all();
      const setRolePerms = db.query('UPDATE panel_roles SET permissions = ?, updated_at = ? WHERE id = ?');
      for (const role of roles) {
        if (role.key !== 'OWNER' && role.key !== 'ADMIN') continue;
        const perms = normalizePermissions(role.permissions);
        if (!perms.includes('discord.roles')) {
          perms.push('discord.roles');
          setRolePerms.run(JSON.stringify(perms), now, role.id);
        }
      }
    },
  },
];

export { ROLE_PRESETS, PERMISSION_KEYS };
