import { PermissionFlagsBits } from 'discord.js';
import {
  DAY_MS,
  HttpError,
  clamp,
  formatDuration,
  isSnowflake,
  parseJson,
  toInt,
  truncate,
} from '../lib/util.js';
import { DEFAULT_DM_TEMPLATE } from '../lib/defaults.js';
import { createCase, getCase } from './cases.js';
import { markMemberLeft } from './users.js';

const ACTION_LABELS = {
  warn: 'Ostrzeżenie',
  timeout: 'Timeout',
  kick: 'Kick',
  ban: 'Ban',
  unban: 'Unban',
  purge: 'Czyszczenie wiadomości',
  slowmode: 'Slowmode',
  lock: 'Blokada kanału',
  unlock: 'Odblokowanie kanału',
  roles_add: 'Nadanie ról',
  roles_remove: 'Odebranie ról',
  note: 'Notatka administracyjna',
  revoke: 'Uchylenie kary',
};

const SLASH_PERMISSIONS = {
  warn: PermissionFlagsBits.ModerateMembers,
  timeout: PermissionFlagsBits.ModerateMembers,
  untimeout: PermissionFlagsBits.ModerateMembers,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
  unban: PermissionFlagsBits.BanMembers,
  purge: PermissionFlagsBits.ManageMessages,
  slowmode: PermissionFlagsBits.ManageChannels,
  lock: PermissionFlagsBits.ManageChannels,
  unlock: PermissionFlagsBits.ManageChannels,
  roles_add: PermissionFlagsBits.ManageRoles,
  roles_remove: PermissionFlagsBits.ManageRoles,
  note: PermissionFlagsBits.ModerateMembers,
  revoke: PermissionFlagsBits.ModerateMembers,
};

function permName(flag) {
  return Object.entries(PermissionFlagsBits).find(([, value]) => value === flag)?.[0] || 'wymagane uprawnienie';
}

export class ModerationService {
  constructor({ client, store, settings, logs, guildId, config }) {
    this.client = client;
    this.store = store;
    this.settings = settings;
    this.logs = logs;
    this.guildId = guildId;
    this.config = config;
  }

  guild() {
    const guild = this.client?.guilds?.cache?.get(this.guildId);
    if (!guild) throw new HttpError(503, 'Bot nie jest połączony z serwerem Discord.');
    return guild;
  }

  guildOrNull() {
    return this.client?.guilds?.cache?.get(this.guildId) || null;
  }

  modConfig() {
    return this.settings.get('moderation', { fresh: true });
  }

  isSuperadmin(userId) {
    return this.config.discord.superadminIds.includes(String(userId));
  }

  hasAnyRole(member, roleIds) {
    if (!member || !roleIds?.length) return false;
    if (typeof member.roles?.cache?.has === 'function') return roleIds.some((id) => member.roles.cache.has(id));
    return false;
  }

  isPanelAdmin(member, userId) {
    if (this.isSuperadmin(userId)) return true;
    if (!member) return false;
    const guild = this.guild();
    if (member.id === guild.ownerId) return true;
    const cfg = this.modConfig();
    if (this.hasAnyRole(member, cfg.adminRoles)) return true;
    return member.permissions.has(PermissionFlagsBits.ManageGuild);
  }

  isModerator(member, userId) {
    if (!member) return this.isSuperadmin(userId);
    const cfg = this.modConfig();
    if (this.hasAnyRole(member, cfg.modRoles) || this.hasAnyRole(member, cfg.adminRoles)) return true;
    return member.permissions.has(PermissionFlagsBits.ModerateMembers);
  }

  async checkAccess(userId) {
    const guild = this.guildOrNull();
    if (!guild) return { allowed: false, unavailable: true, reason: 'Bot nie jest połączony z serwerem Discord.' };
    if (this.isSuperadmin(userId)) return { allowed: true, isSuperadmin: true, reason: 'superadmin' };
    if (userId === guild.ownerId) return { allowed: true, isSuperadmin: false, reason: 'owner' };
    const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
    if (!member) return { allowed: false, isSuperadmin: false, reason: 'Nie jesteś członkiem tego serwera.' };
    const allowed = this.isPanelAdmin(member, userId);
    return { allowed, isSuperadmin: false, reason: allowed ? 'admin_role' : 'Brak roli administracyjnej lub uprawnienia Zarządzanie serwerem.' };
  }

