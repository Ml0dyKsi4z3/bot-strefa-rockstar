import http from 'node:http';
import { config, validateConfig, ConfigError } from '../config.js';
import { createLogger } from '../logger.js';
import { openStore } from '../db/index.js';
import { SettingsService } from '../services/settings.js';
import { LevelService } from '../services/levels.js';
import { LogService } from '../services/logs.js';
import { seedDefaults } from '../services/bootstrap.js';
import { ensureAdminUser } from './admins.js';
import { BotBridge } from './bridge.js';
import { createServerApp } from './server.js';

const log = createLogger('panel-main');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/**
 * Gdy brakuje konfiguracji, panel NIE kończy procesu (brak pętli restartów Dockera).
 * Nasłuchuje na porcie panelu i pokazuje czytelny błąd w logach, w przeglądarce i w /healthz (503).
 */
function startConfigErrorServer(errors) {
  const host = config.env === 'production' ? '0.0.0.0' : process.env.PANEL_HOST || '127.0.0.1';
  const items = errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('');
  const html = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Błąd konfiguracji • California Records</title><link rel="stylesheet" href="/css/styles.css"></head><body class="auth-body"><main class="auth-message"><div class="brand-mark">CR</div><h1>Panel nie wystartował — błąd konfiguracji</h1><p>Uzupełnij plik <code>.env</code> na serwerze i uruchom ponownie kontener panelu.</p><ul style="text-align:left;max-width:680px;color:#ffb5c0;line-height:1.7">${items}</ul><p>Szczegóły znajdują się w logach: <code>docker compose logs panel</code></p></main></body></html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: false, service: 'panel', configured: false, errors }));
      return;
    }
    if (req.url === '/favicon.svg') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  });
  server.on('error', (error) => {
    log.error('Nie można uruchomić serwera błędu konfiguracji', error);
    process.exit(1);
  });
  server.listen(config.port, host, () => {
    log.error(`Panel NIE wystartował — błędy konfiguracji (${errors.length}):`);
    for (const error of errors) log.error(`  • ${error}`);
    log.error(`Serwer błędu konfiguracji działa na porcie ${config.port}. Popraw .env i uruchom ponownie panel.`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

async function main() {
  const { errors, warnings } = validateConfig('panel');
  for (const warning of warnings) log.warn(warning);
  if (errors.length) {
    startConfigErrorServer(errors);
    return;
  }

  const store = openStore({ databasePath: config.databasePath, backupDir: config.backupDir, backupKeep: config.backupKeep });
  let admin;
  try {
    seedDefaults(store, config.guildId);
    admin = ensureAdminUser(store, config, log);
  } catch (error) {
    if (error instanceof ConfigError) {
      try {
        store.close();
      } catch {
        // ignore
      }
      startConfigErrorServer(error.errors || [error.message]);
      return;
    }
    throw error;
  }
  log.info(`Konto administratora panelu gotowe: ${admin.username}`, { actor: admin.discord_id || `local:${admin.username}` });

  const settings = new SettingsService(store, config.guildId);
  const levels = new LevelService(store, settings, config.guildId);
  const logs = new LogService(store, settings, config.guildId);
  const bridge = new BotBridge({ baseUrl: config.internalUrl, token: config.internalToken });
  const { app, auth } = createServerApp({ store, settings, levels, logs, bridge, config, guildId: config.guildId });

  const backupIntervalMs = config.backupIntervalHours * 3600 * 1000;
  const autoBackup = (label = 'auto') => {
    try {
      const info = store.createBackup(label);
      log.info('Wykonano automatyczną kopię zapasową', { file: info.file, size: info.size });
    } catch (error) {
      log.error('Automatyczna kopia zapasowa nie powiodła się', error);
    }
  };

  const existingBackups = store.listBackups();
  const newest = existingBackups[0]?.createdAt || 0;
  if (!newest || Date.now() - newest >= backupIntervalMs) {
    setTimeout(() => autoBackup('auto'), 5000).unref?.();
  }
  const backupTimer = setInterval(() => autoBackup('auto'), backupIntervalMs);
  const cleanupTimer = setInterval(() => {
    try {
      if (auth?.cleanup) auth.cleanup();
    } catch {
      // Porządkowanie sesji nie może zatrzymać panelu.
    }
  }, 30 * 60000);

  const server = app.listen(config.port, config.env === 'production' ? '0.0.0.0' : process.env.PANEL_HOST || '127.0.0.1', () => {
    log.info(`Panel WWW nasłuchuje na porcie ${config.port}`, {
      publicUrl: config.publicUrl,
      nodeEnv: config.env,
      auth: 'login+hasło',
      cookieSecure: config.cookieSecure,
    });
  });
  server.on('error', (error) => {
    log.error('Błąd serwera HTTP panelu', error);
    process.exit(1);
  });

  let closing = false;
  const shutdown = async (code = 0) => {
    if (closing) return;
    closing = true;
    log.info('Zatrzymywanie panelu WWW...');
    clearInterval(backupTimer);
    clearInterval(cleanupTimer);
    server.close(() => {
      try {
        store.close();
      } catch (error) {
        log.warn('Błąd zamykania bazy', error);
      }
      process.exit(code);
    });
    setTimeout(() => process.exit(code), 8000).unref?.();
  };

  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));
  process.on('unhandledRejection', (reason) => log.error('Nieobsłużone odrzucenie obiektu Promise', reason));
  process.on('uncaughtException', (error) => {
    log.error('Nieobsłużony wyjątek — kontener zostanie zrestartowany', error);
    shutdown(1);
  });
}

main().catch((error) => {
  if (error instanceof ConfigError) {
    startConfigErrorServer(error.errors || [error.message]);
    return;
  }
  log.error('Krytyczny błąd startu panelu', error);
  process.exit(1);
});
