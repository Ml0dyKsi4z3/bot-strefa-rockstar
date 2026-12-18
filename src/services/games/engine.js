import { GAME_KEYS, GAME_META } from '../../lib/defaults.js';
import { HttpError, firstLetter, lastLetter, parseJson, truncate } from '../../lib/util.js';
import { createLogger } from '../../logger.js';
import {
  checkCountingMove,
  checkDokonczAnswer,
  checkJamnikMove,
  checkSkojarzenieMove,
} from './rules.js';
import { assessRelation, isAiConfigured } from './ai.js';

const log = createLogger('games');

function fill(template, values) {
  return String(template || '').replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '') : match,
  );
}

export class GameEngine {
  constructor({ client, store, settings, logs, moderation, guildId }) {
    this.client = client;
    this.store = store;
    this.settings = settings;
    this.logs = logs;
    this.moderation = moderation;
    this.guildId = guildId;
    this.queues = new Map();
    this.tickTimer = null;
    this.ticking = false;
  }

  guild() {
    return this.client?.guilds?.cache?.get(this.guildId) || null;
  }

  gamesConfig(fresh = false) {
    return this.settings.get('games', { fresh });
  }

  findGameForChannel(channelId) {
    if (!this.settings.get('bot').modules.games) return null;
    const games = this.gamesConfig();
    for (const game of GAME_KEYS) {
      const cfg = games[game];
      if (cfg?.enabled && cfg.channelId === channelId) return { game, cfg };
    }
    return null;
  }

  async getChannel(cfg) {
    if (!cfg?.channelId) return null;
    const guild = this.guild();
    if (!guild) return null;
    const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') return null;
    return channel;
  }

  defaultState(game, cfg) {
    const base = { channelId: cfg.channelId, startedAt: Date.now() };
    if (game === 'jamnik') return { ...base, lastWord: null, lastUserId: null, moves: 0 };
    if (game === 'skojarzenia') return { ...base, lastWord: null, lastUserId: null, usedWords: [], moves: 0 };
    if (game === 'liczenie') return { ...base, current: 0, lastUserId: null, moves: 0 };
    return {
      ...base,
      status: 'waiting',
      promptId: null,
      prompt: '',
      expected: [],
      collected: [],
      round: 0,
      deadlineAt: null,
      nextRoundAt: null,
      winnerId: null,
      completedText: null,
      lastPromptId: null,
    };
  }

  getRow(game) {
    return this.store.get('SELECT * FROM game_states WHERE guild_id = ? AND game = ?', this.guildId, game);
  }

  loadState(game, cfg) {
    const row = this.getRow(game);
    if (row && row.channel_id === cfg.channelId) {
      return { ...this.defaultState(game, cfg), ...parseJson(row.state, {}) };
    }
    return this.defaultState(game, cfg);
  }

  saveState(game, cfg, state) {
    const value = { ...state, channelId: cfg.channelId };
    this.store.run(
      `INSERT INTO game_states (guild_id, game, channel_id, state, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, game) DO UPDATE SET channel_id = excluded.channel_id, state = excluded.state, updated_at = excluded.updated_at`,
      this.guildId,
      game,
      cfg.channelId,
      JSON.stringify(value),
      Date.now(),
    );
    return value;
  }

