import { LOG_TYPES } from '../lib/defaults.js';
import { hexToInt, parseJson, truncate } from '../lib/util.js';
import { createLogger } from '../logger.js';

const log = createLogger('logs');

export class LogService {
  constructor(store, settings, guildId, { client = null } = {}) {
    this.store = store;
    this.settings = settings;
    this.guildId = guildId;
    this.client = client;
    this.suppressed = new Map();
    this.sendChain = Promise.resolve();
  }

  setClient(client) {
    this.client = client;
  }

  /** Wycisza logowanie usunięcia wiadomości, którą usunął sam bot lub gra. */
  suppressMessage(messageId, ttlMs = 120000) {
    if (!messageId) return;
    const id = String(messageId);
    this.suppressed.set(id, Date.now() + ttlMs);
    if (this.suppressed.size > 2000) {
      const now = Date.now();
      for (const [key, expires] of this.suppressed) if (expires < now) this.suppressed.delete(key);
    }
  }

  isSuppressed(messageId) {
    if (!messageId) return false;
    const key = String(messageId);
    const expires = this.suppressed.get(key);
    if (!expires) return false;
    if (expires < Date.now()) {
      this.suppressed.delete(key);
      return false;
    }
    return true;
  }

  log({
    type,
    actorId = null,
    actorTag = null,
    targetId = null,
    targetTag = null,
    channelId = null,
    messageId = null,
    summary = '',
    details = {},
    send = true,
  }) {
    const meta = LOG_TYPES[type] || { name: type, category: 'server', color: '#94A3B8' };
    const modules = this.settings.get('bot').modules;
    if (!modules.logs && type !== 'panel_action') return null;

    const ts = Date.now();
    const safeSummary = truncate(String(summary || meta.name), 500);
    const id = this.store.insert(
      `INSERT INTO logs (guild_id, type, category, actor_id, actor_tag, target_id, target_tag, channel_id, message_id, summary, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      this.guildId,
      type,
      meta.category,
      actorId,
      actorTag,
      targetId,
      targetTag,
      channelId,
      messageId ? String(messageId) : null,
      safeSummary,
      JSON.stringify(details || {}),
      ts,
    );

    if (send && this.client) {
      this.sendChain = this.sendChain
        .then(() => this.postToChannel({ type, meta, summary: safeSummary, details, actorTag, targetTag, channelId, messageId, ts }))
        .catch((error) => log.warn('Nie udało się wysłać logu na Discord', { type, error: error.message }));
    }
    return { id, type, category: meta.category, summary: safeSummary, createdAt: ts };
  }

  async postToChannel({ type, meta, summary, details, actorTag, targetTag, channelId, messageId, ts }) {
    if (!this.client) return;
    const logChannels = this.settings.get('moderation').logChannels || {};
    const destinationId = logChannels[meta.category] || null;
    if (!destinationId) return;
    const channel = await this.client.channels.fetch(destinationId).catch(() => null);
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') return;

    const fields = [];
    if (actorTag) fields.push({ name: 'Wykonawca', value: truncate(actorTag, 1024), inline: true });
    if (targetTag) fields.push({ name: 'Cel', value: truncate(targetTag, 1024), inline: true });
    if (channelId && meta.category === 'messages') fields.push({ name: 'Kanał', value: `<#${channelId}>`, inline: true });
    for (const [key, value] of Object.entries(details || {})) {
      if (fields.length >= 22) break;
      if (value === null || value === undefined || value === '' || typeof value === 'object') continue;
      fields.push({ name: truncate(String(key), 256), value: truncate(String(value), 1024), inline: false });
    }
    if (messageId && meta.category === 'messages' && channelId) {
      fields.push({ name: 'Skocz do wiadomości', value: `[Otwórz](https://discord.com/channels/${this.guildId}/${channelId}/${messageId})`, inline: false });
    }

    const embed = {
      color: hexToInt(meta.color),
      title: truncate(meta.name, 256),
      description: truncate(summary, 4096),
      fields: fields.slice(0, 25),
      footer: { text: 'California Records • Logi serwera' },
      timestamp: new Date(ts).toISOString(),
    };
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    void type;
  }

  static parseRow(row) {
    if (!row) return null;
    return { ...row, details: parseJson(row.details, {}) };
  }
}
