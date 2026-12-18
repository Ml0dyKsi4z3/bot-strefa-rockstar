import { createLogger } from '../logger.js';
import { hexToInt, truncate } from '../lib/util.js';

const log = createLogger('suggestions');

/**
 * Kanał propozycji: wiadomość użytkownika jest zamieniana na embed,
 * a bot dodaje reakcje ✅ (tak) i ❌ (nie).
 */
export class SuggestionsService {
  constructor({ settings, logs, guildId }) {
    this.settings = settings;
    this.logs = logs;
    this.guildId = guildId;
  }

  async handleMessage(message) {
    if (!message?.guild || message.guildId !== this.guildId) return false;
    if (message.author?.bot || message.system) return false;
    const cfg = this.settings.get('suggestions', { fresh: true });
    if (!cfg.enabled || !cfg.channelId || message.channelId !== cfg.channelId) return false;
    const content = String(message.content || '').trim();
    const hasAttachments = (message.attachments?.size || 0) > 0;
    if (!content && !hasAttachments) return false;

    const author = message.author;
    const member = message.member;
    const displayName = member?.displayName || author.globalName || author.username || 'Użytkownik';
    const avatar = author.displayAvatarURL ? author.displayAvatarURL({ size: 256 }) : null;
    const embed = {
      color: hexToInt(cfg.color || '#F5B642'),
      author: { name: `${displayName} — propozycja`, ...(avatar ? { iconURL: avatar } : {}) },
      description: content ? truncate(content, 4000) : '*(propozycja bez tekstu — załącznik poniżej)*',
      footer: { text: `Autor: @${author.username || author.id}` },
      timestamp: new Date(message.createdTimestamp || Date.now()).toISOString(),
    };
    if (hasAttachments) {
      const first = message.attachments.first();
      if (first && /^image\//i.test(first.contentType || '')) embed.image = { url: first.url };
    }

    try {
      const sent = await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
      if (cfg.deleteOriginal) {
        await message.delete().catch((error) => log.warn('Nie udało się usunąć oryginalnej propozycji', { error: error.message }));
      }
      await sent.react('✅').catch((error) => log.warn('Nie udało się dodać reakcji ✅ do propozycji', { error: error.message }));
      await sent.react('❌').catch((error) => log.warn('Nie udało się dodać reakcji ❌ do propozycji', { error: error.message }));
      this.logs?.log({
        type: 'suggestion',
        actorId: author.id,
        actorTag: author.username || author.id,
        targetId: sent.id,
        targetTag: author.username || author.id,
        channelId: message.channelId,
        messageId: sent.id,
        summary: `Propozycja od ${displayName}`,
        details: { Autor: `@${author.username || author.id}`, Treść: truncate(content || '*(załącznik)*', 600) },
        send: false,
      });
      return true;
    } catch (error) {
      log.warn('Nie udało się wysłać embeda propozycji', { error: error.message, channelId: message.channelId });
      return false;
    }
  }
}
