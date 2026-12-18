import { PermissionFlagsBits } from 'discord.js';
import { discordPermissionsBitfield, normalizeDiscordPermissions } from '../lib/discordRoles.js';
import { HttpError, cleanText, hexToInt, isValidHexColor, isSnowflake } from '../lib/util.js';

function assertManageRoles(guild) {
  if (!guild) throw new HttpError(503, 'Bot nie jest połączony z serwerem Discord.');
  const me = guild.members?.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new HttpError(403, 'Bot nie ma uprawnienia „Zarządzanie rolami” na Discordzie.');
  }
  return me;
}

function sanitizeRoleInput(input, { requireName = false } = {}) {
  const body = input || {};
  const out = {};
  if (requireName || 'name' in body) {
    const name = cleanText(body.name, 100);
    if (name.length < 1) throw new HttpError(400, 'Podaj nazwę roli.');
    out.name = name;
  }
  if (requireName || 'color' in body) {
    const color = String(body.color || '').trim().toUpperCase();
    if (!isValidHexColor(color)) throw new HttpError(400, 'Kolor roli musi mieć format #RRGGBB.');
    out.color = hexToInt(color);
  }
  if (requireName || 'hoist' in body) out.hoist = Boolean(body.hoist);
  if (requireName || 'mentionable' in body) out.mentionable = Boolean(body.mentionable);
  if (requireName || 'permissions' in body) {
    const keys = normalizeDiscordPermissions(body.permissions);
    out.permissions = BigInt(discordPermissionsBitfield(keys));
    out.permissionKeys = keys;
  }
  return out;
}

function rolePayload(role, me) {
  return {
    id: role.id,
    name: role.name,
    color: role.hexColor,
    position: role.position,
    managed: Boolean(role.managed),
    assignable: Boolean(me && !role.managed && me.roles.highest.position > role.position),
    hoist: Boolean(role.hoist),
    mentionable: Boolean(role.mentionable),
    permissions: role.permissions?.bitfield ? role.permissions.bitfield.toString() : '0',
  };
}

export async function createDiscordRole({ guild, input, actorTag = 'Panel' }) {
  const me = assertManageRoles(guild);
  const data = sanitizeRoleInput(input, { requireName: true });
  let role;
  try {
    role = await guild.roles.create({
      name: data.name,
      color: data.color,
      hoist: data.hoist,
      mentionable: data.mentionable,
      permissions: data.permissions,
      reason: `Nowa rola z panelu • ${actorTag}`,
    });
  } catch (error) {
    throw new HttpError(400, `Discord odrzucił utworzenie roli: ${error?.message || 'nieznany błąd'}.`);
  }
  return { role: rolePayload(role, me) };
}

export async function updateDiscordRole({ guild, roleId, input, actorTag = 'Panel' }) {
  if (!isSnowflake(String(roleId || ''))) throw new HttpError(400, 'Nieprawidłowe ID roli.');
  const me = assertManageRoles(guild);
  const role = guild.roles.cache.get(String(roleId)) || (await guild.roles.fetch(String(roleId)).catch(() => null));
  if (!role) throw new HttpError(404, 'Rola nie istnieje na serwerze.');
  if (role.managed) throw new HttpError(400, 'Tej roli zarządza integracja lub bot — nie można jej edytować z panelu.');
  if (role.id === guild.id) throw new HttpError(400, 'Nie można edytować roli @everyone.');
  if (me.roles.highest.position <= role.position) {
    throw new HttpError(403, `Rola „${role.name}” jest wyżej lub na tym samym poziomie co najwyższa rola bota. Przenieś rolę bota wyżej.`);
  }
  const data = sanitizeRoleInput(input, { requireName: false });
  try {
    await role.edit({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.color !== undefined ? { color: data.color } : {}),
      ...(data.hoist !== undefined ? { hoist: data.hoist } : {}),
      ...(data.mentionable !== undefined ? { mentionable: data.mentionable } : {}),
      ...(data.permissions !== undefined ? { permissions: data.permissions } : {}),
      reason: `Edycja roli z panelu • ${actorTag}`,
    });
  } catch (error) {
    throw new HttpError(400, `Discord odrzucił edycję roli: ${error?.message || 'nieznany błąd'}.`);
  }
  return { role: rolePayload(role, me) };
}
