import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from 'discord.js';
import { HttpError, hexToInt, isSnowflake, truncate } from '../lib/util.js';
import { sanitizeEmbedTemplateData, totalEmbedChars } from './embedBuilder.js';

const STYLE_MAP = {
  Primary: ButtonStyle.Primary,
  Secondary: ButtonStyle.Secondary,
  Success: ButtonStyle.Success,
  Danger: ButtonStyle.Danger,
};

export function embedDataToDiscord(embed) {
  const out = {};
  if (embed.title) out.title = embed.title;
  if (embed.description) out.description = embed.description;
  out.color = hexToInt(embed.color || '#F5B642');
  if (embed.author?.name) out.author = embed.author;
  if (embed.footer?.text) out.footer = embed.footer;
  if (embed.image) out.image = { url: embed.image };
  if (embed.thumbnail) out.thumbnail = { url: embed.thumbnail };
  if (embed.fields?.length) out.fields = embed.fields;
  if (embed.timestamp) out.timestamp = embed.timestamp;
  return out;
}

export function buildButtons(buttons) {
  const rows = [];
  const list = buttons || [];
  for (let i = 0; i < list.length; i += 5) {
    const row = new ActionRowBuilder();
    for (const btn of list.slice(i, i + 5)) {
      if (btn.type === 'link') {
        row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(btn.label).setURL(btn.url));
      } else {
        row.addComponents(
          new ButtonBuilder()
            .setStyle(STYLE_MAP[btn.style] || ButtonStyle.Secondary)
            .setLabel(btn.label)
            .setCustomId(`embed_role:${btn.roleId}`),
        );
      }
    }
    rows.push(row);
  }
  return rows;
}

export class EmbedService {
  constructor({ client, store, settings, logs, guildId }) {
    this.client = client;
    this.store = store;
    this.settings = settings;
    this.logs = logs;
    this.guildId = guildId;
  }

  guild() {
    const guild = this.client?.guilds?.cache?.get(this.guildId);
    if (!guild) throw new HttpError(503, 'Bot nie jest połączony z serwerem Discord.');
    return guild;
  }

  validateRoleButtons(guild, buttons) {
    const me = guild.members.me;
    for (const btn of buttons.filter((b) => b.type === 'role')) {
      const role = guild.roles.cache.get(btn.roleId);
      if (!role || role.id === guild.roles.everyone.id) throw new HttpError(400, `Rola dla przycisku „${btn.label}” nie istnieje.`);
      if (role.managed) throw new HttpError(400, `Rola „${role.name}” jest zarządzana przez integrację i nie może być przyciskiem.`);
      if (!me || me.roles.highest.position <= role.position) {
        throw new HttpError(400, `Bot nie może zarządzać rolą „${role.name}”. Przenieś rolę bota wyżej.`);
      }
    }
  }

  async send(channelId, rawData, actor = {}) {
    if (!this.settings.get('bot').modules.embeds) throw new HttpError(403, 'Moduł Embed Builder jest wyłączony.');
    const guild = this.guild();
    if (!isSnowflake(String(channelId || ''))) throw new HttpError(400, 'Wybierz kanał.');
    const data = sanitizeEmbedTemplateData(rawData);
    this.validateRoleButtons(guild, data.buttons);
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
      throw new HttpError(400, 'Wybrany kanał nie może otrzymać wiadomości.');
    }
    const me = guild.members.me;
    const perms = channel.permissionsFor(me);
    if (!perms?.has(PermissionFlagsBits.ViewChannel) || !perms?.has(PermissionFlagsBits.SendMessages)) {
      throw new HttpError(403, `Bot nie ma uprawnień do wysyłania wiadomości na #${channel.name}.`);
    }
    if (data.buttons.length > 0 && !perms.has(PermissionFlagsBits.EmbedLinks)) {
      throw new HttpError(403, `Bot nie ma uprawnienia „Osadzaj linki” na #${channel.name} (potrzebne dla embedów).`);
    }

    let message;
    try {
      message = await channel.send({
        embeds: [embedDataToDiscord(data.embed)],
        components: data.buttons.length ? buildButtons(data.buttons) : [],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      throw new HttpError(400, `Discord odrzucił wiadomość: ${truncate(error.message, 300)}`);
    }

    const ts = Date.now();
    for (const btn of data.buttons.filter((b) => b.type === 'role')) {
      this.store.run(
        'INSERT OR REPLACE INTO button_roles (message_id, guild_id, role_id, created_at) VALUES (?, ?, ?, ?)',
        message.id,
        this.guildId,
        btn.roleId,
        ts,
      );
    }

    this.logs.log({
      type: 'embed_sent',
      actorId: actor.id || null,
      actorTag: actor.tag || null,
      channelId: channel.id,
      messageId: message.id,
      summary: `${actor.tag || 'Administrator'} wysłał embed na #${channel.name}${data.embed.title ? `: ${data.embed.title}` : ''}`,
      details: {
        Kanał: `#${channel.name}`,
        Przyciski: String(data.buttons.length),
        PrzyciskiRol: String(data.buttons.filter((b) => b.type === 'role').length),
        Znaki: String(totalEmbedChars(data.embed)),
      },
    });

    return { messageId: message.id, channelId: channel.id, channelName: channel.name, buttons: data.buttons.length, embedChars: totalEmbedChars(data.embed) };
  }

  async handleRoleButton(interaction) {
    const roleId = interaction.customId.slice('embed_role:'.length);
    if (!isSnowflake(roleId)) return interaction.reply({ content: 'Nieprawidłowy przycisk roli.', ephemeral: true });
    const record = this.store.get(
      'SELECT * FROM button_roles WHERE message_id = ? AND guild_id = ? AND role_id = ?',
      interaction.message?.id || '',
      this.guildId,
      roleId,
    );
    if (!record) return interaction.reply({ content: 'Ten przycisk roli nie jest już aktywny.', ephemeral: true });
    const guild = interaction.guild;
    const member = interaction.member;
    const role = guild?.roles?.cache?.get(roleId);
    if (!role || role.id === guild.roles.everyone.id || role.managed) {
      return interaction.reply({ content: 'Ta rola nie jest już dostępna.', ephemeral: true });
    }
    const me = guild.members.me;
    if (!me || me.roles.highest.position <= role.position) {
      return interaction.reply({ content: 'Bot nie może teraz zarządzać tą rolą. Zgłoś to administracji.', ephemeral: true });
    }
    try {
      if (member.roles.cache.has(roleId)) {
        await member.roles.remove(role, 'Przycisk roli w embedzie');
        return interaction.reply({ content: `Odebrano rolę **${role.name}**.`, ephemeral: true });
      }
      await member.roles.add(role, 'Przycisk roli w embedzie');
      return interaction.reply({ content: `Nadano rolę **${role.name}**.`, ephemeral: true });
    } catch {
      return interaction.reply({ content: 'Nie udało się zmienić roli. Spróbuj ponownie później.', ephemeral: true });
    }
  }
}
