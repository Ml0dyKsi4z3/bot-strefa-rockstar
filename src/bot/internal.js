import crypto from 'node:crypto';
import express from 'express';
import { createLogger } from '../logger.js';
import { GAME_KEYS, GAME_META } from '../lib/defaults.js';
import { HttpError, avatarUrl, isSnowflake, parseJson } from '../lib/util.js';
import { applyRanksPreset, syncRanksDiscord, syncUserRankRoles } from '../services/rankRoles.js';
import { createDiscordRole, updateDiscordRole } from '../services/discordRoles.js';
import { syncAllMembers } from './runtime.js';

const log = createLogger('internal');
let guildCache = { at: 0, data: null };

export async function getGuildSnapshot(runtime) {
  if (guildCache.data && Date.now() - guildCache.at < 5000) return guildCache.data;
  const { client, guildId } = runtime;
  const guild = client.guilds?.cache?.get(guildId);
  if (!guild || !client.isReady?.()) throw new HttpError(503, 'Bot nie jest połączony z serwerem Discord.');
  const channelsCollection = await guild.channels.fetch();
  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  const channels = [...channelsCollection.values()]
    .filter(Boolean)
    .map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId || null,
      category: c.parent?.name || null,
      position: c.rawPosition ?? c.position ?? 0,
      nsfw: Boolean(c.nsfw),
      sendable: Boolean(c.isTextBased?.() && !c.isThread?.()),
    }))
    .sort((a, b) => a.position - b.position);
  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.hexColor,
      position: r.position,
      managed: Boolean(r.managed),
      assignable: Boolean(me && !r.managed && me.roles.highest.position > r.position),
      hoist: Boolean(r.hoist),
      mentionable: Boolean(r.mentionable),
      permissions: r.permissions?.bitfield ? r.permissions.bitfield.toString() : '0',
    }))
    .sort((a, b) => b.position - a.position);
  const data = {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.iconURL({ size: 128 }),
      ownerId: guild.ownerId,
      memberCount: guild.memberCount,
    },
    channels,
    roles,
    fetchedAt: Date.now(),
  };
  guildCache = { at: Date.now(), data };
  runtime.store.setMeta(`guild_snapshot:${guildId}`, JSON.stringify(data));
  return data;
}

export function invalidateGuildCache() {
  guildCache = { at: 0, data: null };
}

function tokensEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

export function buildBotStatus(runtime) {
  const { client, guildId, presence, invites, config } = runtime;
  const ready = Boolean(client.isReady());
  const guild = client.guilds?.cache?.get(guildId) || null;
  return {
    service: 'bot',
    ready,
    userId: client.user?.id || null,
    username: client.user?.username || null,
    tag: client.user?.tag || null,
    avatarUrl: client.user ? client.user.displayAvatarURL({ size: 128 }) : null,
    ping: Number.isFinite(client.ws?.ping) ? client.ws.ping : null,
    wsStatus: client.ws?.status ?? null,
    startedAt: runtime.startedAt,
    readyAt: runtime.readyAt,
    uptimeMs: Date.now() - runtime.startedAt,
    commandsRegistered: runtime.commandsRegistered,
    guild: guild
      ? {
          id: guild.id,
          name: guild.name,
          icon: guild.iconURL({ size: 128 }),
          memberCount: guild.memberCount,
          ownerId: guild.ownerId,
        }
      : null,
    presence: presence.status(),
    invites: invites.status(),
    aiConfigured: Boolean(config.ai.apiKey),
    expiryWorker: Boolean(runtime.expiryTimer),
    runtime: `Bun ${typeof Bun !== 'undefined' ? Bun.version : '?'} / ${process.platform}`,
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  };
}

