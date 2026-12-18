import { Events } from 'discord.js';
import { createLogger } from '../logger.js';
import { DAY_MS, dayString, truncate } from '../lib/util.js';
import { getUser, markMemberLeft, memberToUserData, upsertMember } from '../services/users.js';
import { handleLeaderboardButton } from './levelingCommands.js';
import { handleLevelUp, sweepXpEvents } from '../services/levelingNotify.js';
import { registerCommands, syncAllMembers } from './runtime.js';

const log = createLogger('events');

export function setupEvents(runtime, commandHandler) {
  const { client, store, settings, logs, levels, moderation, invites, welcome, games, presence, voiceTracker, guildId, config } = runtime;
  const cooldowns = new Map();
  const recentMessages = new Map();

  const on = (event, handler) => {
    if (event) client.on(event, (...args) => Promise.resolve(handler(...args)).catch((error) => log.error(`Błąd zdarzenia ${event}`, error)));
  };


  client.once(Events.ClientReady, async () => {
    runtime.readyAt = Date.now();
    const c = client;
    log.info(`Bot zalogowany jako ${c.user.tag}`, { guildId });
    try {
      await registerCommands(runtime);
    } catch (error) {
      log.error('Rejestracja komend slash nie powiodła się', error);
    }
    const guild = c.guilds.cache.get(guildId);
    if (!guild) {
      log.error('Bot nie należy do skonfigurowanego serwera DISCORD_GUILD_ID', { guildId });
    } else {
      try {
        await syncAllMembers(runtime);
      } catch (error) {
        log.error('Synchronizacja członków nie powiodła się', error);
      }
      try {
        await invites.sync();
      } catch (error) {
        log.warn('Nie udało się zsynchronizować zaproszeń', { error: error.message });
      }
      try {
        await games.initializeOnReady();
      } catch (error) {
        log.warn('Inicjalizacja gier nie powiodła się', error);
      }
    }
    try {
      await voiceTracker.recover();
      voiceTracker.start();
      await sweepXpEvents(runtime);
    } catch (error) {
      log.warn('Inicjalizacja XP głosowego / eventów nie powiodła się', { error: error.message });
    }
    if (!runtime.levelingTimer) {
      runtime.levelingTimer = setInterval(() => {
        sweepXpEvents(runtime).catch((error) => log.warn('Błąd obsługi eventów XP', { error: error.message }));
      }, 15000);
    }
    presence.start();
    try {
      await moderation.expireDueCases();
    } catch (error) {
      log.warn('Pierwsze wygaszanie kar nie powiodło się', { error: error.message });
    }
    if (!runtime.expiryTimer) {
      runtime.expiryTimer = setInterval(() => {
        moderation.expireDueCases().catch((error) => log.warn('Błąd wygaszania kar', { error: error.message }));
      }, 30000);
    }
    logs.log({
      type: 'system',
      actorId: c.user.id,
      actorTag: c.user.username,
      summary: `Bot połączony z Discordem jako ${c.user.tag}${guild ? ` na serwerze ${guild.name}` : ''}`,
      details: { Ping: `${c.ws.ping} ms`, Serwer: guild ? guild.name : 'brak dostępu' },
      send: false,
    });
  });

  on(Events.GuildMemberAdd, async (member) => {
    if (member.guild.id !== guildId || member.user?.bot) return;
    upsertMember(store, guildId, memberToUserData(member));
    logs.log({
      type: 'member_join',
      targetId: member.id,
      targetTag: member.user.username,
      summary: `${member.user.username} dołączył do serwera (konto utworzone ${new Date(member.user.createdTimestamp).toISOString().slice(0, 10)})`,
      details: { Konto: member.user.username, ID: member.id, 'Konto Discord utworzone': new Date(member.user.createdTimestamp).toISOString() },
    });
    invites.handleMemberJoin(member);
    welcome.handleJoin(member).catch((error) => log.warn('Błąd powitania', { error: error.message }));
  });

  on(Events.GuildMemberRemove, async (member) => {
    if (member.guild.id !== guildId || member.user?.bot) return;
    const tag = member.user?.username || member.id;
    markMemberLeft(store, guildId, member.id);
    logs.log({
      type: 'member_leave',
      targetId: member.id,
      targetTag: tag,
      summary: `${tag} opuścił serwer`,
      details: { Użytkownik: tag, ID: member.id },
    });
    welcome.handleLeave(member).catch((error) => log.warn('Błąd pożegnania', { error: error.message }));
  });

  on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    if (newMember.guild.id !== guildId || newMember.user?.bot) return;
    const oldRoles = oldMember.roles?.cache;
    const newRoles = newMember.roles?.cache;
    if (oldRoles && newRoles) {
      const added = [...newRoles.keys()].filter((id) => !oldRoles.has(id) && id !== guildId);
      const removed = [...oldRoles.keys()].filter((id) => !newRoles.has(id) && id !== guildId);
      if (added.length || removed.length) {
        const names = (ids) => ids.map((id) => newMember.guild.roles.cache.get(id)?.name || id).join(', ');
        logs.log({
          type: 'roles_change',
          actorId: null,
          targetId: newMember.id,
          targetTag: newMember.user.username,
          summary: `Zmiana ról: ${newMember.user.username}${added.length ? ` • +${names(added)}` : ''}${removed.length ? ` • -${names(removed)}` : ''}`,
          details: { Dodano: names(added) || '—', Odebrano: names(removed) || '—' },
        });
      }
    }
    const oldNick = oldMember.nickname ?? null;
    const newNick = newMember.nickname ?? null;
    if (oldNick !== newNick) {
      logs.log({
        type: 'nickname_change',
        targetId: newMember.id,
        targetTag: newMember.user.username,
        summary: `Zmiana nicku: ${oldNick || oldMember.user.username} → ${newNick || newMember.user.username}`,
        details: { Przed: oldNick || oldMember.user.username, Po: newNick || newMember.user.username },
      });
    }
    upsertMember(store, guildId, memberToUserData(newMember));
  });

  client.on(Events.MessageCreate, async (message) => {
    try {
      if (!message.guild || message.guildId !== guildId || message.author?.bot || message.system) return;
      let member = message.member;
      if (!member) member = await message.guild.members.fetch(message.author.id).catch(() => null);
      if (!member) return;

      try {
        if (!getUser(store, guildId, member.id)) upsertMember(store, guildId, memberToUserData(member));
      } catch (error) {
        log.warn('Nie udało się zapisać użytkownika wiadomości', { error: error.message });
      }

      const gameResult = await games.handleMessage(message, member);
      if (gameResult?.handled && !gameResult.accepted) return;

      if (runtime.suggestions) {
        const suggestionHandled = await runtime.suggestions.handleMessage(message);
        if (suggestionHandled) return;
      }

      const modules = settings.get('bot').modules;
      const ts = Date.now();
      if (modules.activity) {
        levels.recordMessageActivity(member.id);
        levels.addDailyActivity(member.id, dayString(ts), { messages: 1, xp: 0 });
      }
      if (!modules.leveling) return;

      const lvl = settings.get('leveling');
      if (lvl.xpEnabled === false) return;
      if ((lvl.excludedChannels || []).includes(message.channelId)) return;
      const categoryId = message.channel?.parentId || null;
      if (categoryId && (lvl.excludedCategories || []).includes(categoryId)) return;
      if ((lvl.excludedRoles || []).some((roleId) => member.roles.cache.has(roleId))) return;

      // Zabezpieczenie przed spamem: minimalna długość i powtarzanie tej samej treści.
      const content = String(message.content || '').trim();
      const minLen = Math.max(1, Number(lvl.antiSpamMinLength) || 4);
      if (content.length < minLen) return;
      const norm = content.toLowerCase().replace(/\s+/g, ' ');
      const dupWindowMs = Math.max(0, Number(lvl.antiSpamDuplicateWindowSeconds) || 0) * 1000;
      if (dupWindowMs > 0) {
        const list = (recentMessages.get(member.id) || []).filter((e) => ts - e.at <= dupWindowMs);
        const same = list.filter((e) => e.norm === norm).length;
        list.push({ norm, at: ts });
        recentMessages.set(member.id, list.slice(-20));
        if (recentMessages.size > 10000) {
          for (const [id, entries] of recentMessages) if (!entries.length || ts - entries[entries.length - 1].at > dupWindowMs) recentMessages.delete(id);
        }
        if (same >= Math.max(0, Number(lvl.antiSpamMaxDuplicates ?? 1))) return;
      }

      const until = cooldowns.get(member.id) || 0;
      if (ts < until) return;
      cooldowns.set(member.id, ts + Math.max(0, lvl.cooldownSeconds || 0) * 1000);
      if (cooldowns.size > 15000) {
        for (const [id, expires] of cooldowns) if (expires < ts) cooldowns.delete(id);
      }

      const min = Math.max(1, Number(lvl.xpMin) || 15);
      const max = Math.max(min, Number(lvl.xpMax) || min);
      const baseGain = Math.floor(Math.random() * (max - min + 1)) + min;
      const result = levels.awardActivityXp(member.id, baseGain, 'message', {
        reason: gameResult?.handled ? 'Ruch w grze' : 'Aktywność na czacie',
      });
      if (!result) return;
      if (modules.activity) levels.addDailyActivity(member.id, dayString(ts), { messages: 0, xp: result.gained });

      if (result.leveledUp) {
        await handleLevelUp({ runtime, guild: message.guild, member, result, fallbackChannel: message.channel });
      }
    } catch (error) {
      log.error('Błąd obsługi nowej wiadomości', error);
    }
  });

  on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    try {
      if (!newMessage.guild || newMessage.guildId !== guildId) return;
      if (newMessage.author?.bot) return;
      const before = oldMessage.partial ? null : oldMessage.content;
      const after = newMessage.content;
      if (before !== null && before === after) return;
      if (before === null && after === null) return;
      const author = newMessage.author || oldMessage.author;
      logs.log({
        type: 'message_edit',
        actorId: author?.id || null,
        actorTag: author?.username || null,
        targetId: author?.id || null,
        targetTag: author?.username || 'nieznany',
        channelId: newMessage.channelId,
        messageId: newMessage.id,
        summary: `Edytowano wiadomość ${author?.username || ''} na <#${newMessage.channelId}>`,
        details: {
          Przed: before === null ? '*(treść niedostępna — wiadomość spoza cache)*' : truncate(before || '*(pusta)*', 900),
          Po: truncate(after || '*(pusta — np. usunięto treść)*', 900),
        },
      });
    } catch (error) {
      log.warn('Błąd logowania edycji wiadomości', { error: error.message });
    }
  });

  on(Events.MessageDelete, async (message) => {
    try {
      if (!message.guildId || message.guildId !== guildId) return;
      if (logs.isSuppressed(message.id)) return;
      if (message.author?.bot) return;
      const author = message.author;
      logs.log({
        type: 'message_delete',
        actorId: null,
        actorTag: null,
        targetId: author?.id || null,
        targetTag: author?.username || 'nieznany',
        channelId: message.channelId,
        messageId: message.id,
        summary: `Usunięto wiadomość ${author?.username || 'nieznanego autora'} na kanale <#${message.channelId}>`,
        details: {
          Autor: author?.username || 'nieznany (wiadomość spoza cache)',
          Treść: message.content ? truncate(message.content, 900) : '*(treść niedostępna)*',
        },
      });
    } catch (error) {
      log.warn('Błąd logowania usunięcia wiadomości', { error: error.message });
    }
  });

  on(Events.MessageBulkDelete, async (messages, channel) => {
    try {
      if (!channel?.guildId || channel.guildId !== guildId) return;
      const relevant = [...messages.values()].filter((m) => !logs.isSuppressed(m.id) && !m.author?.bot);
      for (const m of messages.values()) logs.suppressMessage(m.id);
      if (relevant.length === 0) return;
      logs.log({
        type: 'message_delete',
        channelId: channel.id,
        summary: `Masowo usunięto ${relevant.length} wiadomości na kanale #${channel.name}`,
        details: { Kanał: `#${channel.name}`, Liczba: String(relevant.length) },
      });
    } catch (error) {
      log.warn('Błąd logowania masowego usuwania', { error: error.message });
    }
  });

  on(Events.VoiceStateUpdate, async (oldState, newState) => {
    await voiceTracker.onVoiceStateUpdate(oldState, newState);
  });

  on(Events.InviteCreate, async (invite) => {
    if ((invite.guild?.id || guildId) !== guildId) return;
    invites.handleInviteCreate(invite);
  });

  on(Events.InviteDelete, async (invite) => {
    if ((invite.guild?.id || guildId) !== guildId) return;
    invites.handleInviteDelete(invite);
  });

  on(Events.GuildBanAdd, async (ban) => {
    if (ban.guild.id !== guildId) return;
    const recent = store.get(
      "SELECT id FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'ban' AND created_at > ? ORDER BY id DESC LIMIT 1",
      guildId,
      ban.user.id,
      Date.now() - 15000,
    );
    if (recent) return;
    logs.log({
      type: 'moderation',
      targetId: ban.user.id,
      targetTag: ban.user.username,
      summary: `Ban nadany poza botem: ${ban.user.username}`,
      details: { Kara: 'Ban', Źródło: 'Discord — poza botem i panelem' },
    });
  });

  on(Events.GuildBanRemove, async (ban) => {
    if (ban.guild.id !== guildId) return;
    const recent = store.get(
      "SELECT id FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'ban' AND status = 'revoked' AND revoked_at > ? ORDER BY id DESC LIMIT 1",
      guildId,
      ban.user.id,
      Date.now() - 15000,
    );
    if (recent) return;
    logs.log({
      type: 'punishment_revoke',
      targetId: ban.user.id,
      targetTag: ban.user.username,
      summary: `Unban wykonany poza botem: ${ban.user.username}`,
      details: { Kara: 'Unban', Źródło: 'Discord — poza botem i panelem' },
    });
  });

  // Zmiany konfiguracji serwera — log tylko rzeczywistych berbeda.
  on(Events.GuildUpdate, async (oldGuild, newGuild) => {
    if (newGuild.id !== guildId) return;
    const changes = [];
    for (const key of ['name', 'ownerId', 'verificationLevel', 'preferredLocale', 'afkChannelId', 'systemChannelId', 'icon']) {
      if (String(oldGuild[key] ?? '') !== String(newGuild[key] ?? '')) changes.push(`${key}: ${String(oldGuild[key] ?? '—')} → ${String(newGuild[key] ?? '—')}`);
    }
    if (changes.length === 0) return;
    logs.log({ type: 'server_change', summary: `Zmiana ustawień serwera: ${changes.join('; ').slice(0, 400)}`, details: { Zmiany: changes.join('; ').slice(0, 900) } });
  });

  on(Events.ChannelCreate, async (channel) => {
    if (channel.guildId !== guildId) return;
    logs.log({ type: 'server_change', channelId: channel.id, summary: `Utworzono kanał #${channel.name}`, details: { Kanał: `#${channel.name}` } });
  });
  on(Events.ChannelDelete, async (channel) => {
    if (channel.guildId !== guildId) return;
    logs.log({ type: 'server_change', channelId: channel.id, summary: `Usunięto kanał #${channel.name}`, details: { Kanał: `#${channel.name}` } });
  });
  on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
    if (newChannel.guildId !== guildId) return;
    const diff = [];
    for (const key of ['name', 'topic', 'nsfw', 'rateLimitPerUser', 'parentId', 'position']) {
      if (String(oldChannel[key] ?? '') !== String(newChannel[key] ?? '')) diff.push(`${key}: ${String(oldChannel[key] ?? '—')} → ${String(newChannel[key] ?? '—')}`);
    }
    if (diff.length === 0) return;
    logs.log({ type: 'server_change', channelId: newChannel.id, summary: `Zmieniono kanał #${newChannel.name}: ${diff.join('; ').slice(0, 400)}`, details: { Kanał: `#${newChannel.name}`, Zmiany: diff.join('; ').slice(0, 900) } });
  });

  on(Events.RoleCreate, async (role) => {
    if (role.guild.id !== guildId) return;
    logs.log({ type: 'server_change', summary: `Utworzono rolę @${role.name}`, details: { Rola: role.name } });
  });
  on(Events.RoleDelete, async (role) => {
    if (role.guild.id !== guildId) return;
    logs.log({ type: 'server_change', summary: `Usunięto rolę @${role.name}`, details: { Rola: role.name } });
  });
  on(Events.RoleUpdate, async (oldRole, newRole) => {
    if (newRole.guild.id !== guildId) return;
    const diff = [];
    if (oldRole.name !== newRole.name) diff.push(`nazwa: ${oldRole.name} → ${newRole.name}`);
    if (oldRole.hexColor !== newRole.hexColor) diff.push(`kolor: ${oldRole.hexColor} → ${newRole.hexColor}`);
    if (oldRole.position !== newRole.position) diff.push(`pozycja: ${oldRole.position} → ${newRole.position}`);
    if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) diff.push('uprawnienia');
    if (diff.length === 0) return;
    logs.log({ type: 'server_change', summary: `Zmieniono rolę @${newRole.name}: ${diff.join('; ')}`, details: { Rola: newRole.name, Zmiany: diff.join('; ') } });
  });

  on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        await commandHandler.handle(interaction);
      } else if (interaction.isButton() && interaction.customId?.startsWith('embed_role:')) {
        await runtime.embeds.handleRoleButton(interaction);
      } else if (interaction.isButton() && interaction.customId?.startsWith('lb:')) {
        await handleLeaderboardButton(interaction, runtime);
      }
    } catch (error) {
      log.error('Błąd obsługi interakcji', error);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: 'Wystąpił błąd. Spróbuj ponownie.', ephemeral: true }).catch(() => {});
      }
    }
  });

  on(Events.Error, async (error) => log.error('Błąd klienta Discord', error));
  on(Events.Warn, async (message) => log.warn(`Ostrzeżenie klienta Discord: ${message}`));
  on(Events.ShardDisconnect, async (event, id) => log.warn('Rozłączono z Gateway — bot spróbuje się połączyć ponownie', { shard: id, code: event?.code }));
  on(Events.ShardReconnect, async (event, id) => log.info('Ponowne łączenie z Gateway', { shard: id }));
  on(Events.ShardResume, async (id, replayed) => log.info('Wznowiono sesję Gateway', { shard: id, replayed }));
  on(Events.ShardError, async (error, id) => log.error('Błąd sharda Gateway', { shard: id, error: error.message }));
  on(Events.Invalidated, async () => log.error('Sesja bota została unieważniona — wymagane ponowne zalogowanie'));

  void config;
  void DAY_MS;
}
