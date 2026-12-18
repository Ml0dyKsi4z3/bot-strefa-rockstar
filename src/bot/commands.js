import {
  SlashCommandBuilder,
  EmbedBuilder,
} from 'discord.js';
import { createLogger } from '../logger.js';
import { getCaseDetail, listCases } from '../services/cases.js';
import { LEADERBOARD_CATEGORIES, handleLeaderboardCommand, handleRankCommand } from './levelingCommands.js';
import { displayNameOf } from '../services/users.js';
import { parseJson, truncate } from '../lib/util.js';

const log = createLogger('commands');

export function buildCommandDefinitions() {
  const defs = [];
  const add = (builder) => defs.push(builder.setDMPermission(false).toJSON());

  add(
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Nadaje użytkownikowi ostrzeżenie')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik do ostrzeżenia').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Powód ostrzeżenia').setRequired(true).setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('warnings')
      .setDescription('Pokazuje historię ostrzeżeń użytkownika')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik').setRequired(true))
      .addIntegerOption((o) => o.setName('limit').setDescription('Ile wpisów pokazać (1-25)').setMinValue(1).setMaxValue(25)),
  );
  add(
    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Wycisza użytkownika na określony czas')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik do wyciszenia').setRequired(true))
      .addIntegerOption((o) => o.setName('minutes').setDescription('Czas w minutach (1-40320)').setRequired(true).setMinValue(1).setMaxValue(40320))
      .addStringOption((o) => o.setName('reason').setDescription('Powód timeoutu').setRequired(true).setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('untimeout')
      .setDescription('Zdejmuje timeout z użytkownika')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Powód zdjęcia timeoutu').setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Wyrzuca użytkownika z serwera')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik do wyrzucenia').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Powód wyrzucenia').setRequired(true).setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Banuje użytkownika (opcjonalnie czasowo)')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik do zbanowania').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Powód bana').setRequired(true).setMaxLength(500))
      .addIntegerOption((o) => o.setName('days').setDescription('Czas bana w dniach (0 = na zawsze)').setMinValue(0).setMaxValue(3650))
      .addIntegerOption((o) => o.setName('delete_days').setDescription('Usuń wiadomości z ostatnich X dni (0-7)').setMinValue(0).setMaxValue(7)),
  );
  add(
    new SlashCommandBuilder()
      .setName('unban')
      .setDescription('Zdejmuje bana z użytkownika')
      .addStringOption((o) => o.setName('user_id').setDescription('ID użytkownika (Discord User ID)').setRequired(true).setMinLength(17).setMaxLength(20))
      .addStringOption((o) => o.setName('reason').setDescription('Powód unbanu').setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('purge')
      .setDescription('Usuwa wiadomości z kanału')
      .addIntegerOption((o) => o.setName('count').setDescription('Liczba wiadomości do sprawdzenia (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
      .addChannelOption((o) => o.setName('channel').setDescription('Kanał (domyślnie bieżący)'))
      .addUserOption((o) => o.setName('user').setDescription('Usuń tylko wiadomości tego użytkownika'))
      .addStringOption((o) => o.setName('reason').setDescription('Powód').setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('slowmode')
      .setDescription('Ustawia wolny tryb na kanale')
      .addIntegerOption((o) => o.setName('seconds').setDescription('Sekundy (0 = wyłącz)').setRequired(true).setMinValue(0).setMaxValue(21600))
      .addChannelOption((o) => o.setName('channel').setDescription('Kanał (domyślnie bieżący)'))
      .addStringOption((o) => o.setName('reason').setDescription('Powód').setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('lock')
      .setDescription('Blokuje pisanie na kanale')
      .addChannelOption((o) => o.setName('channel').setDescription('Kanał (domyślnie bieżący)'))
      .addStringOption((o) => o.setName('reason').setDescription('Powód').setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('unlock')
      .setDescription('Odblokowuje pisanie na kanale')
      .addChannelOption((o) => o.setName('channel').setDescription('Kanał (domyślnie bieżący)'))
      .addStringOption((o) => o.setName('reason').setDescription('Powód').setMaxLength(500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('modlog')
      .setDescription('Pokazuje historię moderacji')
      .addUserOption((o) => o.setName('user').setDescription('Filtruj po użytkowniku'))
      .addIntegerOption((o) => o.setName('limit').setDescription('Ile wpisów pokazać (1-25)').setMinValue(1).setMaxValue(25)),
  );
  add(
    new SlashCommandBuilder()
      .setName('case')
      .setDescription('Pokazuje szczegóły sprawy moderacyjnej')
      .addIntegerOption((o) => o.setName('case_id').setDescription('Numer ID sprawy').setRequired(true).setMinValue(1)),
  );
  add(
    new SlashCommandBuilder()
      .setName('history')
      .setDescription('Pokazuje pełną historię użytkownika')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik').setRequired(true)),
  );
  add(
    new SlashCommandBuilder()
      .setName('note')
      .setDescription('Dodaje notatkę administracyjną do użytkownika')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik').setRequired(true))
      .addStringOption((o) => o.setName('text').setDescription('Treść notatki').setRequired(true).setMaxLength(1500)),
  );
  add(
    new SlashCommandBuilder()
      .setName('rank')
      .setDescription('Pokazuje kartę poziomu i statystyki gracza')
      .addUserOption((o) => o.setName('user').setDescription('Użytkownik (domyślnie Ty)')),
  );
  add(
    new SlashCommandBuilder()
      .setName('leaderboard')
      .setDescription('Ranking STREFA ROCKSTAR z paginacją')
      .addStringOption((o) =>
        o
          .setName('kategoria')
          .setDescription('Kategoria rankingu')
          .addChoices(...Object.entries(LEADERBOARD_CATEGORIES).map(([value, c]) => ({ name: c.label, value }))),
      ),
  );

  return defs;
}

function ts(ms) {
  return ms ? `<t:${Math.floor(ms / 1000)}:f>` : '—';
}

function caseLine(item) {
  const typeLabel = { warn: 'Ostrzeżenie', timeout: 'Timeout', kick: 'Kick', ban: 'Ban', roles_add: 'Role +', roles_remove: 'Role −' }[item.type] || item.type;
  const statusLabel = { active: 'aktywna', completed: 'zakończona', expired: 'wygasła', revoked: 'uchylona' }[item.status] || item.status;
  return `**${item.case_number}** • ${typeLabel} • ${statusLabel} • ${ts(item.created_at)}\nPowód: ${truncate(item.reason || 'brak', 160)}\nModerator: ${item.moderator_tag || item.moderator_id}`;
}

export function createCommandHandler(ctx) {
  const { moderation, store, guildId, settings, levels } = ctx;
  void levels;

  async function ensureMod(interaction, actor, action) {
    const { member } = await moderation.authorize(actor, action, interaction.member);
    return member;
  }

  async function handle(interaction) {
    if (!interaction.guildId || interaction.guildId !== guildId) {
      await interaction.reply({ content: 'Ten bot obsługuje tylko skonfigurowany serwer.', ephemeral: true }).catch(() => {});
      return;
    }
    const name = interaction.commandName;
    const modules = settings.get('bot').modules;
    if (name === 'rank' || name === 'leaderboard') {
      if (!modules.leveling) {
        await interaction.reply({ content: 'Moduł poziomów i XP jest obecnie wyłączony.', ephemeral: true }).catch(() => {});
        return;
      }
      await interaction.deferReply();
      try {
        if (name === 'rank') await handleRankCommand(interaction, ctx);
        else await handleLeaderboardCommand(interaction, ctx, interaction.options.getString('kategoria') || 'level', 1);
      } catch (error) {
        log.error(`Błąd komendy /${name}`, error);
        await interaction.editReply({ content: 'Wystąpił błąd podczas generowania odpowiedzi.' }).catch(() => {});
      }
      return;
    }
    if (!modules.moderation) {
      await interaction.reply({ content: 'Moduł moderacji jest obecnie wyłączony.', ephemeral: true }).catch(() => {});
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const actor = { id: interaction.user.id, tag: interaction.user.username, panel: false, member: interaction.member };
    const opt = (key) => interaction.options.get(key);
    const reason = () => opt('reason')?.value || '';

    try {
      switch (name) {
        case 'warn': {
          const result = await moderation.executeAction('warn', { userId: opt('user').id, reason: reason() }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'warnings': {
          await ensureMod(interaction, actor, 'note');
          const user = opt('user');
          const limit = opt('limit')?.value || 10;
          const data = listCases(store, guildId, { userId: user.id, type: 'warn', page: 1, limit });
          const body = data.items.length ? data.items.map(caseLine).join('\n\n') : 'Brak ostrzeżeń.';
          const embed = new EmbedBuilder()
            .setColor(0xf5b642)
            .setTitle(`Ostrzeżenia: ${user.username}`)
            .setDescription(truncate(body, 4000))
            .setFooter({ text: `Łącznie: ${data.total} • California Records` });
          await interaction.editReply({ embeds: [embed] });
          return;
        }
        case 'timeout': {
          const result = await moderation.executeAction('timeout', { userId: opt('user').id, durationMinutes: opt('minutes').value, reason: reason() }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'untimeout': {
          const result = await moderation.executeAction('untimeout', { userId: opt('user').id, reason: reason() || 'Zdjęcie timeoutu' }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'kick': {
          const result = await moderation.executeAction('kick', { userId: opt('user').id, reason: reason() }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'ban': {
          const result = await moderation.executeAction(
            'ban',
            { userId: opt('user').id, reason: reason(), durationDays: opt('days')?.value || 0, deleteMessageDays: opt('delete_days')?.value || 0 },
            actor,
          );
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'unban': {
          const result = await moderation.executeAction('unban', { userId: opt('user_id').value.trim(), reason: reason() || 'Unban' }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'purge': {
          const user = opt('user');
          const channel = opt('channel') || interaction.channel;
          const result = await moderation.executeAction(
            'purge',
            { channelId: channel.id, count: opt('count').value, userId: user?.id || null, reason: reason() || 'Czyszczenie wiadomości' },
            actor,
          );
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'slowmode': {
          const channel = opt('channel') || interaction.channel;
          const result = await moderation.executeAction('slowmode', { channelId: channel.id, seconds: opt('seconds').value, reason: reason() || 'Slowmode' }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'lock':
        case 'unlock': {
          const channel = opt('channel') || interaction.channel;
          const result = await moderation.executeAction(name, { channelId: channel.id, reason: reason() || (name === 'lock' ? 'Blokada kanału' : 'Odblokowanie kanału') }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        case 'modlog': {
          await ensureMod(interaction, actor, 'note');
          const user = opt('user');
          const limit = opt('limit')?.value || 15;
          const data = listCases(store, guildId, { userId: user?.id || null, page: 1, limit });
          const body = data.items.length ? data.items.map(caseLine).join('\n\n') : 'Brak wpisów moderacji.';
          const embed = new EmbedBuilder()
            .setColor(0xf5b642)
            .setTitle(user ? `Historia moderacji: ${user.username}` : 'Ostatnie działania moderacji')
            .setDescription(truncate(body, 4000))
            .setFooter({ text: `Łącznie: ${data.total} • California Records` });
          await interaction.editReply({ embeds: [embed] });
          return;
        }
        case 'case': {
          await ensureMod(interaction, actor, 'note');
          const item = getCaseDetail(store, guildId, opt('case_id').value);
          if (!item) {
            await interaction.editReply({ content: 'Nie znaleziono sprawy o podanym ID.' });
            return;
          }
          const meta = parseJson(item.metadata, {});
          const embed = new EmbedBuilder()
            .setColor(item.status === 'active' ? 0xf0506e : 0x8b8e99)
            .setTitle(`${item.case_number} • ${item.type}`)
            .addFields(
              { name: 'Użytkownik', value: `${item.user_tag}\n\`${item.user_id}\``, inline: true },
              { name: 'Moderator', value: `${item.moderator_tag}\n\`${item.moderator_id}\``, inline: true },
              { name: 'Status', value: item.status, inline: true },
              { name: 'Powód', value: truncate(item.reason || 'brak', 1024) },
              { name: 'Data', value: ts(item.created_at), inline: true },
              { name: 'Wygasa', value: item.expires_at ? ts(item.expires_at) : '—', inline: true },
              { name: 'Źródło', value: item.source, inline: true },
            );
          if (item.revoke_reason) embed.addFields({ name: 'Uchylenie / wygaśnięcie', value: truncate(item.revoke_reason, 1024) });
          if (item.notes?.length) {
            embed.addFields({ name: 'Notatki do sprawy', value: truncate(item.notes.map((n) => `• ${n.author_tag}: ${n.text}`).join('\n'), 1024) });
          }
          void meta;
          await interaction.editReply({ embeds: [embed] });
          return;
        }
        case 'history': {
          await ensureMod(interaction, actor, 'note');
          const user = opt('user');
          const row = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, user.id);
          const cases = listCases(store, guildId, { userId: user.id, page: 1, limit: 8 });
          const notes = store.all('SELECT * FROM user_notes WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 5', guildId, user.id);
          const active = store.get(
            "SELECT COUNT(*) AS count FROM cases WHERE guild_id = ? AND user_id = ? AND status = 'active' AND type IN ('warn','timeout','ban')",
            guildId,
            user.id,
          ).count;
          const body = cases.items.length ? cases.items.map(caseLine).join('\n\n') : 'Brak kar i działań moderacji.';
          const embed = new EmbedBuilder()
            .setColor(0x3dd6c6)
            .setTitle(`Karta użytkownika: ${displayNameOf(row) || user.username}`)
            .setThumbnail(user.displayAvatarURL({ size: 128 }))
            .addFields(
              { name: 'Poziom / XP', value: row ? `${row.level} • ${row.xp} XP` : 'brak danych', inline: true },
              { name: 'Aktywne kary', value: String(active), inline: true },
              { name: 'Dołączenie', value: row?.joined_at ? ts(row.joined_at) : '—', inline: true },
              { name: 'Historia kar i działań', value: truncate(body, 4000) },
            );
          if (notes.length) embed.addFields({ name: 'Notatki administracyjne', value: truncate(notes.map((n) => `• ${n.author_tag}: ${n.text}`).join('\n'), 1024) });
          await interaction.editReply({ embeds: [embed] });
          void levels;
          return;
        }
        case 'note': {
          const result = await moderation.executeAction('note', { userId: opt('user').id, text: opt('text').value }, actor);
          await interaction.editReply({ content: `✅ ${result.message}` });
          return;
        }
        default:
          await interaction.editReply({ content: 'Nieznana komenda.' });
      }
    } catch (error) {
      const message = error?.status ? error.message : 'Wystąpił nieoczekiwany błąd. Szczegóły zapisano w logach.';
      if (!error?.status) log.error(`Błąd komendy /${name}`, error);
      await interaction.editReply({ content: `❌ ${message}` }).catch(() => {});
    }
  }

  return { handle };
}
