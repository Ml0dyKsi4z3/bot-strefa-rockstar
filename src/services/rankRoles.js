import { PermissionFlagsBits } from 'discord.js';
import { RANK_PRESETS } from '../lib/defaults.js';
import { HttpError, hexToInt, isSnowflake } from '../lib/util.js';

export async function syncUserRankRoles({ guild, store, settings, levels, guildId, userId, logger = null }) {
  if (!guild) return { added: [], removed: [], skipped: [] };
  const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  if (!member) return { added: [], removed: [], skipped: ['Użytkownik nie jest członkiem serwera.'] };
  const user = store.get('SELECT xp FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
  if (!user) return { added: [], removed: [], skipped: [] };
  const leveling = settings.get('leveling', { fresh: true });
  const ranks = levels.listRanks().filter((rank) => rank.role_id);
  const levelRanks = (levels.listLevelRanks ? levels.listLevelRanks() : []).filter((rank) => rank.role_id);
  if (ranks.length === 0 && levelRanks.length === 0) return { added: [], removed: [], skipped: [] };
  const desired = new Set([
    ...levels.desiredRankRoleIds(user.xp, leveling.stackRewards),
    ...(levels.levelRoleIdsForXp ? levels.levelRoleIdsForXp(user.xp) : []),
  ]);
  const allRankRoleIds = new Set([...ranks.map((rank) => rank.role_id), ...levelRanks.map((rank) => rank.role_id)]);
  const me = guild.members.me;
  const added = [];
  const removed = [];
  const skipped = [];

  for (const roleId of desired) {
    if (member.roles.cache.has(roleId)) continue;
    const role = guild.roles.cache.get(roleId);
    if (!role) {
      skipped.push(`Rola ${roleId} nie istnieje.`);
      continue;
    }
    if (!me || me.roles.highest.position <= role.position) {
      skipped.push(`Rola ${role.name} jest wyżej niż rola bota.`);
      continue;
    }
    try {
      await member.roles.add(role, 'Ranga za XP (California Records)');
      added.push(role.name);
    } catch (error) {
      skipped.push(`${role.name}: ${error.message}`);
      if (logger) logger.warn('Nie udało się nadać rangi', { role: role.name, user: userId, error: error.message });
    }
  }

  for (const roleId of allRankRoleIds) {
    if (desired.has(roleId)) continue;
    if (!member.roles.cache.has(roleId)) continue;
    const role = guild.roles.cache.get(roleId);
    if (!role) continue;
    if (!me || me.roles.highest.position <= role.position) {
      skipped.push(`Rola ${role.name} jest wyżej niż rola bota (nie można jej odebrać).`);
      continue;
    }
    try {
      await member.roles.remove(role, 'Aktualizacja rang za XP (California Records)');
      removed.push(role.name);
    } catch (error) {
      skipped.push(`${role.name}: ${error.message}`);
      if (logger) logger.warn('Nie udało się odebrać rangi', { role: role.name, user: userId, error: error.message });
    }
  }

  return { added, removed, skipped };
}

export async function applyRanksPreset({ guild, store, guildId, presetId, actorTag = 'Panel', createDiscordRoles = false }) {
  const preset = RANK_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new HttpError(404, 'Nie znaleziono presetu rang.');
  if (createDiscordRoles && !guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new HttpError(403, 'Bot nie ma uprawnienia „Zarządzanie rolami”, więc nie może utworzyć rang na Discordzie.');
  }
  const ts = Date.now();
  const errors = [];
  const createdRoles = [];
  const ranks = [];
  store.transaction(() => {
    store.run('DELETE FROM ranks WHERE guild_id = ?', guildId);
    preset.ranks.forEach((rank, index) => {
      const id = store.insert(
        `INSERT INTO ranks (guild_id, name, color, xp_required, sort_order, description, role_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        guildId,
        rank.name,
        rank.color,
        rank.xp_required,
        index + 1,
        rank.description || '',
        ts,
        ts,
      );
      ranks.push({ id, name: rank.name, color: rank.color, xp_required: rank.xp_required, sort_order: index + 1, description: rank.description || '', role_id: null });
    });
  });

  if (createDiscordRoles && guild) {
    for (const rank of ranks) {
      try {
        const role = await guild.roles.create({
          name: rank.name.slice(0, 100),
          color: hexToInt(rank.color),
          permissions: [],
          reason: `Preset rang „${preset.name}” • ${actorTag}`,
        });
        store.run('UPDATE ranks SET role_id = ?, updated_at = ? WHERE id = ?', role.id, Date.now(), rank.id);
        rank.role_id = role.id;
        createdRoles.push({ name: role.name, roleId: role.id });
      } catch (error) {
        errors.push(`${rank.name}: ${error.message}`);
      }
    }
  }
  return { preset: { id: preset.id, name: preset.name, description: preset.description, inspiration: preset.inspiration }, ranks, createdRoles, errors };
}

export async function syncRanksDiscord({ guild, store, guildId, actorTag = 'Panel', createMissing = true }) {
  if (!guild) throw new HttpError(503, 'Bot nie jest połączony z serwerem Discord.');
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new HttpError(403, 'Bot nie ma uprawnienia „Zarządzanie rolami”.');
  }
  const ranks = store.all('SELECT * FROM ranks WHERE guild_id = ? ORDER BY xp_required ASC, id ASC', guildId);
  const updated = [];
  const created = [];
  const errors = [];
  for (const rank of ranks) {
    let role = isSnowflake(rank.role_id || '') ? guild.roles.cache.get(rank.role_id) : null;
    try {
      if (role) {
        const desiredColor = hexToInt(rank.color);
        if (role.name !== rank.name || role.color !== desiredColor) {
          await role.edit({ name: rank.name.slice(0, 100), color: desiredColor, reason: `Synchronizacja rang • ${actorTag}` });
          updated.push(role.name);
        }
      } else if (createMissing) {
        role = await guild.roles.create({
          name: rank.name.slice(0, 100),
          color: hexToInt(rank.color),
          permissions: [],
          reason: `Synchronizacja rang • ${actorTag}`,
        });
        store.run('UPDATE ranks SET role_id = ?, updated_at = ? WHERE id = ?', role.id, Date.now(), rank.id);
        created.push(role.name);
      } else {
        errors.push(`${rank.name}: brak powiązanej roli Discord.`);
      }
    } catch (error) {
      errors.push(`${rank.name}: ${error.message}`);
    }
  }
  return { updated, created, errors };
}
