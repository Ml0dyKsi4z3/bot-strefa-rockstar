import { AttachmentBuilder } from 'discord.js';
import { createLogger } from '../logger.js';
import { truncate } from '../lib/util.js';
import { generateLevelCard } from './levelCard.js';
import { syncUserRankRoles } from './rankRoles.js';

const log = createLogger('leveling');

function fillTemplate(template, vars) {
  let text = String(template || '');
  for (const [key, value] of Object.entries(vars)) text = text.replaceAll(`{${key}}`, String(value ?? ''));
  return text;
}

export function levelCardData(runtime, userId) {
  const { store, guildId, levels } = runtime;
  const row = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
  if (!row) return null;
  const leveling = runtime.settings.get('leveling');
  const progress = levels.constructor && row.level ? null : null;
  const { xpProgress } = runtime._levelFns || {};
  void progress;
  void xpProgress;
  const rank = levels.levelRank(row.level);
  const rankNumber = levels.getUserRank(userId);
  return { row, rank, rankNumber, leveling };
}

export async function makeLevelCard(runtime, userRow) {
  const { levels, guildId, store } = runtime;
  const leveling = runtime.settings.get('leveling');
  const rank = levels.levelRank(userRow.level);
  const rankNumber = levels.getUserRank(userRow.user_id);
  const total = store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0', guildId)?.count || null;
  const progress = levels.progressFor ? levels.progressFor(userRow.xp, userRow.level) : null;
  const avatarUrl = userRow.avatar_url || userRow.avatarUrl || (userRow.user_id ? `https://cdn.discordapp.com/avatars/${userRow.user_id}/${userRow.avatar || '0'}.png?size=256` : null);
  void leveling;
  return generateLevelCard({
    user: {
      displayName: userRow.display_name || userRow.username || userRow.user_id,
      avatarUrl: userRow.avatar ? avatarUrl : null,
      level: userRow.level,
      xp: userRow.xp,
      message_count: userRow.message_count,
      voice_seconds: userRow.voice_seconds,
      message_xp: userRow.message_xp,
      voice_xp: userRow.voice_xp,
    },
    rankNumber,
    rank,
    progress,
    leaderboardTotal: total,
  });
}

/** Wysyła powiadomienie o awansie (kanał, opcjonalna karta, opcjonalny DM). Jeden komunikat na zdarzenie. */
export async function announceLevelUp({ runtime, guild, member, result, fallbackChannel }) {
  const { settings, store, levels, guildId } = runtime;
  const lvl = settings.get('leveling');
  const rank = result.rank || levels.levelRank(result.level);
  const nextXp = levels.xpForLevel(result.level + 1);
  const vars = {
    mention: `<@${member.id}>`,
    username: member.displayName || member.user?.username || member.id,
    level: result.level,
    rank: rank?.name || `Poziom ${result.level}`,
    rankIcon: rank?.icon || '',
    xp: result.xp,
    nextXp,
    server: guild?.name || 'STREFA ROCKSTAR',
    levelsGained: result.levelsGained || 1,
  };

  let cardBuffer = null;
  if (lvl.announceCard) {
    try {
      const row = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, member.id);
      if (row) cardBuffer = await makeLevelCard(runtime, row);
    } catch (error) {
      log.warn('Nie udało się wygenerować karty awansu', { error: error.message });
    }
  }

  if (lvl.announce) {
    let channel = fallbackChannel || null;
    if (lvl.announceChannelId) channel = (await guild.channels.fetch(lvl.announceChannelId).catch(() => null)) || channel;
    if (channel && typeof channel.send === 'function') {
      try {
        const content = truncate(fillTemplate(lvl.announceTemplate, vars), 1900);
        const payload = { content, allowedMentions: { users: [member.id], parse: [] } };
        if (cardBuffer) {
          const attachment = new AttachmentBuilder(cardBuffer, { name: 'rank.png' });
          payload.files = [attachment];
        }
        await channel.send(payload);
      } catch (error) {
        log.warn('Nie udało się ogłosić awansu', { error: error.message });
      }
    }
  }

  if (lvl.dmEnabled) {
    try {
      const content = truncate(fillTemplate(lvl.dmTemplate, vars), 1900);
      const payload = { content };
      if (cardBuffer) payload.files = [new AttachmentBuilder(cardBuffer, { name: 'rank.png' })];
      await member.send(payload);
    } catch {
      // Użytkownik ma wyłączone DM — ignorujemy.
    }
  }
}

/** Po awansie: nadaje role Discord przypisane do poziomów. */
export async function handleLevelUp({ runtime, guild, member, result, fallbackChannel }) {
  if (!guild || !member) return;
  try {
    const roles = await syncUserRankRoles({ guild, store: runtime.store, settings: runtime.settings, levels: runtime.levels, guildId: runtime.guildId, userId: member.id, logger: log });
    if (roles.added?.length || roles.removed?.length) log.info('Zaktualizowano rangi Discord po awansie', { user: member.user?.username, level: result.level, added: roles.added, removed: roles.removed });
  } catch (error) {
    log.warn('Nie udało się zsynchronizować rang po awansie', { error: error.message });
  }
  await announceLevelUp({ runtime, guild, member, result, fallbackChannel });
}

/** Sprawdza eventy XP: przełącza statusy, wysyła komunikaty o starcie/zakończeniu. */
export async function sweepXpEvents(runtime) {
  const { store, guildId, settings, client } = runtime;
  const now = Date.now();
  try {
    runtime.levels.sweepEvents(now);
  } catch (error) {
    log.warn('Błąd aktualizacji statusów eventów', { error: error.message });
    return;
  }
  const guild = client.guilds?.cache?.get(guildId);
  if (!guild) return;
  const lvl = settings.get('leveling', { fresh: true });

  // Zakończone eventy — opcjonalna wiadomość na Discordzie (jeden raz).
  const due = store.all("SELECT * FROM xp_events WHERE guild_id = ? AND status = 'ended' AND announce_end = 1 AND end_announced = 0", guildId);
  for (const event of due) {
    const claimed = Number(store.run('UPDATE xp_events SET end_announced = 1, updated_at = ? WHERE id = ? AND end_announced = 0', Date.now(), event.id)?.changes || 0);
    if (!claimed) continue;
    if (!lvl.eventEndAnnounce) continue;
    const channelId = event.announce_channel_id || lvl.eventAnnounceChannelId || lvl.announceChannelId;
    if (!channelId) continue;
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || typeof channel.send !== 'function') continue;
    const sourceLabel = event.sources === 'messages' ? 'XP za wiadomości' : event.sources === 'voice' ? 'XP za kanały głosowe' : 'XP za wiadomości i kanały głosowe';
    const mult = Number(event.multiplier) === Math.round(Number(event.multiplier)) ? String(Math.round(Number(event.multiplier))) : String(event.multiplier);
    await channel
      .send({ content: truncate(`🏁 Event **${event.name}** (${mult}x) dobiegł końca. ${sourceLabel} wraca do standardowego naliczania.`, 1900), allowedMentions: { parse: [] } })
      .catch((error) => log.warn('Nie udało się ogłosić końca eventu', { error: error.message }));
  }
  void now;
}
