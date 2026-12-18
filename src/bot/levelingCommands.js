import { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { createLogger } from '../logger.js';
import { avatarUrl, truncate } from '../lib/util.js';
import { getUser, memberToUserData, upsertMember } from '../services/users.js';
import { makeLevelCard } from '../services/levelingNotify.js';

const log = createLogger('leveling-cmd');
export const LEADERBOARD_PAGE_SIZE = 10;

export const LEADERBOARD_CATEGORIES = {
  level: { label: 'Najwyższy poziom', emoji: '🏆', value: (u) => `Poziom ${u.level}` },
  xp: { label: 'Najwięcej XP', emoji: '⭐', value: (u) => `${u.xp} XP` },
  messages: { label: 'Najwięcej wiadomości', emoji: '💬', value: (u) => `${u.message_count} wiad.` },
  voiceTime: { label: 'Najwięcej czasu na VC', emoji: '🎧', value: (u) => formatVoice(u.voice_seconds) },
  voiceXp: { label: 'Najwięcej XP z VC', emoji: '🎙️', value: (u) => `${u.voice_xp} XP` },
  messageXp: { label: 'Najwięcej XP z czatu', emoji: '✍️', value: (u) => `${u.message_xp} XP` },
};

export function formatVoice(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} godz. ${m} min`;
  return `${m} min`;
}

export async function handleRankCommand(interaction, runtime) {
  const { store, guildId, levels, settings } = runtime;
  const targetUser = interaction.options.getUser('user') || interaction.user;
  const guild = interaction.guild;
  let member = interaction.options.getMember('user') || (await guild.members.fetch(targetUser.id).catch(() => null));
  if (!member) {
    await interaction.editReply({ content: 'Nie znaleziono tego użytkownika na serwerze.' });
    return;
  }
  try {
    if (!getUser(store, guildId, targetUser.id)) upsertMember(store, guildId, memberToUserData(member));
  } catch (error) {
    log.warn('Nie udało się zapisać użytkownika do karty', { error: error.message });
  }
  const row = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, targetUser.id);
  if (!row) {
    await interaction.editReply({ content: 'Brak danych levelingu dla tego użytkownika.' });
    return;
  }
  if (Number(row.level) < 1) {
    store.run('UPDATE users SET level = ? WHERE guild_id = ? AND user_id = ?', levels.levelForXp(row.xp), guildId, row.user_id);
    row.level = levels.levelForXp(row.xp);
  }
  const lvl = settings.get('leveling');
  const rank = levels.levelRank(row.level);
  const rankNumber = levels.getUserRank(row.user_id);
  const progress = levels.progressFor(row.xp, row.level);
  let attachment = null;
  let embed = new EmbedBuilder().setColor(rank.color || '#F5B642').setTitle(`${row.display_name || row.username || targetUser.username} • /rank`);
  try {
    const userRow = { ...row, display_name: row.display_name || member.displayName || targetUser.username, avatar: row.avatar || targetUser.avatar };
    const card = await makeLevelCard(runtime, userRow);
    attachment = new AttachmentBuilder(card, { name: 'rank.png' });
    embed.setImage('attachment://rank.png');
  } catch (error) {
    log.warn('Nie udało się wygenerować karty /rank', { error: error.message });
  }
  embed.addFields(
    { name: 'Poziom', value: `${row.level} • ${rank?.icon || ''} ${rank?.name || '—'}`, inline: true },
    { name: 'Łączne XP', value: `${row.xp} XP`, inline: true },
    { name: 'Pozycja', value: rankNumber ? `#${rankNumber}` : '—', inline: true },
    { name: 'Postęp', value: progress.maxLevel ? 'Maksymalny poziom' : `${progress.intoLevel} / ${Math.max(1, progress.nextLevelXp - progress.currentLevelXp)} XP (${progress.percent}%) do poziomu ${row.level + 1}`, inline: false },
    { name: 'Wiadomości', value: String(row.message_count || 0), inline: true },
    { name: 'Czas na VC', value: formatVoice(row.voice_seconds), inline: true },
    { name: 'XP z czatu / VC', value: `${row.message_xp || 0} / ${row.voice_xp || 0}`, inline: true },
  );
  embed.setFooter({ text: `STREFA ROCKSTAR • ${lvl.xpEnabled === false ? 'XP czatu wyłączone' : 'System levelingu'}` });
  const payload = { embeds: [embed] };
  if (attachment) payload.files = [attachment];
  await interaction.editReply(payload);
}

