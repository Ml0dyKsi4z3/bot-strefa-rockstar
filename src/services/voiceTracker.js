import { createLogger } from '../logger.js';
import { dayString } from '../lib/util.js';
import { handleLevelUp } from './levelingNotify.js';

const log = createLogger('voice-xp');
const TICK_MS = 15000;
const MAX_TICK_GAP_MS = 90 * 1000;

/**
 * Śledzi czas na kanałach głosowych, zapisuje sesje i przyznaje XP za VC.
 * Czas jest zapisywany zawsze; XP tylko gdy spełnione są warunki (min. osób, wykluczenia, mute/deaf).
 */
export class VoiceTracker {
  constructor({ client, store, settings, levels, guildId, runtime }) {
    this.client = client;
    this.store = store;
    this.settings = settings;
    this.levels = levels;
    this.guildId = guildId;
    this.runtime = runtime;
    this.states = new Map(); // userId -> { channelId, member }
    this.timer = null;
    this.running = false;
  }

  guild() {
    return this.client.guilds?.cache?.get(this.guildId) || null;
  }

  isBot(userId) {
    const state = this.states.get(userId);
    if (state?.member?.user?.bot) return true;
    const row = this.store.get('SELECT bot FROM users WHERE guild_id = ? AND user_id = ?', this.guildId, userId);
    return Boolean(row?.bot);
  }

  openSession(userId, channelId, at = Date.now()) {
    if (!userId || !channelId) return;
    this.closeSession(userId, 'switch', at);
    this.store.run(
      `INSERT INTO voice_sessions (guild_id, user_id, channel_id, started_at, last_tick_at, status) VALUES (?, ?, ?, ?, ?, 'open')`,
      this.guildId,
      userId,
      channelId,
      at,
      at,
    );
  }

  closeSession(userId, reason = 'left', at = Date.now()) {
    const session = this.store.get("SELECT * FROM voice_sessions WHERE guild_id = ? AND user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1", this.guildId, userId);
    if (!session) return null;
    this.store.run(
      "UPDATE voice_sessions SET status = 'closed', ended_at = ?, end_reason = ? WHERE id = ?",
      at,
      reason,
      session.id,
    );
    return session;
  }

  async onVoiceStateUpdate(oldState, newState) {
    try {
      if (!newState?.guild || newState.guild.id !== this.guildId) return;
      const member = newState.member || oldState.member;
      const userId = newState.id || member?.id;
      if (!userId || member?.user?.bot) return;
      const oldChannel = oldState?.channelId || null;
      const newChannel = newState.channelId || null;
      if (newChannel) this.states.set(userId, { channelId: newChannel, member });
      else this.states.delete(userId);
      if (oldChannel === newChannel) return;
      const now = Date.now();
      if (oldChannel && newChannel) {
        // Przeniesienie: zamknij starą sesję, otwórz nową (bez podwójnego naliczania).
        this.finalizeSession(userId, now, 'moved');
        this.openSession(userId, newChannel, now);
      } else if (newChannel) {
        this.openSession(userId, newChannel, now);
      } else if (oldChannel) {
        this.finalizeSession(userId, now, 'left');
      }
    } catch (error) {
      log.warn('Błąd obsługi zmiany kanału głosowego', { error: error.message });
    }
  }

  /** Rozlicza otwartą sesję do tej chwili (czas + statystyki + ewentualne XP). */
  finalizeSession(userId, at = Date.now(), reason = 'tick', session = null) {
    const open = session || this.store.get("SELECT * FROM voice_sessions WHERE guild_id = ? AND user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1", this.guildId, userId);
    if (!open) return null;
    const gap = Math.max(0, Math.min(MAX_TICK_GAP_MS, at - Number(open.last_tick_at || open.started_at)));
    if (gap <= 0) {
      if (reason !== 'tick') this.closeSession(userId, reason, at);
      return null;
    }
    const seconds = Math.round(gap / 1000);
    const result = this.awardTick(open, gap, seconds, at, reason === 'tick');
    if (reason !== 'tick') this.closeSession(userId, reason, at);
    return result;
  }

