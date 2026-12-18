import path from 'node:path';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function int(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const root = process.cwd();
const port = int(env.PANEL_PORT || env.PORT, 3000);
const databasePath = path.resolve(root, env.DATABASE_PATH || './data/bot.sqlite');
const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const publicUrlHttps = publicUrl.startsWith('https://');
// Ciasteczko Secure działa tylko po HTTPS. Dla lokalnego HTTP (testy) jest wyłączane automatycznie.
const cookieSecureRequested = bool(env.COOKIE_SECURE, publicUrlHttps);
const cookieSecure = cookieSecureRequested && publicUrlHttps;

export class ConfigError extends Error {
  constructor(errors) {
    const list = Array.isArray(errors) ? errors : [String(errors)];
    super(list.join(' '));
    this.name = 'ConfigError';
    this.errors = list;
  }
}

export const config = {
  root,
  env: env.NODE_ENV || 'development',
  isProd,
  timezone: env.TZ || 'Europe/Warsaw',
  guildId: (env.DISCORD_GUILD_ID || '').trim(),
  port,
  internalPort: int(env.BOT_INTERNAL_PORT, 3001),
  internalHost: env.BOT_INTERNAL_HOST || '0.0.0.0',
  internalUrl: (env.BOT_INTERNAL_URL || 'http://127.0.0.1:3001').replace(/\/+$/, ''),
  internalToken: env.INTERNAL_API_TOKEN || (isProd ? '' : 'dev-internal-token-change-me'),
  publicUrl,
  databasePath,
  backupDir: path.resolve(root, env.BACKUP_DIR || path.join(path.dirname(databasePath), 'backups')),
  logDir: path.resolve(root, env.LOG_DIR || './logs'),
  backupIntervalHours: Math.max(1, int(env.BACKUP_INTERVAL_HOURS, 24)),
  backupKeep: Math.max(1, int(env.BACKUP_KEEP, 14)),
  sessionTtlHours: Math.max(1, int(env.SESSION_TTL_HOURS, 12)),
  cookieSecure,
  cookieSecureRequested,
  trustProxy: bool(env.TRUST_PROXY, false),
  discord: {
    token: (env.DISCORD_TOKEN || '').trim(),
    clientId: (env.DISCORD_CLIENT_ID || '').trim(),
    superadminIds: (env.SUPERADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  },
  admin: {
    username: (env.PANEL_OWNER_USERNAME || env.PANEL_ADMIN_USERNAME || 'admin').trim(),
    password: env.PANEL_OWNER_PASSWORD || env.PANEL_ADMIN_PASSWORD || '',
    passwordHash: (env.PANEL_OWNER_PASSWORD_HASH || env.PANEL_ADMIN_PASSWORD_HASH || '').trim(),
    discordId: (env.PANEL_ADMIN_DISCORD_ID || '').trim(),
  },
  botDisabled: bool(env.BOT_DISABLED, false),
  ai: {
    apiUrl: env.AI_API_URL || 'https://api.openai.com/v1/chat/completions',
    apiKey: env.AI_API_KEY || '',
    model: env.AI_MODEL || 'gpt-4o-mini',
    timeoutMs: Math.max(1000, int(env.AI_TIMEOUT_MS, 6000)),
  },
};

export function validateConfig(role) {
  const errors = [];
  const warnings = [];
  const need = (value, name) => {
    if (!value) errors.push(`Brak wymaganej zmiennej: ${name}`);
  };

  if (!config.guildId || !/^\d{17,20}$/.test(config.guildId)) {
    errors.push('DISCORD_GUILD_ID musi być poprawnym ID serwera Discord.');
  }
  if (!config.internalToken || config.internalToken.length < 16) {
    errors.push('INTERNAL_API_TOKEN musi mieć co najmniej 16 znaków.');
  } else if (config.internalToken === 'dev-internal-token-change-me' && config.isProd) {
    errors.push('INTERNAL_API_TOKEN nie może być wartością deweloperską w produkcji.');
  }

  if (role === 'bot') {
    need(config.discord.token, 'DISCORD_TOKEN');
  }
  if (role === 'panel') {
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(config.admin.username)) {
      errors.push('PANEL_ADMIN_USERNAME musi mieć 3–32 znaki (litery, cyfry, . _ -).');
    }
    if (!config.admin.password && !config.admin.passwordHash) {
      warnings.push('Brak PANEL_ADMIN_PASSWORD / PANEL_ADMIN_PASSWORD_HASH w .env. Panel wystartuje tylko wtedy, gdy konto administratora istnieje już w bazie.');
    }
    if (config.admin.password && config.admin.password.length < 10) {
      errors.push('PANEL_ADMIN_PASSWORD musi mieć co najmniej 10 znaków.');
    }
    if (config.admin.passwordHash && !/^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(config.admin.passwordHash)) {
      errors.push('PANEL_ADMIN_PASSWORD_HASH ma nieprawidłowy format (oczekiwano scrypt$N$r$p$s%C3%B3l$hash).');
    }
    if (config.admin.discordId && !/^\d{17,20}$/.test(config.admin.discordId)) {
      errors.push('PANEL_ADMIN_DISCORD_ID musi być poprawnym ID użytkownika Discord (same cyfry, 17–20 znaków).');
    }
    if (config.cookieSecureRequested && !publicUrlHttps) {
      warnings.push('COOKIE_SECURE=true zignorowane: PUBLIC_URL nie używa HTTPS. Ciasteczko sesji działa bez Secure (tryb testowy HTTP).');
    }
  }

  return { errors, warnings };
}