export function startInternalServer(runtime) {
  const { store, settings, moderation, embeds, games, presence, invites, welcome, config, logs, guildId } = runtime;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  app.get('/healthz', (req, res) => {
    let db = false;
    try {
      db = store.get('SELECT 1 AS ok')?.ok === 1;
    } catch {
      db = false;
    }
    const status = buildBotStatus(runtime);
    res.status(db ? 200 : 503).json({ ok: db, service: 'bot', ready: status.ready, db, uptimeMs: status.uptimeMs, ping: status.ping });
  });

  app.use('/internal', (req, res, next) => {
    if (!tokensEqual(req.get('x-internal-token'), config.internalToken)) {
      res.status(401).json({ error: 'Nieprawidłowy token wewnętrzny.' });
      return;
    }
    next();
  });

  const route = (fn) => async (req, res) => {
    try {
      const result = await fn(req);
      if (result !== undefined) res.json(result);
    } catch (error) {
      const status = Number(error?.status) || 500;
      if (status >= 500) log.error(`Błąd wewnętrznego API: ${req.method} ${req.path}`, error);
      res.status(status).json({ error: error?.message || 'Błąd wewnętrznego API bota.' });
    }
  };

  const actorFrom = (req) => {
    const actor = req.body?.actor || {};
    const id = String(actor.id || '');
    const panelAdmin = actor.panelAdmin === true;
    const validId = isSnowflake(id) || (panelAdmin && /^[a-zA-Z0-9:._@-]{2,100}$/.test(id));
    if (!validId) throw new HttpError(400, 'Brak poprawnego wykonawcy akcji.');
    return { id, tag: String(actor.tag || 'Panel'), panel: true, panelAdmin };
  };

  app.get('/internal/status', route(async () => buildBotStatus(runtime)));

  app.get('/internal/guild-data', route(async () => getGuildSnapshot(runtime)));

  app.post('/internal/access/check', route(async (req) => {
    const userId = String(req.body?.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Nieprawidłowe ID użytkownika.');
    return moderation.checkAccess(userId);
  }));

  app.post('/internal/actions', route(async (req) => {
    const actor = actorFrom(req);
    const action = String(req.body?.action || '');
    const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
    return moderation.executeAction(action, payload, actor);
  }));

  app.post('/internal/embeds/send', route(async (req) => {
    const actor = actorFrom(req);
    return embeds.send(req.body?.channelId, req.body?.data, actor);
  }));

  app.post('/internal/welcome/test', route(async (req) => {
    const kind = req.body?.kind === 'leave' ? 'leave' : 'welcome';
    const result = await welcome.sendTest(kind);
    const actorName = String(req.body?.actor?.tag || 'Panel');
    logs.log({
      type: 'panel_action',
      actorId: req.body?.actor?.id ? String(req.body.actor.id) : null,
      actorTag: actorName,
      channelId: result.channelId,
      messageId: result.messageId,
      summary: `${actorName} wysłał testowe ${kind === 'leave' ? 'pożegnanie' : 'powitanie'} na #${result.channelName}`,
      details: { Kanał: `#${result.channelName}` },
      send: false,
    });
    return result;
  }));

  app.post('/internal/ranks/apply-preset', route(async (req) => {
    const actor = actorFrom(req);
    const guild = moderation.guild();
    const presetId = String(req.body?.presetId || '');
    const result = await applyRanksPreset({
      guild,
      store,
      guildId,
      presetId,
      actorTag: actor.tag,
      createDiscordRoles: Boolean(req.body?.createDiscordRoles),
    });
    logs.log({
      type: 'settings_change',
      actorId: actor.id,
      actorTag: actor.tag,
      summary: `${actor.tag} zastosował preset rang „${result.preset.name}”${result.createdRoles.length ? ` i utworzył ${result.createdRoles.length} ról Discord` : ''}`,
      details: { Preset: result.preset.name, Rang: String(result.ranks.length), UtworzoneRole: result.createdRoles.map((r) => r.name).join(', ') || 'brak', Błędy: result.errors.join('; ') || 'brak' },
    });
    return result;
  }));

  app.post('/internal/ranks/sync', route(async (req) => {
    const actor = actorFrom(req);
    const guild = moderation.guild();
    const result = await syncRanksDiscord({
      guild,
      store,
      guildId,
      actorTag: actor.tag,
      createMissing: req.body?.createMissing !== false,
    });
    logs.log({
      type: 'settings_change',
      actorId: actor.id,
      actorTag: actor.tag,
      summary: `${actor.tag} zsynchronizował rangi z Discordem (nowe: ${result.created.length}, zmienione: ${result.updated.length}, błędy: ${result.errors.length})`,
      details: { Utworzone: result.created.join(', ') || 'brak', Zmienione: result.updated.join(', ') || 'brak', Błędy: result.errors.join('; ') || 'brak' },
    });
    return result;
  }));

  app.post('/internal/discord-roles', route(async (req) => {
    const actor = actorFrom(req);
    const guild = moderation.guild();
    const result = await createDiscordRole({ guild, input: req.body?.role, actorTag: actor.tag });
    invalidateGuildCache();
    logs.log({
      type: 'settings_change',
      actorId: actor.id,
      actorTag: actor.tag,
      summary: `${actor.tag} utworzył rolę Discord „${result.role.name}”`,
      details: { Rola: result.role.name, ID: result.role.id, Uprawnienia: String(result.role.permissions) },
    });
    return result;
  }));

  app.patch('/internal/discord-roles/:id', route(async (req) => {
    const actor = actorFrom(req);
    const guild = moderation.guild();
    const roleId = String(req.params.id || '');
    const result = await updateDiscordRole({ guild, roleId, input: req.body?.role, actorTag: actor.tag });
    invalidateGuildCache();
    logs.log({
      type: 'settings_change',
      actorId: actor.id,
      actorTag: actor.tag,
      summary: `${actor.tag} zmienił rolę Discord „${result.role.name}”`,
      details: { Rola: result.role.name, ID: result.role.id, Uprawnienia: String(result.role.permissions) },
    });
    return result;
  }));

  app.post('/internal/roles/sync-user', route(async (req) => {
    const userId = String(req.body?.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Nieprawidłowe ID użytkownika.');
    const guild = moderation.guild();
    return syncUserRankRoles({ guild, store, settings, levels: runtime.levels, guildId, userId, logger: log });
  }));

  app.post('/internal/invites/resync', route(async (req) => {
    const actor = actorFrom(req);
    const result = await invites.sync();
    logs.log({
      type: 'settings_change',
      actorId: actor.id,
      actorTag: actor.tag,
      summary: `${actor.tag} zsynchronizował listę zaproszeń (${result.count} aktywnych kodów)`,
      details: { Kody: String(result.count), Vanity: result.vanity?.code || 'brak' },
    });
    return { ...result, status: invites.status() };
  }));

  app.post('/internal/games/reset', route(async (req) => {
    const actor = actorFrom(req);
    const game = String(req.body?.game || '');
    if (!GAME_KEYS.includes(game)) throw new HttpError(400, 'Nieznana gra.');
    const promptId = req.body?.promptId ? Number(req.body.promptId) : null;
    const result = await games.resetGame(game, actor, { promptId });
    return { message: result.message, view: games.gameView(game, { withPrompts: game === 'dokoncz' }) };
  }));

  app.post('/internal/games/channel-changed', route(async (req) => {
    const actor = actorFrom(req);
    const game = String(req.body?.game || '');
    if (!GAME_KEYS.includes(game)) throw new HttpError(400, 'Nieznana gra.');
    const previousChannelId = req.body?.previousChannelId || null;
    const cfg = settings.get('games', { fresh: true })[game];
    games.handleConfigChange(game, { channelId: previousChannelId }, { channelId: cfg.channelId });
    let warning = null;
    if (previousChannelId !== (cfg.channelId || null) && cfg.channelId && cfg.enabled) {
      try {
        const result = await games.resetGame(game, actor, {});
        return { ok: true, started: true, message: result.message, view: games.gameView(game, { withPrompts: game === 'dokoncz' }) };
      } catch (error) {
        warning = error.message;
        log.warn('Nie udało się automatycznie wystartować gry po zmianie kanału', { game, error: warning });
      }
    }
    return { ok: true, started: false, warning, view: games.gameView(game, { withPrompts: game === 'dokoncz' }) };
  }));

  app.post('/internal/presence/refresh', route(async () => {
    presence.apply(true);
    return presence.status();
  }));

  app.post('/internal/members/sync', route(async (req) => {
    const actor = actorFrom(req);
    const count = await syncAllMembers(runtime);
    logs.log({
      type: 'settings_change',
      actorId: actor.id,
      actorTag: actor.tag,
      summary: `${actor.tag} wymusił synchronizację listy członków (${count})`,
      details: { Członkowie: String(count) },
    });
    return { count };
  }));

  app.use((req, res) => res.status(404).json({ error: 'Nie znaleziono endpointu wewnętrznego.' }));

  app.use((error, req, res, _next) => {
    if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
      res.status(400).json({ error: 'Nieprawidłowy JSON w żądaniu.' });
      return;
    }
    log.error('Błąd middleware wewnętrznego API', error);
    res.status(500).json({ error: 'Błąd wewnętrznego API bota.' });
  });

  return new Promise((resolve, reject) => {
    const server = app.listen(config.internalPort, config.internalHost, () => {
      log.info(`Wewnętrzne API bota nasłuchuje na ${config.internalHost}:${config.internalPort}`);
      resolve(server);
    });
    server.on('error', reject);
  });
}

export { GAME_META, avatarUrl, parseJson };