  history(game, cfg, member, action, input, correct, details = {}) {
    this.store.run(
      `INSERT INTO game_history (guild_id, game, channel_id, user_id, user_tag, action, input, correct, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      this.guildId,
      game,
      cfg.channelId || null,
      member?.id || null,
      member?.user?.username || member?.user?.tag || null,
      action,
      input === null || input === undefined ? null : truncate(String(input), 500),
      correct ? 1 : 0,
      JSON.stringify(details),
      Date.now(),
    );
  }

  enqueue(channelId, task) {
    const key = `${this.guildId}:${channelId}`;
    const previous = this.queues.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    this.queues.set(key, next);
    next.finally(() => {
      if (this.queues.get(key) === next) this.queues.delete(key);
    }).catch(() => {});
    return next;
  }

  async handleMessage(message, member) {
    const found = this.findGameForChannel(message.channelId);
    if (!found) return { handled: false };
    const { cfg } = found;
    if (cfg.moderatorBypass && this.moderation.isModerator(member)) {
      return { handled: true, accepted: false, bypassed: true };
    }
    return this.enqueue(message.channelId, async () => {
      const fresh = this.findGameForChannel(message.channelId);
      if (!fresh) return { handled: true, accepted: false };
      if (fresh.cfg.moderatorBypass && this.moderation.isModerator(member)) {
        return { handled: true, accepted: false, bypassed: true };
      }
      if (fresh.game === 'jamnik') return this.handleJamnik(message, member, fresh.cfg);
      if (fresh.game === 'skojarzenia') return this.handleSkojarzenia(message, member, fresh.cfg);
      if (fresh.game === 'liczenie') return this.handleLiczenie(message, member, fresh.cfg);
      if (fresh.game === 'dokoncz') return this.handleDokoncz(message, member, fresh.cfg);
      return { handled: true, accepted: false };
    });
  }

  async sendTemp(channel, content, seconds, mentionUserId = null) {
    if (!channel || !content) return null;
    try {
      const msg = await channel.send({
        content: truncate(content, 1900),
        allowedMentions: mentionUserId ? { users: [mentionUserId], parse: [] } : { parse: [] },
      });
      this.logs.suppressMessage(msg.id);
      setTimeout(() => msg.delete().catch(() => {}), Math.max(2, Number(seconds) || 8) * 1000).unref?.();
      return msg;
    } catch (error) {
      log.warn('Nie udało się wysłać komunikatu gry', { error: error.message });
      return null;
    }
  }

  async deleteInvalid(message) {
    this.logs.suppressMessage(message.id);
    try {
      await message.delete();
    } catch {
      // Wiadomość mogła już zostać usunięta.
    }
  }

  async reject(game, message, member, cfg, { text, reason, input, details = {} }) {
    await this.deleteInvalid(message);
    await this.sendTemp(message.channel, text, cfg.errorDeleteSeconds, member.id);
    this.history(game, cfg, member, 'rejected', input ?? message.content, 0, { reason, ...details });
    return { handled: true, accepted: false, reason };
  }

  async handleJamnik(message, member, cfg) {
    const game = 'jamnik';
    const state = this.loadState(game, cfg);
    const check = checkJamnikMove({
      text: message.content,
      lastWord: state.lastWord,
      minLength: cfg.minLength,
      allowRepeatedWords: cfg.allowRepeatedWords,
    });
    if (!check.ok) {
      let template = cfg.errorMessage;
      if (!state.lastWord && check.reason === 'not_single_word') {
        template = '❌ {user}, pierwsze słowo musi być jednym słowem (minimum {minLength} litery, bez spacji i cyfr).';
      } else if (check.reason === 'repeated_word') {
        template = '❌ {user}, nie możesz powtórzyć tego samego słowa. Ostatnie słowo: **{lastWord}**.';
      } else if (check.reason === 'not_single_word') {
        template = '❌ {user}, wpisz tylko jedno słowo. Ostatnie słowo: **{lastWord}**, następna litera: **{letter}**.';
      }
      const text = fill(template, {
        user: `<@${member.id}>`,
        letter: check.expectedLetter || '*',
        lastWord: state.lastWord || '—',
        minLength: cfg.minLength,
      });
      return this.reject(game, message, member, cfg, {
        text,
        reason: check.reason,
        details: { lastWord: state.lastWord, expectedLetter: check.expectedLetter, actualLetter: check.actualLetter || null },
      });
    }
    const previousWord = state.lastWord;
    state.lastWord = check.word;
    state.lastUserId = member.id;
    state.moves = (Number(state.moves) || 0) + 1;
    state.usedAt = Date.now();
    this.saveState(game, cfg, state);
    this.history(game, cfg, member, 'accepted', check.word, 1, {
      previousWord,
      nextLetter: lastLetter(check.word),
    });
    return { handled: true, accepted: true };
  }

  async handleSkojarzenia(message, member, cfg) {
    const game = 'skojarzenia';
    const state = this.loadState(game, cfg);
    const check = checkSkojarzenieMove({
      text: message.content,
      lastWord: state.lastWord,
      usedWords: state.usedWords,
      minLength: 2,
    });
    if (!check.ok) {
      const text = fill(cfg.errorMessage, {
        user: `<@${member.id}>`,
        lastWord: state.lastWord || '—',
      });
      return this.reject(game, message, member, cfg, {
        text,
        reason: check.reason,
        details: { lastWord: state.lastWord, word: check.word || null },
      });
    }

    if (state.lastWord && cfg.mode === 'ai') {
      const assessment = await assessRelation(state.lastWord, check.word);
      const threshold = Math.max(0.9, Number(cfg.aiMinConfidence) || 0.9);
      if (assessment.related === false && assessment.confidence >= threshold) {
        const text = fill(cfg.unrelatedMessage || cfg.errorMessage, {
          user: `<@${member.id}>`,
          lastWord: state.lastWord,
        });
        return this.reject(game, message, member, cfg, {
          text,
          reason: 'ai_unrelated',
          details: { lastWord: state.lastWord, confidence: assessment.confidence, aiReason: assessment.reason },
        });
      }
    }

    const isStart = !state.lastWord;
    state.usedWords = [...(state.usedWords || []), check.word];
    state.lastWord = check.word;
    state.lastUserId = member.id;
    state.moves = (Number(state.moves) || 0) + 1;
    state.usedAt = Date.now();
    this.saveState(game, cfg, state);
    this.history(game, cfg, member, isStart ? 'start' : 'accepted', check.word, 1, {
      previousWord: check.previousWord || null,
    });
    return { handled: true, accepted: true };
  }

  async handleLiczenie(message, member, cfg) {
    const game = 'liczenie';
    const state = this.loadState(game, cfg);
    const check = checkCountingMove({
      text: message.content,
      current: state.current,
      lastUserId: state.lastUserId,
      userId: member.id,
      preventSameUserTwice: cfg.preventSameUserTwice,
    });
    if (!check.ok) {
      let text;
      if (check.reason === 'same_user') {
        text = `❌ <@${member.id}>, nie możesz liczyć dwa razy pod rząd. Następna liczba to **${check.expected}**.`;
      } else {
        text = fill(cfg.errorMessage, {
          user: `<@${member.id}>`,
          expected: check.expected,
          last: state.current,
        });
      }
      return this.reject(game, message, member, cfg, {
        text,
        reason: check.reason,
        details: { expected: check.expected, parsed: check.value ?? null, current: state.current },
      });
    }
    state.current = check.value;
    state.lastUserId = member.id;
    state.moves = (Number(state.moves) || 0) + 1;
    state.usedAt = Date.now();
    this.saveState(game, cfg, state);
    const milestone = (cfg.milestones || []).includes(state.current);
    this.history(game, cfg, member, 'accepted', String(check.value), 1, { next: check.next, milestone });
    if (milestone) {
      await this.sendTemp(message.channel, `🔢 **${state.current}**! Następna liczba: **${state.current + 1}**.`, cfg.errorDeleteSeconds);
      this.logs.log({
        type: 'game',
        actorId: member.id,
        actorTag: member.user?.username || member.id,
        channelId: message.channelId,
        summary: `Liczenie: osiągnięto próg ${state.current}`,
        details: { Gra: GAME_META.liczenie.name, Wynik: String(state.current), Kanał: `<#${message.channelId}>` },
      });
    }
    return { handled: true, accepted: true, milestone };
  }

  prompts(activeOnly = true) {
    const rows = this.store.all(
      `SELECT * FROM game_prompts WHERE guild_id = ? AND game = 'dokoncz' ${activeOnly ? 'AND active = 1' : ''} ORDER BY id DESC`,
      this.guildId,
    );
    return rows.map((row) => ({ ...row, expected: parseJson(row.expected, []) }));
  }

  async startNewRound(cfg, state, { promptId = null, actor = null, actorTag = 'System', announce = true } = {}) {
    const prompts = this.prompts(true);
    let prompt = null;
    if (promptId) {
      prompt = prompts.find((p) => p.id === Number(promptId));
      if (!prompt) throw new HttpError(404, 'Nie znaleziono aktywnego promptu o podanym ID.');
    } else if (prompts.length > 0) {
      const candidates = prompts.length > 1 ? prompts.filter((p) => p.id !== state.lastPromptId) : prompts;
      prompt = candidates[Math.floor(Math.random() * candidates.length)];
    }
    if (!prompt) throw new HttpError(400, 'Brak aktywnych tekstów do gry „Dokończ tekst”. Dodaj prompt w panelu.');

    const now = Date.now();
    const next = {
      ...this.defaultState('dokoncz', cfg),
      ...state,
      channelId: cfg.channelId,
      status: 'active',
      promptId: prompt.id,
      prompt: prompt.prompt,
      expected: prompt.expected || [],
      collected: [],
      round: (Number(state.round) || 0) + 1,
      startedAt: now,
      deadlineAt: now + Math.max(15, Number(cfg.responseTimeSeconds) || 180) * 1000,
      nextRoundAt: null,
      winnerId: null,
      completedText: null,
      lastPromptId: prompt.id,
    };
    this.saveState('dokoncz', cfg, next);
    if (announce) {
      const channel = await this.getChannel(cfg);
      if (channel) {
        const instructions = next.expected.length
          ? 'Dopisz poprawne zakończenie zdania.'
          : 'Dopisz kolejny fragment tekstu (maksymalnie 15 słów).';
        try {
          await channel.send({
            content: `✍️ **Dokończ tekst — runda ${next.round}** (${cfg.responseTimeSeconds} s)`,
            embeds: [
              {
                color: 0xa78bfa,
                description: `**${truncate(next.prompt, 1500)}**\n\n${instructions}`,
                footer: { text: 'California Records • Dokończ tekst' },
                timestamp: new Date(now).toISOString(),
              },
            ],
            allowedMentions: { parse: [] },
          });
        } catch (error) {
          log.warn('Nie udało się ogłosić rundy Dokończ tekst', { error: error.message });
        }
      }
      this.logs.log({
        type: 'game',
        actorId: actor?.id || null,
        actorTag,
        channelId: cfg.channelId,
        summary: `Dokończ tekst: rozpoczęto rundę ${next.round}`,
        details: { Gra: GAME_META.dokoncz.name, Runda: String(next.round), Prompt: truncate(next.prompt, 200) },
      });
    }
    return next;
  }

  async finishDokoncz(cfg, state, { outcome, member = null, completion = null }) {
    const channel = await this.getChannel(cfg);
    const now = Date.now();
    state.status = 'finished';
    state.finishedAt = now;
    state.winnerId = member?.id || null;
    state.nextRoundAt = cfg.autoNext ? now + Math.max(2, Number(cfg.autoNextDelaySeconds) || 8) * 1000 : null;
    if (outcome === 'completed' && completion) {
      state.collected = [...(state.collected || []), completion];
    }
    let content = outcome === 'completed'
      ? fill(cfg.successMessage, { user: `<@${member.id}>`, username: member.user?.username || member.id })
      : cfg.timeoutMessage;
    if (outcome === 'completed' && (state.expected || []).length > 0) {
      state.completedText = `${state.prompt} ${completion}`;
    } else if ((state.collected || []).length > 0) {
      state.completedText = `${state.prompt} ${state.collected.join(' ')}`;
    } else {
      state.completedText = null;
    }
    if ((state.collected || []).length === 0 && outcome === 'timeout') {
      content = `${cfg.timeoutMessage} Nikt nie zdążył dopisać dokończenia.`;
    }
    this.saveState('dokoncz', cfg, state);
    if (channel) {
      const embeds = state.completedText
        ? [{
            color: 0xa78bfa,
            title: outcome === 'completed' ? 'Dokończony tekst' : 'Tekst po czasie',
            description: truncate(state.completedText, 4000),
            footer: { text: `Runda ${state.round} • California Records` },
            timestamp: new Date(now).toISOString(),
          }]
        : [];
      try {
        await channel.send({
          content: truncate(content, 1900),
          embeds,
          allowedMentions: { users: member ? [member.id] : [], parse: [] },
        });
      } catch (error) {
        log.warn('Nie udało się wysłać podsumowania rundy', { error: error.message });
      }
    }
    this.history('dokoncz', cfg, member, outcome === 'completed' ? 'round_completed' : 'round_timeout', completion || '', outcome === 'completed' ? 1 : 0, {
      promptId: state.promptId,
      collected: state.collected,
      completedText: state.completedText,
    });
    this.logs.log({
      type: 'game',
      actorId: member?.id || null,
      actorTag: member?.user?.username || 'System',
      channelId: cfg.channelId,
      summary: outcome === 'completed'
        ? `Dokończ tekst: rundę ${state.round} wygrał ${member?.user?.username || member?.id}`
        : `Dokończ tekst: runda ${state.round} zakończona po czasie`,
      details: { Gra: GAME_META.dokoncz.name, Runda: String(state.round), Wynik: truncate(state.completedText || 'brak dokończenia', 300) },
    });
    return state;
  }

  async handleDokoncz(message, member, cfg) {
    const game = 'dokoncz';
    let state = this.loadState(game, cfg);
    if (state.status !== 'active') {
      return this.reject(game, message, member, cfg, {
        text: fill(cfg.errorMessage, { user: `<@${member.id}>` }),
        reason: state.status === 'finished' ? 'round_finished' : 'no_active_round',
        details: { roundStatus: state.status || 'waiting' },
      });
    }
    if (Date.now() > Number(state.deadlineAt || 0)) {
      await this.finishDokoncz(cfg, state, { outcome: 'timeout' });
      return this.reject(game, message, member, cfg, {
        text: fill(cfg.errorMessage, { user: `<@${member.id}>` }),
        reason: 'round_expired',
      });
    }
    const check = checkDokonczAnswer({
      text: message.content,
      prompt: state.prompt,
      expected: state.expected || [],
      collected: state.collected || [],
    });
    if (!check.ok) {
      return this.reject(game, message, member, cfg, {
        text: fill(cfg.errorMessage, { user: `<@${member.id}>` }),
        reason: check.reason,
        details: { promptId: state.promptId, round: state.round },
      });
    }
    if (check.completes) {
      this.history(game, cfg, member, 'accepted', check.completion, 1, { promptId: state.promptId, round: state.round });
      state = await this.finishDokoncz(cfg, state, { outcome: 'completed', member, completion: check.completion });
      return { handled: true, accepted: true, roundCompleted: true };
    }
    state.collected = [...(state.collected || []), check.completion];
    state.moves = (Number(state.moves) || 0) + 1;
    state.usedAt = Date.now();
    this.saveState(game, cfg, state);
    this.history(game, cfg, member, 'accepted', check.completion, 1, { promptId: state.promptId, round: state.round });
    return { handled: true, accepted: true };
  }

  async announce(cfg, content) {
    const channel = await this.getChannel(cfg);
    if (!channel) return;
    try {
      await channel.send({ content: truncate(content, 1900), allowedMentions: { parse: [] } });
    } catch (error) {
      log.warn('Nie udało się wysłać komunikatu startu gry', { error: error.message });
    }
  }

  async resetGame(game, actor = {}, { promptId = null } = {}) {
    if (!GAME_KEYS.includes(game)) throw new HttpError(400, 'Nieznana gra.');
    const cfg = this.gamesConfig(true)[game];
    if (!cfg.channelId) throw new HttpError(400, 'Najpierw przypisz kanał do tej gry.');
    const channel = await this.getChannel(cfg);
    if (!channel) throw new HttpError(400, 'Kanał gry nie istnieje lub bot nie ma do niego dostępu.');
    const actorTag = actor.tag || 'Panel';
    const current = this.loadState(game, cfg);
    if (game === 'dokoncz') {
      const next = await this.startNewRound(cfg, current, { promptId, actor, actorTag, announce: true });
      this.history(game, cfg, { id: actor.id || null, user: { username: actorTag } }, 'reset', promptId ? `prompt:${promptId}` : 'nowa runda', 1, { round: next.round });
      return { state: next, message: `Rozpoczęto rundę ${next.round} gry Dokończ tekst.` };
    }
    const state = this.defaultState(game, cfg);
    state.startedAt = Date.now();
    this.saveState(game, cfg, state);
    const intro = {
      jamnik: '🐕 **Jamnik** — nowa runda! Napisz pierwsze słowo. Kolejne słowo musi zaczynać się na literę, na której skończyło się poprzednie.',
      skojarzenia: '💭 **Skojarzenia** — nowa runda! Napisz pierwsze słowo, a kolejni gracze dodają skojarzenia. Bez powtórek.',
      liczenie: '🔢 **Liczenie** — nowa runda! Zaczynamy od **1**. Nie pomijaj liczb i nie pisz dwóch liczb pod rząd.',
    }[game];
    await this.announce(cfg, intro);
    this.history(game, cfg, { id: actor.id || null, user: { username: actorTag } }, 'reset', null, 1, {});
    this.logs.log({
      type: 'game',
      actorId: actor.id || null,
      actorTag,
      channelId: cfg.channelId,
      summary: `Gra ${GAME_META[game].name}: zresetowano rozgrywkę`,
      details: { Gra: GAME_META[game].name, Kanał: `<#${cfg.channelId}>` },
    });
    return { state, message: `Zresetowano grę ${GAME_META[game].name}.` };
  }

  start() {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => {
      this.tick().catch((error) => log.error('Błąd cykla gier', error));
    }, 1500);
  }

  stop() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
  }

  async tick() {
    if (this.ticking || !this.client?.isReady?.()) return;
    if (!this.settings.get('bot').modules.games) return;
    this.ticking = true;
    try {
      const games = this.gamesConfig();
      const cfg = games.dokoncz;
      if (!cfg?.enabled || !cfg.channelId) return;
      const row = this.getRow('dokoncz');
      if (!row || row.channel_id !== cfg.channelId) return;
      let state = { ...this.defaultState('dokoncz', cfg), ...parseJson(row.state, {}) };
      const now = Date.now();
      if (state.status === 'active' && state.deadlineAt && now > state.deadlineAt) {
        await this.enqueue(cfg.channelId, async () => {
          const freshRow = this.getRow('dokoncz');
          if (!freshRow || freshRow.channel_id !== cfg.channelId) return;
          const freshState = { ...this.defaultState('dokoncz', cfg), ...parseJson(freshRow.state, {}) };
          if (freshState.status === 'active' && freshState.deadlineAt && Date.now() > freshState.deadlineAt) {
            await this.finishDokoncz(cfg, freshState, { outcome: 'timeout' });
          }
        });
      } else if (state.status === 'finished' && state.nextRoundAt && now >= state.nextRoundAt && cfg.autoNext) {
        await this.enqueue(cfg.channelId, async () => {
          const freshRow = this.getRow('dokoncz');
          if (!freshRow || freshRow.channel_id !== cfg.channelId) return;
          const freshState = { ...this.defaultState('dokoncz', cfg), ...parseJson(freshRow.state, {}) };
          if (freshState.status === 'finished' && freshState.nextRoundAt && Date.now() >= freshState.nextRoundAt && cfg.autoNext) {
            await this.startNewRound(cfg, freshState, { actorTag: 'System', announce: true });
          }
        });
      }
      void state;
    } finally {
      this.ticking = false;
    }
  }

  async initializeOnReady() {
    const games = this.gamesConfig(true);
    const guild = this.guild();
    if (!guild) return;
    for (const game of GAME_KEYS) {
      const cfg = games[game];
      if (!cfg?.channelId) continue;
      const channel = await this.getChannel(cfg);
      if (!channel) continue;
      const row = this.getRow(game);
      if (!row || row.channel_id !== cfg.channelId) {
        if (game === 'dokoncz' && cfg.enabled) {
          try {
            await this.startNewRound(cfg, this.defaultState('dokoncz', cfg), { actorTag: 'System', announce: true });
          } catch (error) {
            log.warn('Nie rozpoczęto rundy Dokończ tekst po starcie', { error: error.message });
          }
        } else {
          this.saveState(game, cfg, this.defaultState(game, cfg));
        }
      } else if (game === 'dokoncz' && cfg.enabled) {
        const state = { ...this.defaultState('dokoncz', cfg), ...parseJson(row.state, {}) };
        if (state.status === 'waiting') {
          try {
            await this.startNewRound(cfg, state, { actorTag: 'System', announce: true });
          } catch (error) {
            log.warn('Nie rozpoczęto rundy Dokończ tekst po starcie', { error: error.message });
          }
        }
      }
    }
  }

  gameView(game, { withPrompts = false } = {}) {
    const cfg = this.gamesConfig(true)[game];
    if (!cfg) return null;
    const row = this.getRow(game);
    let state;
    if (row && row.channel_id === cfg.channelId) state = { ...this.defaultState(game, cfg), ...parseJson(row.state, {}) };
    else state = this.defaultState(game, cfg);
    const extra = {};
    if (game === 'jamnik') extra.expectedLetter = state.lastWord ? lastLetter(state.lastWord) : null;
    if (game === 'liczenie') extra.nextExpected = (Number(state.current) || 0) + 1;
    if (game === 'dokoncz') {
      extra.remainingSeconds = state.status === 'active' && state.deadlineAt ? Math.max(0, Math.ceil((state.deadlineAt - Date.now()) / 1000)) : 0;
      extra.nextRoundInSeconds = state.status === 'finished' && state.nextRoundAt ? Math.max(0, Math.ceil((state.nextRoundAt - Date.now()) / 1000)) : 0;
    }
    if (game === 'skojarzenia') extra.aiConfigured = isAiConfigured();
    const out = {
      game,
      meta: GAME_META[game],
      config: cfg,
      state: {
        ...state,
        lastWord: state.lastWord || null,
        letter: game === 'jamnik' && state.lastWord ? firstLetter(state.lastWord) : undefined,
      },
      extra,
      updatedAt: row?.updated_at || null,
    };
    if (withPrompts) out.prompts = this.prompts(false);
    return out;
  }

  handleConfigChange(game, oldCfg, newCfg) {
    if (!GAME_KEYS.includes(game)) return;
    if ((oldCfg?.channelId || null) !== (newCfg?.channelId || null)) {
      const row = this.getRow(game);
      if (row) this.store.run('DELETE FROM game_states WHERE guild_id = ? AND game = ?', this.guildId, game);
    }
  }
}
