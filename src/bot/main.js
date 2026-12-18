import { config, validateConfig } from '../config.js';
import { createLogger } from '../logger.js';
import { openStore } from '../db/index.js';
import { SettingsService } from '../services/settings.js';
import { seedDefaults } from '../services/bootstrap.js';
import { createBotRuntime } from './runtime.js';
import { setupEvents } from './events.js';
import { createCommandHandler } from './commands.js';
import { startInternalServer } from './internal.js';

const log = createLogger('bot-main');

async function main() {
  const { errors, warnings } = validateConfig('bot');
  for (const warning of warnings) log.warn(warning);
  if (errors.length > 0) {
    for (const error of errors) log.error(error);
    process.exit(1);
  }
  if (config.botDisabled) {
    log.error('BOT_DISABLED=true — kontener bota nie może wystartować. Ustaw BOT_DISABLED=false dla usługi bot.');
    process.exit(1);
  }

  const store = openStore({ databasePath: config.databasePath, backupDir: config.backupDir, backupKeep: config.backupKeep });
  seedDefaults(store, config.guildId);
  const settings = new SettingsService(store, config.guildId);
  const runtime = createBotRuntime({ store, settings, config });
  const commandHandler = createCommandHandler(runtime);
  setupEvents(runtime, commandHandler);

  let shuttingDown = false;
  const shutdown = async (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('Zatrzymywanie bota...');
    try {
      runtime.games.stop();
      runtime.presence.stop();
      runtime.voiceTracker?.stop();
      if (runtime.expiryTimer) clearInterval(runtime.expiryTimer);
      if (runtime.levelingTimer) clearInterval(runtime.levelingTimer);
      if (runtime.internalServer) await new Promise((resolve) => runtime.internalServer.close(resolve));
      runtime.client.destroy();
      store.close();
    } catch (error) {
      log.warn('Błąd podczas zatrzymywania', error);
    }
    process.exit(code);
  };

  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));
  process.on('unhandledRejection', (reason) => log.error('Nieobsłużone odrzucenie obietnicy', reason));
  process.on('uncaughtException', (error) => {
    log.error('Nieobsłużony wyjątek — proces zostanie zrestartowany przez Docker', error);
    shutdown(1);
  });

  runtime.internalServer = await startInternalServer(runtime);

  try {
    await runtime.client.login(config.discord.token);
  } catch (error) {
    log.error('Logowanie do Discorda nie powiodło się. Sprawdź DISCORD_TOKEN i uprawnienia bota.', error);
    await shutdown(1);
  }
}

main().catch((error) => {
  log.error('Krytyczny błąd startu bota', error);
  process.exit(1);
});