  async authorize(actor, action, actorMember) {
    if (!actor?.id) throw new HttpError(401, 'Brak danych wykonawcy.');
    const guild = this.guild();
    const member = actorMember || (await guild.members.fetch({ user: actor.id, force: true }).catch(() => null));
    if (actor.panel) {
      if (actor.panelAdmin) return { member, ownerEquivalent: true };
      if (this.isPanelAdmin(member, actor.id)) return { member, ownerEquivalent: this.isSuperadmin(actor.id) || member?.id === guild.ownerId };
      throw new HttpError(403, 'Nie masz uprawnień administratora panelu do tej akcji.');
    }
    const cfg = this.modConfig();
    const hasModRole = this.hasAnyRole(member, cfg.modRoles) || this.hasAnyRole(member, cfg.adminRoles);
    const required = SLASH_PERMISSIONS[action];
    if (!hasModRole && (!member || !required || !member.permissions.has(required))) {
      throw new HttpError(403, `Nie masz uprawnień do tej akcji (${permName(required)} lub rola moderatora).`);
    }
    return { member, ownerEquivalent: member?.id === guild.ownerId };
  }

  async fetchMember(userId) {
    const guild = this.guild();
    return guild.members.fetch({ user: userId, force: true }).catch(() => null);
  }

  async requireMember(userId) {
    const member = await this.fetchMember(userId);
    if (!member) throw new HttpError(404, 'Użytkownik nie jest członkiem tego serwera.');
    return member;
  }

  async assertTarget(guild, actor, actorMember, targetMember, { botMustExceed = true, allowSuperadminBypass = true } = {}) {
    const superadmin = this.isSuperadmin(actor.id);
    const actorIsOwner = actorMember?.id === guild.ownerId || superadmin || Boolean(actor.panelAdmin);
    if (targetMember) {
      if (targetMember.id === actor.id) throw new HttpError(400, 'Nie możesz wykonać tej akcji na sobie.');
      if (targetMember.id === guild.ownerId) throw new HttpError(403, 'Nie można ukarać właściciela serwera.');
      if (targetMember.id === this.client.user?.id) throw new HttpError(403, 'Nie można ukarać bota.');
      if (targetMember.user?.bot) throw new HttpError(403, 'Nie można karać innych botów.');
      if (!actorIsOwner) {
        if (!actorMember) throw new HttpError(403, 'Nie można potwierdzić Twojej pozycji na serwerze.');
        if (actorMember.roles.highest.position <= targetMember.roles.highest.position) {
          throw new HttpError(403, 'Nie możesz działać na osobie z równą lub wyższą rolą.');
        }
      }
    }
    if (botMustExceed) {
      const me = guild.members.me;
      if (!me) throw new HttpError(503, 'Nie można pobrać roli bota na serwerze.');
      if (targetMember && me.roles.highest.position <= targetMember.roles.highest.position) {
        throw new HttpError(403, 'Rola bota jest zbyt nisko w hierarchii, aby wykonać tę akcję na tym użytkowniku.');
      }
    }
    void allowSuperadminBypass;
  }