  /** Przetwarza jeden interwał sesji. Zwraca true, gdy przyznano XP. */
  awardTick(session, gapMs, seconds, at, isTick) {
    const { store, guildId, settings, levels } = this;
    const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, session.user_id);
    if (!user) {
      store.run("UPDATE voice_sessions SET last_tick_at = ? WHERE id = ?", at, session.id);
      return false;
    }
    const userRow = store.get('SELECT bot FROM users WHERE guild_id = ? AND user_id = ?', guildId, session.user_id);
    if (userRow?.bot) {
      store.run("UPDATE voice_sessions SET last_tick_at = ? WHERE id = ?", at, session.id);
      return false;
    }
    const ts = Date.now();
    const addedSeconds = Math.max(0, seconds);
    store.run(
      `UPDATE users SET voice_seconds = voice_seconds + ?, last_active_at = ?, updated_at = ?, leveling_joined_at = COALESCE(leveling_joined_at, ?) WHERE guild_id = ? AND user_id = ?`,
      addedSeconds,
      ts,
      ts,
      ts,
      guildId,
      session.user_id,
    );
    levels.addDailyActivity(session.user_id, dayString(at), { voiceSeconds: addedSeconds });

    const modules = settings.get('bot').modules;
    const lvl = settings.get('leveling');
    const newSeconds = Number(session.seconds || 0) + addedSeconds;
    let award = null;
    let paid = Number(session.paid_intervals || 0);
    if (modules.leveling && lvl.voiceEnabled && this.isEligibleForXp(session, lvl)) {
      const intervalSeconds = Math.max(10, Number(lvl.voiceIntervalSeconds) || 60);
      const dueIntervals = Math.max(0, Math.floor(newSeconds / intervalSeconds) - paid);
      if (dueIntervals > 0) {
        const base = dueIntervals * Math.max(1, Number(lvl.voiceXp) || 10);
        award = levels.awardActivityXp(session.user_id, base, 'voice', { reason: dueIntervals > 1 ? `Aktywność głosowa (${dueIntervals} interwałów)` : 'Aktywność głosowa' });
        paid += dueIntervals;
        store.run(
          'UPDATE voice_sessions SET seconds = ?, paid_intervals = ?, xp_awarded = xp_awarded + ?, last_tick_at = ? WHERE id = ?',
          newSeconds,
          paid,
          award?.gained || 0,
          at,
          session.id,
        );
        session.seconds = newSeconds;
        session.paid_intervals = paid;
        session.xp_awarded = Number(session.xp_awarded || 0) + (award?.gained || 0);
      } else {
        store.run('UPDATE voice_sessions SET seconds = ?, last_tick_at = ? WHERE id = ?', newSeconds, at, session.id);
        session.seconds = newSeconds;
      }
    } else {
      store.run('UPDATE voice_sessions SET seconds = ?, last_tick_at = ? WHERE id = ?', newSeconds, at, session.id);
      session.seconds = newSeconds;
    }
    if (award?.leveledUp) this.notifyLevelUp(award);
    return Boolean(award);
  }

  isEligibleForXp(session, lvl) {
    const guild = this.guild();
    if (!guild) return false;
    const channel = guild.channels?.cache?.get(session.channel_id);
    if (!channel) return false;
    if (guild.afkChannelId && guild.afkChannelId === session.channel_id) return false;
    if ((lvl.voiceExcludedChannels || []).includes(session.channel_id)) return false;
    const categoryId = channel.parentId || null;
    if (categoryId && (lvl.voiceExcludedCategories || []).includes(categoryId)) return false;
    const state = this.states.get(session.user_id);
    const member = state?.member || guild.members?.cache?.get(session.user_id);
    if (!member) return false;
    if ((lvl.excludedRoles || []).some((roleId) => member.roles?.cache?.has(roleId))) return false;
    if (lvl.voiceIgnoreMuted && (member.voice?.mute || member.voice?.selfMute || member.voice?.serverMute || state?.member?.voice?.mute)) return false;
    if (lvl.voiceIgnoreDeafened && (member.voice?.deaf || member.voice?.selfDeaf || member.voice?.serverDeaf)) return false;
    // Liczba prawdziwych użytkowników na kanale (bez botów).
    let real = 0;
    for (const [uid, st] of this.states) {
      if (st.channelId !== session.channel_id) continue;
      const m = st.member || guild.members?.cache?.get(uid);
      if (m?.user?.bot) continue;
      if (this.isBot(uid)) continue;
      real += 1;
    }
    const minUsers = Math.max(1, Number(lvl.voiceMinUsers) || 2);
    return real >= minUsers;
  }

  notifyLevelUp(award) {
    const guild = this.guild();
    const member = guild?.members?.cache?.get(award.user?.user_id || award.user?.id);
    if (!guild || !member) return;
    const state = this.states.get(member.id);
    const fallback = state ? guild.channels?.cache?.get(state.channelId) : null;
    handleLevelUp({ runtime: this.runtime, guild, member, result: award, fallbackChannel: fallback }).catch((error) => log.warn('Błąd powiadomienia o awansie (VC)', { error: error.message }));
  }

  tick() {
    if (this.running) return;
    this.running = true;
    try {
      const rows = this.store.all("SELECT * FROM voice_sessions WHERE guild_id = ? AND status = 'open'", this.guildId);
      const live = new Set();
      for (const session of rows) {
        const state = this.states.get(session.user_id);
        if (!state || !state.channelId) {
          // Użytkownik wyszedł z VC, gdy bot nie dostał zdarzenia — zamknij sesję.
          this.finalizeSession(session.user_id, Date.now(), 'stale', session);
          continue;
        }
        live.add(session.user_id);
        if (state.channelId !== session.channel_id) {
          // Kanał się zmienił bez zdarzenia — przenieś sesję.
          this.finalizeSession(session.user_id, Date.now(), 'moved', session);
          this.openSession(session.user_id, state.channelId, Date.now());
          continue;
        }
        this.finalizeSession(session.user_id, Date.now(), 'tick', session);
      }
      // Osoby obecne na VC bez sesji (np. po restarcie) — otwórz sesję.
      for (const [userId, state] of this.states) {
        if (!state.channelId || live.has(userId)) continue;
        if (this.isBot(userId)) continue;
        this.openSession(userId, state.channelId, Date.now());
      }
    } catch (error) {
      log.warn('Błąd pętli XP głosowego', { error: error.message });
    } finally {
      this.running = false;
    }
  }

  /** Po restarcie: rozlicz otwarte sesje i odbuduj stan z serwera. */
  async recover() {
    const now = Date.now();
    const rows = this.store.all("SELECT * FROM voice_sessions WHERE guild_id = ? AND status = 'open'", this.guildId);
    const guild = this.guild();
    for (const session of rows) {
      // Rozlicz przerwany czas (max 90 s przed restartem, żeby nie doliczać czasu offline).
      this.finalizeSession(session.user_id, now, 'restart', session);
    }
    if (!guild) return;
    this.states.clear();
    try {
      const channels = [...(guild.channels?.cache?.values?.() || [])].filter((c) => c.isVoiceBased?.());
      for (const channel of channels) {
        for (const member of channel.members?.values?.() || []) {
          if (member.user?.bot) continue;
          this.states.set(member.id, { channelId: channel.id, member });
        }
      }
    } catch (error) {
      log.warn('Nie udało się odbudować stanu kanałów głosowych', { error: error.message });
    }
    for (const [userId, state] of this.states) this.openSession(userId, state.channelId, now);
    log.info(`Odtworzono sesje głosowe po starcie: ${this.states.size}`);
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
