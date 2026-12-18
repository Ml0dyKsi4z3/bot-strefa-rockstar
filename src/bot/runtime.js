import { Client, GatewayIntentBits, Partials } from 'discord.js';
import { createLogger } from '../logger.js';
import { LogService } from '../services/logs.js';
import { LevelService } from '../services/levels.js';
import { ModerationService } from '../services/moderation.js';
import { InviteTracker } from '../services/inviteTracker.js';
import { WelcomeService } from '../services/welcome.js';
import { SuggestionsService } from '../services/suggestions.js';
import { EmbedService } from '../services/embeds.js';
import { GameEngine } from '../services/games/engine.js';
import { BotPresenceManager } from '../services/presence.js';
import { VoiceTracker } from '../services/voiceTracker.js';
import { buildCommandDefinitions } from './commands.js';

const log = createLogger('bot');

export function createBotRuntime({ store, settings, config }) {
  const guildId = config.guildId;
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildInvites,
  ].filter((value) => value !== undefined);

  const client = new Client({
    intents,
    partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.User],
    allowedMentions: { parse: ['users'], repliedUser: false },
  });

  const runtime = {
    client,
    store,
    settings,
    config,
    guildId,
    startedAt: Date.now(),
    readyAt: null,
    commandsRegistered: false,
    internalServer: null,
    expiryTimer: null,
  };

  runtime.logs = new LogService(store, settings, guildId);
  runtime.levels = new LevelService(store, settings, guildId);
  runtime.moderation = new ModerationService({ client, store, settings, logs: runtime.logs, guildId, config });
  runtime.invites = new InviteTracker({ client, store, settings, logs: runtime.logs, guildId, settleMs: Number(process.env.INVITE_SETTLE_MS) || 1200 });
  runtime.welcome = new WelcomeService({ client, store, settings, logs: runtime.logs, guildId });
  runtime.suggestions = new SuggestionsService({ settings, logs: runtime.logs, guildId });
  runtime.embeds = new EmbedService({ client, store, settings, logs: runtime.logs, guildId });
  runtime.games = new GameEngine({ client, store, settings, logs: runtime.logs, moderation: runtime.moderation, guildId });
  runtime.presence = new BotPresenceManager({ client, settings, logs: runtime.logs, guildId });
  runtime.voiceTracker = new VoiceTracker({ client, store, settings, levels: runtime.levels, guildId, runtime });
  runtime.levelingTimer = null;
  runtime.logs.setClient(client);
  return runtime;
}

export async function registerCommands(runtime) {
  const client = runtime.client;
  const defs = buildCommandDefinitions();
  if (!client.application) throw new Error('Aplikacja Discord nie jest gotowa.');
  const guild = client.guilds.cache.get(runtime.guildId);
  if (guild) {
    await guild.commands.set(defs);
  } else {
    await client.application.commands.set(defs);
  }
  runtime.commandsRegistered = true;
  log.info(`Zarejestrowano komendy slash: ${defs.length}`);
  return defs.length;
}

export async function syncAllMembers(runtime) {
  const guild = runtime.client.guilds.cache.get(runtime.guildId);
  if (!guild) return 0;
  const members = await guild.members.fetch();
  const { memberToUserData, syncMembers } = await import('../services/users.js');
  const list = [...members.values()].filter((m) => !m.user?.bot).map(memberToUserData);
  syncMembers(runtime.store, runtime.guildId, list, { full: true });
  log.info(`Zsynchronizowano członków serwera: ${list.length}`);
  return list.length;
}