function buildLeaderboardPayload(runtime, categoryKey, page) {
  const { store, guildId, levels } = runtime;
  const cat = LEADERBOARD_CATEGORIES[categoryKey] || LEADERBOARD_CATEGORIES.level;
  const order = {
    level: 'x.level DESC, x.xp DESC, x.user_id ASC',
    xp: 'x.xp DESC, x.user_id ASC',
    messages: 'x.message_count DESC, x.xp DESC, x.user_id ASC',
    voiceTime: 'x.voice_seconds DESC, x.xp DESC, x.user_id ASC',
    voiceXp: 'x.voice_xp DESC, x.xp DESC, x.user_id ASC',
    messageXp: 'x.message_xp DESC, x.xp DESC, x.user_id ASC',
  }[categoryKey] || 'x.xp DESC, x.user_id ASC';
  const total = store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0', guildId).count;
  const totalPages = Math.max(1, Math.ceil(total / LEADERBOARD_PAGE_SIZE));
  const current = Math.min(Math.max(1, page), totalPages);
  const offset = (current - 1) * LEADERBOARD_PAGE_SIZE;
  const rows = store.all(
    `SELECT * FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 ORDER BY ${order.replaceAll('x.', '')} LIMIT ? OFFSET ?`,
    guildId,
    LEADERBOARD_PAGE_SIZE,
    offset,
  );
  const lines = rows.map((u, i) => {
    const pos = offset + i + 1;
    const medal = pos === 1 ? '🥇' : pos === 2 ? '🥈' : pos === 3 ? '🥉' : `**#${pos}**`;
    const rank = levels.levelRank(u.level);
    const name = u.display_name || u.global_name || u.username || u.user_id;
    return `${medal} <@${u.user_id}> — **${cat.value(u)}**\n${rank?.icon || '⭐'} ${rank?.name || 'Poziom ' + u.level} • poziom ${u.level}`;
  });
  const embed = new EmbedBuilder()
    .setColor('#F5B642')
    .setTitle(`${cat.emoji} STREFA ROCKSTAR • ${cat.label}`)
    .setDescription(lines.length ? truncate(lines.join('\n\n'), 3900) : 'Brak graczy w rankingu. Napisz coś na czacie albo wejdź na kanał głosowy!')
    .setFooter({ text: `Strona ${current}/${totalPages} • ${total} graczy • /leaderboard` });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`lb:${categoryKey}:${current - 1}`).setLabel('◀ Poprzednia').setStyle(ButtonStyle.Secondary).setDisabled(current <= 1),
    new ButtonBuilder().setCustomId(`lb:${categoryKey}:${current + 1}`).setLabel('Następna ▶').setStyle(ButtonStyle.Secondary).setDisabled(current >= totalPages),
  );
  return { embeds: [embed], components: [row] };
}

export async function handleLeaderboardCommand(interaction, runtime, categoryKey = 'level', page = 1) {
  const payload = buildLeaderboardPayload(runtime, categoryKey, page);
  await interaction.editReply(payload);
}

export async function handleLeaderboardButton(interaction, runtime) {
  const parts = String(interaction.customId || '').split(':');
  const category = parts[1] || 'level';
  const page = Number.parseInt(parts[2], 10) || 1;
  const payload = buildLeaderboardPayload(runtime, category, page);
  await interaction.update(payload).catch(() => {});
}

export { avatarUrl };