  requireBotPermission(guild, flag, channel = null) {
    const me = guild.members.me;
    const perms = channel ? channel.permissionsFor(me) : me?.permissions;
    if (!perms || !perms.has(flag)) {
      throw new HttpError(403, `Bot nie ma wymaganego uprawnienia: ${permName(flag)}${channel ? ` na kanale #${channel.name}` : ''}.`);
    }
  }

  actorTag(actor, member) {
    return actor.tag || member?.user?.username || String(actor.id);
  }

  tagOfMember(member) {
    return member?.user?.username || member?.user?.tag || member?.id || 'nieznany';
  }

  async sendDM(user, actionLabel, reason, durationText, guild) {
    const cfg = this.modConfig();
    if (!cfg.dmOnPunishment || !user) return false;
    try {
      const text = DEFAULT_DM_TEMPLATE
        .replaceAll('{action}', actionLabel)
        .replaceAll('{reason}', reason || 'nie podano powodu')
        .replaceAll('{duration}', durationText)
        .replaceAll('{server}', guild.name);
      await user.send({ content: truncate(text, 1900) });
      return true;
    } catch {
      return false;
    }
  }

  safeReason(action, actorTag, reason) {
    return truncate(`${ACTION_LABELS[action] || action} | ${actorTag}${reason ? ` | ${reason}` : ''}`, 480);
  }

  logModeration({ action, actor, actorTag, targetId, targetTag, summary, details, channelId = null, type = 'moderation' }) {
    return this.logs.log({
      type,
      actorId: actor.id,
      actorTag,
      targetId,
      targetTag,
      channelId,
      summary,
      details,
    });
  }

  async executeAction(action, payload = {}, actor = {}) {
    if (!this.settings.get('bot').modules.moderation) {
      throw new HttpError(403, 'Moduł moderacji jest wyłączony w konfiguracji bota.');
    }
    const guild = this.guild();
    const actorMember = actor.member || (isSnowflake(String(actor.id)) ? await this.fetchMember(actor.id) : null);
    const { ownerEquivalent } = await this.authorize(actor, action, actorMember);
    const cfg = this.modConfig();
    const aTag = this.actorTag(actor, actorMember);

    switch (action) {
      case 'warn':
        return this.warn({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent });
      case 'timeout':
        return this.timeout({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent });
      case 'untimeout':
        return this.untimeout({ guild, actor, actorMember, aTag, payload, ownerEquivalent });
      case 'kick':
        return this.kick({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent });
      case 'ban':
        return this.ban({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent });
      case 'unban':
        return this.unban({ guild, actor, aTag, payload });
      case 'note':
        return this.addNote({ guild, actor, aTag, payload });
      case 'roles':
        return this.changeRoles({ guild, actor, actorMember, aTag, payload, ownerEquivalent });
      case 'purge':
        return this.purge({ guild, actor, aTag, payload });
      case 'slowmode':
        return this.slowmode({ guild, actor, aTag, payload });
      case 'lock':
      case 'unlock':
        return this.lock({ guild, actor, aTag, payload, locked: action === 'lock' });
      case 'revoke':
        return this.revokeCase({ guild, actor, actorMember, aTag, payload, ownerEquivalent });
      default:
        throw new HttpError(400, 'Nieznany rodzaj akcji moderacyjnej.');
    }
  }

  async warn({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const reason = truncate(String(payload.reason || '').trim(), 500);
    if (!reason) throw new HttpError(400, 'Powód ostrzeżenia jest wymagany.');
    const target = await this.requireMember(userId);
    await this.assertTarget(guild, actor, actorMember, target);
    void ownerEquivalent;
    const dmSent = await this.sendDM(target.user, ACTION_LABELS.warn, reason, 'Ostrzeżenie pozostaje w historii konta', guild);
    const expiresAt = cfg.warnExpiryDays > 0 ? Date.now() + cfg.warnExpiryDays * DAY_MS : null;
    const item = createCase(this.store, this.guildId, {
      type: 'warn',
      userId,
      userTag: this.tagOfMember(target),
      moderatorId: actor.id,
      moderatorTag: aTag,
      reason,
      status: 'active',
      expiresAt,
      metadata: { dmSent },
      source: actor.panel ? 'panel' : 'discord',
    });
    this.logModeration({
      action: 'warn',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: this.tagOfMember(target),
      summary: `Ostrzeżenie dla ${this.tagOfMember(target)} • ${item.case_number} • ${reason}`,
      details: { Sprawa: item.case_number, Kara: 'Ostrzeżenie', Powód: reason, Wygasa: expiresAt ? new Date(expiresAt).toISOString() : 'nigdy', DM: dmSent ? 'dostarczona' : 'niedostarczona' },
    });
    return { case: item, dmSent, message: `Nadano ostrzeżenie ${item.case_number} dla ${this.tagOfMember(target)}.` };
  }

  async timeout({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const minutes = clamp(toInt(payload.durationMinutes, cfg.defaultTimeoutMinutes), 1, 40320);
    const reason = truncate(String(payload.reason || '').trim(), 500);
    if (!reason) throw new HttpError(400, 'Powód timeoutu jest wymagany.');
    const target = await this.requireMember(userId);
    await this.assertTarget(guild, actor, actorMember, target);
    this.requireBotPermission(guild, PermissionFlagsBits.ModerateMembers);
    if (!target.moderatable) throw new HttpError(403, 'Bot nie może wyciszyć tego użytkownika (hierarchia ról lub uprawnienia).');
    void ownerEquivalent;
    const ms = minutes * 60000;
    const dmSent = await this.sendDM(target.user, ACTION_LABELS.timeout, reason, formatDuration(ms), guild);
    await target.timeout(ms, this.safeReason('timeout', aTag, reason));
    const expiresAt = Date.now() + ms;
    const item = createCase(this.store, this.guildId, {
      type: 'timeout',
      userId,
      userTag: this.tagOfMember(target),
      moderatorId: actor.id,
      moderatorTag: aTag,
      reason,
      status: 'active',
      expiresAt,
      metadata: { durationMinutes: minutes, dmSent },
      source: actor.panel ? 'panel' : 'discord',
    });
    this.logModeration({
      action: 'timeout',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: this.tagOfMember(target),
      summary: `Timeout dla ${this.tagOfMember(target)} • ${item.case_number} • ${reason}`,
      details: { Sprawa: item.case_number, Kara: 'Timeout', Czas: formatDuration(ms), Powód: reason, Wygasa: new Date(expiresAt).toISOString(), DM: dmSent ? 'dostarczona' : 'niedostarczona' },
    });
    return { case: item, dmSent, message: `Nałożono timeout ${item.case_number} na ${this.tagOfMember(target)} (${formatDuration(ms)}).` };
  }

  async untimeout({ guild, actor, actorMember, aTag, payload, ownerEquivalent }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const reason = truncate(String(payload.reason || 'Zdjęcie timeoutu').trim(), 500);
    const target = await this.requireMember(userId);
    await this.assertTarget(guild, actor, actorMember, target);
    void ownerEquivalent;
    this.requireBotPermission(guild, PermissionFlagsBits.ModerateMembers);
    if (!target.isCommunicationDisabled()) throw new HttpError(400, 'Ten użytkownik nie ma aktywnego timeoutu.');
    await target.timeout(null, this.safeReason('untimeout', aTag, reason));
    this.revokeDbCases(userId, ['timeout'], actor.id, reason);
    this.logModeration({
      action: 'revoke',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: this.tagOfMember(target),
      summary: `Zdjęto timeout z ${this.tagOfMember(target)} • ${reason}`,
      details: { Kara: 'Timeout', Powód: reason },
      type: 'punishment_revoke',
    });
    return { message: `Zdjęto timeout z ${this.tagOfMember(target)}.` };
  }

  async kick({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const reason = truncate(String(payload.reason || '').trim(), 500);
    if (!reason) throw new HttpError(400, 'Powód wyrzucenia jest wymagany.');
    const target = await this.requireMember(userId);
    await this.assertTarget(guild, actor, actorMember, target);
    this.requireBotPermission(guild, PermissionFlagsBits.KickMembers);
    if (!target.kickable) throw new HttpError(403, 'Bot nie może wyrzucić tego użytkownika (hierarchia ról lub uprawnienia).');
    void ownerEquivalent;
    const dmSent = await this.sendDM(target.user, ACTION_LABELS.kick, reason, 'Natychmiast', guild);
    await target.kick(this.safeReason('kick', aTag, reason));
    const item = createCase(this.store, this.guildId, {
      type: 'kick',
      userId,
      userTag: this.tagOfMember(target),
      moderatorId: actor.id,
      moderatorTag: aTag,
      reason,
      status: 'completed',
      metadata: { dmSent },
      source: actor.panel ? 'panel' : 'discord',
    });
    this.logModeration({
      action: 'kick',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: this.tagOfMember(target),
      summary: `Kick: ${this.tagOfMember(target)} • ${item.case_number} • ${reason}`,
      details: { Sprawa: item.case_number, Kara: 'Kick', Powód: reason, DM: dmSent ? 'dostarczona' : 'niedostarczona' },
    });
    void cfg;
    return { case: item, dmSent, message: `Wyrzucono ${this.tagOfMember(target)} z serwera (${item.case_number}).` };
  }

  async ban({ guild, actor, actorMember, aTag, cfg, payload, ownerEquivalent }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const reason = truncate(String(payload.reason || '').trim(), 500);
    if (!reason) throw new HttpError(400, 'Powód bana jest wymagany.');
    const target = await this.fetchMember(userId);
    if (userId === actor.id) throw new HttpError(400, 'Nie możesz zbanować siebie.');
    if (userId === guild.ownerId) throw new HttpError(403, 'Nie można zbanować właściciela serwera.');
    if (userId === this.client.user?.id) throw new HttpError(403, 'Nie można zbanować bota.');
    if (target) {
      await this.assertTarget(guild, actor, actorMember, target);
      if (!target.bannable) throw new HttpError(403, 'Bot nie może zbanować tego użytkownika (hierarchia ról lub uprawnienia).');
    }
    this.requireBotPermission(guild, PermissionFlagsBits.BanMembers);
    const durationDays = clamp(toInt(payload.durationDays, 0), 0, 3650);
    const deleteDays = clamp(toInt(payload.deleteMessageDays, cfg.defaultBanDeleteDays), 0, 7);
    const targetUser = target?.user || (await this.client.users.fetch(userId).catch(() => null));
    const dmSent = await this.sendDM(targetUser, ACTION_LABELS.ban, reason, durationDays > 0 ? formatDuration(durationDays * DAY_MS) : 'na zawsze', guild);
    try {
      await guild.bans.create(userId, {
        reason: this.safeReason('ban', aTag, reason),
        deleteMessageSeconds: deleteDays * 86400,
      });
    } catch (error) {
      throw new HttpError(403, `Discord odrzucił bana: ${truncate(error.message, 200)}`);
    }
    const expiresAt = durationDays > 0 ? Date.now() + durationDays * DAY_MS : null;
    const item = createCase(this.store, this.guildId, {
      type: 'ban',
      userId,
      userTag: target ? this.tagOfMember(target) : targetUser?.username || userId,
      moderatorId: actor.id,
      moderatorTag: aTag,
      reason,
      status: 'active',
      expiresAt,
      metadata: { durationDays, deleteMessageDays: deleteDays, dmSent },
      source: actor.panel ? 'panel' : 'discord',
    });
    markMemberLeft(this.store, this.guildId, userId);
    this.logModeration({
      action: 'ban',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: target ? this.tagOfMember(target) : targetUser?.username || userId,
      summary: `Ban: ${target ? this.tagOfMember(target) : userId} • ${item.case_number} • ${reason}`,
      details: { Sprawa: item.case_number, Kara: durationDays > 0 ? 'Ban czasowy' : 'Ban permanentny', Czas: durationDays > 0 ? formatDuration(durationDays * DAY_MS) : 'na zawsze', Powód: reason, Wygasa: expiresAt ? new Date(expiresAt).toISOString() : 'nigdy', DM: dmSent ? 'dostarczona' : 'niedostarczona' },
    });
    void ownerEquivalent;
    return { case: item, dmSent, message: `Zbanowano ${target ? this.tagOfMember(target) : userId} (${item.case_number}).` };
  }

  async unban({ guild, actor, aTag, payload }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const reason = truncate(String(payload.reason || 'Unban').trim(), 500);
    this.requireBotPermission(guild, PermissionFlagsBits.BanMembers);
    const ban = await guild.bans.fetch(userId).catch(() => null);
    if (!ban) throw new HttpError(404, 'Ten użytkownik nie ma aktywnego bana na serwerze.');
    await guild.bans.remove(userId, this.safeReason('unban', aTag, reason));
    const revokedIds = this.revokeDbCases(userId, ['ban'], actor.id, reason);
    this.logModeration({
      action: 'unban',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: ban.user?.username || userId,
      summary: `Unban: ${ban.user?.username || userId} • ${reason}`,
      details: { Kara: 'Unban', Powód: reason, UchyloneSprawy: revokedIds.join(', ') || 'brak powiązanej sprawy' },
    });
    return { message: `Zdjęto bana z ${ban.user?.username || userId}.`, revokedCaseIds: revokedIds };
  }

  async addNote({ actor, aTag, payload }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const text = truncate(String(payload.text || payload.reason || '').trim(), 1500);
    if (!text) throw new HttpError(400, 'Treść notatki jest wymagana.');
    const user = this.store.get('SELECT display_name, username FROM users WHERE guild_id = ? AND user_id = ?', this.guildId, userId);
    const ts = Date.now();
    const id = this.store.insert(
      'INSERT INTO user_notes (guild_id, user_id, author_id, author_tag, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      this.guildId,
      userId,
      actor.id,
      aTag,
      text,
      ts,
    );
    this.logModeration({
      action: 'note',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: user?.display_name || user?.username || userId,
      summary: `Notatka administracyjna dla ${user?.display_name || user?.username || userId}: ${text}`,
      details: { Powód: text },
    });
    return { note: { id, user_id: userId, author_id: actor.id, author_tag: aTag, text, created_at: ts }, message: 'Dodano notatkę administracyjną.' };
  }

  async changeRoles({ guild, actor, actorMember, aTag, payload, ownerEquivalent }) {
    const userId = String(payload.userId || '');
    if (!isSnowflake(userId)) throw new HttpError(400, 'Podaj poprawne ID użytkownika.');
    const add = payload.action === 'add';
    const roleIds = [...new Set((Array.isArray(payload.roleIds) ? payload.roleIds : [payload.roleId]).filter(Boolean).map(String))];
    if (roleIds.length === 0) throw new HttpError(400, 'Wybierz co najmniej jedną rolę.');
    const reason = truncate(String(payload.reason || (add ? 'Nadanie roli z panelu' : 'Odebranie roli z panelu')).trim(), 500);
    const target = await this.requireMember(userId);
    await this.assertTarget(guild, actor, actorMember, target, { botMustExceed: false });
    this.requireBotPermission(guild, PermissionFlagsBits.ManageRoles);
    const me = guild.members.me;
    const added = [];
    const removed = [];
    const skipped = [];
    for (const roleId of roleIds) {
      const role = guild.roles.cache.get(roleId);
      if (!role || role.id === guild.roles.everyone.id || role.managed) {
        skipped.push(`${roleId} (rola nie istnieje, jest @everyone lub zarządzana)`);
        continue;
      }
      if (!ownerEquivalent && actorMember && actorMember.roles.highest.position <= role.position) {
        throw new HttpError(403, `Nie możesz zarządzać rolą ${role.name}: jest wyżej lub równo z Twoją najwyższą rolą.`);
      }
      if (me.roles.highest.position <= role.position) {
        throw new HttpError(403, `Bot nie może zarządzać rolą ${role.name}: jest wyżej lub równo z najwyższą rolą bota.`);
      }
      if (add && !target.roles.cache.has(role.id)) {
        await target.roles.add(role, truncate(`${aTag} | ${reason}`, 480));
        added.push(role.name);
      } else if (!add && target.roles.cache.has(role.id)) {
        await target.roles.remove(role, truncate(`${aTag} | ${reason}`, 480));
        removed.push(role.name);
      }
    }
    if (added.length === 0 && removed.length === 0 && skipped.length > 0) {
      throw new HttpError(400, `Nie wykonano zmian. Pominięto: ${skipped.join('; ')}`);
    }
    const effective = added.length ? added : removed;
    const item = createCase(this.store, this.guildId, {
      type: add ? 'roles_add' : 'roles_remove',
      userId,
      userTag: this.tagOfMember(target),
      moderatorId: actor.id,
      moderatorTag: aTag,
      reason,
      status: 'completed',
      metadata: { roleIds, roleNames: effective, skipped },
      source: actor.panel ? 'panel' : 'discord',
    });
    this.logModeration({
      action: add ? 'roles_add' : 'roles_remove',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: this.tagOfMember(target),
      summary: `${add ? 'Nadano role' : 'Odebrano role'}: ${target.user.username} • ${item.case_number} • ${effective.join(', ') || 'brak zmian'}`,
      details: { Sprawa: item.case_number, Zmiana: `${add ? '+' : '-'} ${effective.join(', ') || 'brak'}`, Powód: reason, Pominięte: skipped.join('; ') || 'brak' },
    });
    return {
      case: item,
      added,
      removed,
      skipped,
      message: `Zaktualizowano role użytkownika ${target.user.username} (${item.case_number}).`,
    };
  }

  async purge({ guild, actor, aTag, payload }) {
    const channelId = String(payload.channelId || '');
    if (!isSnowflake(channelId)) throw new HttpError(400, 'Wybierz kanał.');
    const count = clamp(toInt(payload.count, 10), 1, 100);
    const userId = payload.userId ? String(payload.userId) : null;
    const reason = truncate(String(payload.reason || 'Czyszczenie wiadomości').trim(), 500);
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || typeof channel.bulkDelete !== 'function') {
      throw new HttpError(400, 'Wybrany kanał nie obsługuje usuwania wiadomości.');
    }
    this.requireBotPermission(guild, PermissionFlagsBits.ManageMessages, channel);
    this.requireBotPermission(guild, PermissionFlagsBits.ReadMessageHistory, channel);
    const fetched = await channel.messages.fetch({ limit: count });
    const targets = [...fetched.values()].filter((msg) => !userId || msg.author.id === userId);
    if (targets.length === 0) return { deleted: 0, message: 'Nie znaleziono pasujących wiadomości do usunięcia.' };
    const cutoff = Date.now() - 14 * DAY_MS;
    const young = targets.filter((msg) => msg.createdTimestamp > cutoff);
    const old = targets.filter((msg) => msg.createdTimestamp <= cutoff);
    for (const msg of targets) this.logs.suppressMessage(msg.id);
    let deleted = 0;
    if (young.length > 0) {
      const result = await channel.bulkDelete(young.map((m) => m.id), true);
      deleted += result.size;
    }
    for (const msg of old) {
      try {
        await msg.delete();
        deleted += 1;
      } catch {
        // Pojedyncza wiadomość mogła już zostać usunięta lub przekraczać uprawnienia.
      }
    }
    this.logModeration({
      action: 'purge',
      actor,
      actorTag: aTag,
      targetId: userId,
      targetTag: userId,
      channelId,
      summary: `Wyczyszczono ${deleted} wiadomości na #${channel.name}${userId ? ` (filtr autora ${userId})` : ''} • ${reason}`,
      details: { Kanał: `#${channel.name}`, Usunięto: String(deleted), Powód: reason },
    });
    return { deleted, message: `Usunięto ${deleted} wiadomości na #${channel.name}.` };
  }

  async slowmode({ guild, actor, aTag, payload }) {
    const channelId = String(payload.channelId || '');
    if (!isSnowflake(channelId)) throw new HttpError(400, 'Wybierz kanał.');
    const seconds = clamp(toInt(payload.seconds, 0), 0, 21600);
    const reason = truncate(String(payload.reason || 'Zmiana slowmode').trim(), 500);
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || typeof channel.setRateLimitPerUser !== 'function') throw new HttpError(400, 'Wybrany kanał nie obsługuje slowmode.');
    this.requireBotPermission(guild, PermissionFlagsBits.ManageChannels, channel);
    await channel.setRateLimitPerUser(seconds, this.safeReason('slowmode', aTag, reason));
    const label = seconds === 0 ? 'wyłączono' : formatDuration(seconds * 1000);
    this.logModeration({
      action: 'slowmode',
      actor,
      actorTag: aTag,
      channelId,
      summary: `Slowmode na #${channel.name}: ${seconds === 0 ? 'wyłączony' : `${seconds} s`} • ${reason}`,
      details: { Kanał: `#${channel.name}`, Slowmode: label, Powód: reason },
    });
    return { seconds, message: `Slowmode na #${channel.name}: ${seconds === 0 ? 'wyłączony' : `${seconds} s`}.` };
  }

  async lock({ guild, actor, aTag, payload, locked }) {
    const channelId = String(payload.channelId || '');
    if (!isSnowflake(channelId)) throw new HttpError(400, 'Wybierz kanał.');
    const reason = truncate(String(payload.reason || (locked ? 'Blokada kanału' : 'Odblokowanie kanału')).trim(), 500);
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || typeof channel.permissionOverwrites?.edit !== 'function') throw new HttpError(400, 'Wybrany kanał nie obsługuje blokady.');
    this.requireBotPermission(guild, PermissionFlagsBits.ManageChannels, channel);
    await channel.permissionOverwrites.edit(guild.roles.everyone.id, { SendMessages: locked ? false : null }, { reason: this.safeReason(locked ? 'lock' : 'unlock', aTag, reason), type: 0 });
    this.logModeration({
      action: locked ? 'lock' : 'unlock',
      actor,
      actorTag: aTag,
      channelId,
      summary: `${locked ? 'Zablokowano' : 'Odblokowano'} kanał #${channel.name} • ${reason}`,
      details: { Kanał: `#${channel.name}`, Powód: reason },
    });
    return { message: `${locked ? 'Zablokowano' : 'Odblokowano'} kanał #${channel.name}.` };
  }

  revokeDbCases(userId, types, actorId, reason, { expire = false } = {}) {
    const ts = Date.now();
    const placeholders = types.map(() => '?').join(',');
    const rows = this.store.all(
      `SELECT id FROM cases WHERE guild_id = ? AND user_id = ? AND status = 'active' AND type IN (${placeholders})`,
      this.guildId,
      userId,
      ...types,
    );
    for (const row of rows) {
      this.store.run(
        `UPDATE cases SET status = ?, revoked_at = ?, revoke_reason = ?, metadata = json_set(COALESCE(metadata, '{}'), '$.${expire ? 'expiredBy' : 'revokedBy'}', ?) WHERE id = ?`,
        expire ? 'expired' : 'revoked',
        ts,
        reason,
        actorId,
        row.id,
      );
    }
    return rows.map((r) => r.id);
  }

  async revokeCase({ guild, actor, actorMember, aTag, payload, ownerEquivalent }) {
    const caseId = toInt(payload.caseId, 0);
    const item = getCase(this.store, caseId);
    if (!item || item.guild_id !== this.guildId) throw new HttpError(404, 'Sprawa nie istnieje.');
    if (item.status !== 'active') throw new HttpError(400, 'Ta sprawa nie jest aktywna.');
    const reason = truncate(String(payload.reason || 'Uchylenie kary').trim(), 500);
    const target = await this.fetchMember(item.user_id);
    if (target) {
      if (item.type === 'warn') {
        // Ostrzeżenie nie wymaga akcji w Discordzie.
      } else if (item.type === 'timeout') {
        await this.assertTarget(guild, actor, actorMember, target, { botMustExceed: false });
        this.requireBotPermission(guild, PermissionFlagsBits.ModerateMembers);
        if (target.isCommunicationDisabled()) await target.timeout(null, this.safeReason('revoke', aTag, reason));
      } else if (item.type === 'ban') {
        this.requireBotPermission(guild, PermissionFlagsBits.BanMembers);
        if (actorMember && !ownerEquivalent) {
          // Hierarchia przy unbanie dotyczy tylko sprawdzenia, czy aktor jest aktywnym moderatorem.
          void actorMember;
        }
        const ban = await guild.bans.fetch(item.user_id).catch(() => null);
        if (ban) await guild.bans.remove(item.user_id, this.safeReason('revoke', aTag, reason));
      }
    } else if (item.type === 'ban') {
      this.requireBotPermission(guild, PermissionFlagsBits.BanMembers);
      const ban = await guild.bans.fetch(item.user_id).catch(() => null);
      if (ban) await guild.bans.remove(item.user_id, this.safeReason('revoke', aTag, reason));
    }
    const ts = Date.now();
    this.store.run(
      `UPDATE cases SET status = 'revoked', revoked_at = ?, revoke_reason = ?, metadata = json_set(COALESCE(metadata, '{}'), '$.revokedBy', ?) WHERE id = ?`,
      ts,
      reason,
      actor.id,
      item.id,
    );
    this.logModeration({
      action: 'revoke',
      actor,
      actorTag: aTag,
      targetId: item.user_id,
      targetTag: item.user_tag,
      summary: `Uchylono karę ${item.case_number} (${item.type}) dla ${item.user_tag} • ${reason}`,
      details: { Sprawa: item.case_number, Kara: item.type, Powód: reason },
      type: 'punishment_revoke',
    });
    return { case: getCase(this.store, item.id), message: `Uchylono sprawę ${item.case_number}.` };
  }

  async expireDueCases() {
    const guild = this.guildOrNull();
    if (!guild) return 0;
    const ts = Date.now();
    const due = this.store.all(
      "SELECT * FROM cases WHERE guild_id = ? AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?",
      this.guildId,
      ts,
    );
    let count = 0;
    for (const item of due) {
      try {
        if (item.type === 'ban') {
          const ban = await guild.bans.fetch(item.user_id).catch(() => null);
          if (ban) await guild.bans.remove(item.user_id, 'Automatyczne wygaśnięcie bana czasowego');
        } else if (item.type === 'timeout') {
          const member = await this.fetchMember(item.user_id);
          if (member?.isCommunicationDisabled?.()) await member.timeout(null, 'Automatyczne wygaśnięcie timeoutu');
        }
      } catch {
        // Kara mogła zostać zdjęta ręcznie; sprawa nadal wygasa.
      }
      this.store.run(
        "UPDATE cases SET status = 'expired', metadata = json_set(COALESCE(metadata, '{}'), '$.expiredAt', ?) WHERE id = ? AND status = 'active'",
        ts,
        item.id,
      );
      this.logModeration({
        action: 'expire',
        actor: { id: 'system', tag: 'System' },
        actorTag: 'System',
        targetId: item.user_id,
        targetTag: item.user_tag,
        summary: `Wygasła kara ${item.case_number} (${item.type}) dla ${item.user_tag}`,
        details: { Sprawa: item.case_number, Kara: item.type, Powód: item.reason },
        type: 'punishment_expire',
      });
      count += 1;
    }
    return count;
  }

  formatCaseMeta(item) {
    return parseJson(item?.metadata, {});
  }
}
