import { PermissionFlagsBits } from 'discord.js';
import { avatarUrl, hexToInt, truncate } from '../lib/util.js';
import { createLogger } from '../logger.js';

const log = createLogger('welcome');

export function renderTemplate(template, context) {
  return String(template ?? '').replace(/\{(\w+)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(context, key)) return String(context[key] ?? '');
    return match;
  });
}

export function buildMemberContext(member, guild) {
  const user = member.user || member;
  const avatar = user.avatar || null;
  return {
    user: `<@${user.id}>`,
    mention: `<@${user.id}>`,
    username: member.displayName || user.globalName || user.username || user.id,
    tag: user.username || user.id,
    id: user.id,
    avatar: avatarUrl(user.id, avatar, 256),
    server: guild.name,
    memberCount: String(guild.memberCount ?? guild.members?.cache?.size ?? 0),
  };
}

export function buildWelcomeMessage(template, context) {
  const embedIn = template.embed || {};
  const embed = {};
  const title = renderTemplate(embedIn.title, context);
  const description = renderTemplate(embedIn.description, context);
  const footer = renderTemplate(embedIn.footer, context);
  const authorName = renderTemplate(embedIn.author, context);
  const image = renderTemplate(embedIn.image, context);
  const thumbnail = renderTemplate(embedIn.thumbnail, context);
  if (title.trim()) embed.title = truncate(title.trim(), 256);
  if (description.trim()) embed.description = truncate(description.trim(), 4096);
  if (footer.trim()) embed.footer = { text: truncate(footer.trim(), 2048) };
  if (authorName.trim()) embed.author = { name: truncate(authorName.trim(), 256) };
  if (/^https?:\/\//i.test(image.trim())) embed.image = { url: image.trim() };
  if (/^https?:\/\//i.test(thumbnail.trim())) embed.thumbnail = { url: thumbnail.trim() };
  if (embed.title || embed.description || embed.image) {
    embed.color = hexToInt(embedIn.color || '#F5B642');
    embed.timestamp = new Date().toISOString();
  }
  const content = renderTemplate(template.content || '', context).trim();
  const hasEmbed = Boolean(embed.title || embed.description || embed.image);
  return { content: content || undefined, embed: hasEmbed ? embed : undefined };
}

export class WelcomeService {
  constructor({ client, store, settings, logs, guildId }) {
    this.client = client;
    this.store = store;
    this.settings = settings;
    this.logs = logs;
    this.guildId = guildId;
  }

  guild() {
    return this.client?.guilds?.cache?.get(this.guildId) || null;
  }

  async resolveChannel(guild, channelId) {
    if (!channelId) return null;
    const cached = guild.channels?.cache?.get?.(channelId) || null;
    if (cached) return cached;
    const fetched = await guild.channels.fetch(channelId).catch(() => null);
    if (fetched) return fetched;
    return this.client?.channels?.fetch ? this.client.channels.fetch(channelId).catch(() => null) : null;
  }

  /** Wysyła wiadomość (powitanie, pożegnanie lub test). Zwraca wynik zamiast rzucać. */
  async deliver(guild, template, member, { mentionMember = false, label = 'powitanie' } = {}) {
    if (!guild) return { ok: false, reason: 'Bot nie jest połączony z serwerem.' };
    if (!template || typeof template !== 'object') return { ok: false, reason: 'Brak ustawień wiadomości.' };
    if (!template.channelId) return { ok: false, reason: `Nie wybrano kanału dla: ${label}.` };
    const payload = buildWelcomeMessage(template, buildMemberContext(member, guild));
    if (!payload.content && !payload.embed) return { ok: false, reason: `Wiadomość (${label}) jest pusta — dodaj treść lub embed.` };
    const channel = await this.resolveChannel(guild, template.channelId);
    if (!channel) return { ok: false, reason: `Nie znaleziono kanału wiadomości (${label}) o ID ${template.channelId} lub bot go nie widzi.` };
    if (!channel.isTextBased?.() || typeof channel.send !== 'function') return { ok: false, reason: `Kanał #${channel.name} nie jest kanałem tekstowym.` };
    const me = guild.members?.me || null;
    if (me && typeof channel.permissionsFor === 'function') {
      const perms = channel.permissionsFor(me);
      if (perms) {
        const missing = [];
        if (!perms.has(PermissionFlagsBits.ViewChannel)) missing.push('Widzieć kanał');
        if (!perms.has(PermissionFlagsBits.SendMessages)) missing.push('Wysyłać wiadomości');
        if (payload.embed && !perms.has(PermissionFlagsBits.EmbedLinks)) missing.push('Umieszczać linki/embed');
        if (missing.length) return { ok: false, reason: `Bot nie ma uprawnień na kanale #${channel.name}: ${missing.join(', ')}.` };
      }
    }
    try {
      const message = await channel.send({
        content: payload.content,
        embeds: payload.embed ? [payload.embed] : [],
        allowedMentions: mentionMember ? { users: [member.id], parse: [] } : { parse: [] },
      });
      return { ok: true, channel, message, payload };
    } catch (error) {
      return { ok: false, reason: `Discord odrzucił wiadomość (${label}): ${error.message}` };
    }
  }

  /** Zapisuje powód pominięcia/porażki w panelu (bez wysyłania na kanał logów). */
  logSkip({ kind, member, reason }) {
    const verb = kind === 'leave' ? 'pożegnania' : 'powitania';
    log.warn(`Nie wysłano ${verb}`, { user: member?.id, reason });
    try {
      this.logs?.log({
        type: 'welcome',
        targetId: member?.id || null,
        targetTag: member?.user?.username || null,
        summary: `Nie wysłano ${verb} dla ${member?.user?.username || member?.id || 'nieznany'}: ${reason}`,
        details: { Powód: reason },
        send: false,
      });
    } catch (error) {
      log.warn('Nie udało się zapisać powodu w logach', { error: error.message });
    }
  }

  async handleJoin(member) {
    if (!this.settings.get('bot').modules.welcome) {
      this.logSkip({ kind: 'welcome', member, reason: 'moduł „Powitania i role” jest wyłączony w ustawieniach bota.' });
      return;
    }
    const guild = member.guild;
    const cfg = this.settings.get('welcome', { fresh: true });
    const me = guild.members?.me || null;

    for (const roleId of cfg.autoRoles || []) {
      const role = guild.roles?.cache?.get?.(roleId);
      if (!role || role.id === guild.roles.everyone?.id || role.managed) continue;
      if (!me || me.roles.highest.position <= role.position) {
        log.warn('Nie można nadać automatycznej roli — hierarchia', { role: role.name, user: member.id });
        continue;
      }
      try {
        if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Automatyczna rola powitalna');
      } catch (error) {
        log.warn('Nie udało się nadać automatycznej roli', { role: role.name, user: member.id, error: error.message });
      }
    }

    if (!cfg.enabled) {
      this.logSkip({ kind: 'welcome', member, reason: 'powitania są wyłączone w ustawieniach.' });
      return;
    }
    const result = await this.deliver(guild, cfg, member, { mentionMember: true, label: 'powitanie' });
    if (!result.ok) {
      this.logSkip({ kind: 'welcome', member, reason: result.reason });
      return;
    }
    const { channel, message } = result;
    if (cfg.deleteAfterSeconds > 0) {
      setTimeout(() => {
        this.logs.suppressMessage(message.id);
        message.delete().catch(() => {});
      }, cfg.deleteAfterSeconds * 1000).unref?.();
    }
    this.logs.log({
      type: 'welcome',
      targetId: member.id,
      targetTag: member.user?.username || member.id,
      channelId: channel.id,
      messageId: message.id,
      summary: `Wysłano powitanie dla ${member.user?.username || member.id} na #${channel.name}`,
      details: { Kanał: `#${channel.name}` },
    });
  }

  async handleLeave(member) {
    if (!this.settings.get('bot').modules.welcome) return;
    const guild = member.guild;
    const cfg = this.settings.get('welcome', { fresh: true });
    const template = cfg.leave || {};
    if (!template.enabled) return;
    const result = await this.deliver(guild, template, member, { label: 'pożegnanie' });
    if (!result.ok) {
      this.logSkip({ kind: 'leave', member, reason: result.reason });
      return;
    }
    const { channel, message } = result;
    this.logs.log({
      type: 'welcome',
      targetId: member.id,
      targetTag: member.user?.username || member.id,
      channelId: channel.id,
      messageId: message.id,
      summary: `Wysłano pożegnanie dla ${member.user?.username || member.id} na #${channel.name}`,
      details: { Kanał: `#${channel.name}`, Rodzaj: 'Pożegnanie' },
    });
  }

  /** Test z panelu — wysyła wiadomość na zapisany kanał i zwraca dokładny powód błędu. */
  async sendTest(kind = 'welcome') {
    const label = kind === 'leave' ? 'pożegnanie' : 'powitanie';
    if (!this.settings.get('bot').modules.welcome) {
      throw new Error('Moduł „Powitania i role” jest wyłączony w ustawieniach bota.');
    }
    const guild = this.guild();
    if (!guild) throw new Error('Bot nie jest połączony z serwerem Discord.');
    const cfg = this.settings.get('welcome', { fresh: true });
    const template = kind === 'leave' ? cfg.leave || {} : cfg;
    if (!template.enabled) throw new Error(kind === 'leave' ? 'Pożegnania są wyłączone — włącz przełącznik i zapisz.' : 'Powitania są wyłączone — włącz przełącznik i zapisz.');
    const botUser = this.client?.user;
    if (!botUser) throw new Error('Bot nie jest gotowy.');
    const me = guild.members?.me || null;
    const member = {
      id: botUser.id,
      user: botUser,
      displayName: (me && me.displayName) || botUser.globalName || botUser.username || botUser.id,
      guild,
    };
    const result = await this.deliver(guild, template, member, { mentionMember: false, label });
    if (!result.ok) throw new Error(result.reason);
    return {
      ok: true,
      channelId: result.channel.id,
      channelName: result.channel.name,
      messageId: result.message.id,
      message: `Wysłano testowe ${label} na #${result.channel.name}.`,
    };
  }
}

export { PermissionFlagsBits };
