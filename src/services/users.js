import { avatarUrl, parseJson } from '../lib/util.js';

export function memberToUserData(member) {
  const user = member.user;
  const roles = member.roles?.cache
    ? [...member.roles.cache.keys()].filter((id) => id !== member.guild?.id)
    : Array.isArray(member.roles)
      ? member.roles.filter((id) => id !== member.guild_id)
      : [];
  return {
    userId: user.id,
    username: user.username || '',
    globalName: user.globalName || null,
    displayName: member.displayName || user.globalName || user.username || user.id,
    avatar: user.avatar || null,
    bot: user.bot ? 1 : 0,
    accountCreatedAt: user.createdTimestamp || null,
    joinedAt: member.joinedTimestamp || null,
    roles,
  };
}

export function upsertMember(store, guildId, data, { inGuild = true } = {}) {
  const ts = Date.now();
  store.run(
    `INSERT INTO users (guild_id, user_id, username, global_name, display_name, avatar, bot, account_created_at, joined_at, in_guild, left_at, roles, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
     ON CONFLICT(guild_id, user_id) DO UPDATE SET
       username = excluded.username,
       global_name = excluded.global_name,
       display_name = excluded.display_name,
       avatar = excluded.avatar,
       bot = excluded.bot,
       account_created_at = COALESCE(excluded.account_created_at, users.account_created_at),
       joined_at = COALESCE(excluded.joined_at, users.joined_at),
       in_guild = excluded.in_guild,
       left_at = CASE WHEN excluded.in_guild = 1 THEN NULL ELSE users.left_at END,
       roles = excluded.roles,
       updated_at = excluded.updated_at`,
    guildId,
    data.userId,
    data.username,
    data.globalName,
    data.displayName,
    data.avatar,
    data.bot ? 1 : 0,
    data.accountCreatedAt,
    data.joinedAt,
    inGuild ? 1 : 0,
    JSON.stringify(data.roles || []),
    ts,
    ts,
  );
  return getUser(store, guildId, data.userId);
}

export function syncMembers(store, guildId, memberDataList, { full = true } = {}) {
  const ts = Date.now();
  store.transaction(() => {
    const ids = new Set();
    for (const data of memberDataList) {
      ids.add(data.userId);
      upsertMember(store, guildId, data, { inGuild: true });
    }
    if (full) {
      const rows = store.all('SELECT user_id FROM users WHERE guild_id = ? AND in_guild = 1', guildId);
      for (const row of rows) {
        if (!ids.has(row.user_id)) {
          store.run('UPDATE users SET in_guild = 0, left_at = COALESCE(left_at, ?), updated_at = ? WHERE guild_id = ? AND user_id = ?', ts, ts, guildId, row.user_id);
        }
      }
    }
  });
}

export function markMemberLeft(store, guildId, userId) {
  const ts = Date.now();
  store.run(
    'UPDATE users SET in_guild = 0, left_at = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?',
    ts,
    ts,
    guildId,
    userId,
  );
  store.run(
    'UPDATE invite_joins SET is_active = 0, left_at = ? WHERE guild_id = ? AND user_id = ? AND is_active = 1',
    ts,
    guildId,
    userId,
  );
}

export function getUser(store, guildId, userId) {
  const row = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
  return row ? decorateUser(row) : null;
}

export function decorateUser(row) {
  return {
    ...row,
    roles: parseJson(row.roles, []),
    avatarUrl: avatarUrl(row.user_id, row.avatar),
  };
}

export function userTag(userId, tag) {
  return tag ? `${tag} (${userId})` : String(userId);
}

export function displayNameOf(row) {
  return row?.display_name || row?.global_name || row?.username || row?.user_id || 'Nieznany użytkownik';
}
