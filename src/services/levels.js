import { clamp, now as currentTime, parseJson, toInt } from '../lib/util.js';
import { LEVEL_RANKS, LEVEL_THRESHOLDS } from '../lib/leveling.js';

function thresholdsOf(leveling) {
  const list = Array.isArray(leveling?.thresholds) && leveling.thresholds.length ? leveling.thresholds : LEVEL_THRESHOLDS;
  return list.map((v) => Math.max(0, Math.round(Number(v) || 0)));
}

export function maxLevel(leveling) {
  return Math.max(1, thresholdsOf(leveling).length || 30);
}

/** Łączny XP wymagany do osiągnięcia poziomu (poziomy od 1). */
export function xpForLevel(level, leveling) {
  const n = Math.floor(Number(level) || 0);
  if (n <= 1) return 0;
  const t = thresholdsOf(leveling);
  if (n <= t.length) return t[n - 1];
  // Poza skonfigurowaną tabelą: liniowe przedłużenie ostatniego progu (gdy administrator doda więcej poziomów).
  const last = t[t.length - 1];
  const prev = t.length > 1 ? t[t.length - 2] : Math.max(1, last);
  return last + (n - t.length) * Math.max(1, last - prev);
}

/** Najwyższy osiągnięty poziom (od 1 do maksymalnego skonfigurowanego). */
export function levelForXp(xp, leveling) {
  const value = Math.max(0, Number(xp) || 0);
  const t = thresholdsOf(leveling);
  let level = 1;
  for (let i = 1; i < t.length; i += 1) {
    if (t[i] <= value) level = i + 1;
    else break;
  }
  return level;
}

export function xpProgress(xp, level, leveling) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  const max = maxLevel(leveling);
  const current = xpForLevel(lvl, leveling);
  if (lvl >= max) {
    return { currentLevelXp: current, nextLevelXp: current, intoLevel: Math.max(0, xp - current), needed: 0, percent: 100, maxLevel: true };
  }
  const next = xpForLevel(lvl + 1, leveling);
  const span = Math.max(1, next - current);
  return {
    currentLevelXp: current,
    nextLevelXp: next,
    intoLevel: Math.max(0, xp - current),
    needed: Math.max(0, next - xp),
    percent: clamp(Math.round(((xp - current) / span) * 100), 0, 100),
    maxLevel: false,
  };
}

export function nextLevelXp(xp, leveling) {
  return xpForLevel(levelForXp(xp, leveling) + 1, leveling);
}

export class LevelService {
  constructor(store, settings, guildId) {
    this.store = store;
    this.settings = settings;
    this.guildId = guildId;
  }

  leveling() {
    return this.settings.get('leveling');
  }

  xpForLevel(level) {
    return xpForLevel(level, this.leveling());
  }

  levelForXp(xp) {
    return levelForXp(xp, this.leveling());
  }

  getUser(userId) {
    return this.store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', this.guildId, userId);
  }

  /** Lista rang poziomów z tabeli level_ranks (z uzupełnieniem domyślnymi). */
  listLevelRanks({ fresh = true } = {}) {
    const rows = this.store.all('SELECT * FROM level_ranks WHERE guild_id = ? ORDER BY level ASC', this.guildId);
    const byLevel = new Map(rows.map((r) => [r.level, r]));
    const leveling = this.settings.get('leveling', { fresh });
    const t = thresholdsOf(leveling);
    const count = Math.max(30, t.length, rows.length);
    const out = [];
    for (let level = 1; level <= count; level += 1) {
      const def = LEVEL_RANKS[level - 1] || { name: `Poziom ${level}`, color: '#94A3B8', icon: '⭐' };
      const row = byLevel.get(level);
      out.push({
        level,
        xpRequired: t[level - 1] ?? (row ? row.xp_required : xpForLevel(level, leveling)),
        xp_required: t[level - 1] ?? (row ? row.xp_required : xpForLevel(level, leveling)),
        name: row?.name ?? def.name,
        color: row?.color ?? def.color,
        icon: row?.icon ?? def.icon,
        roleId: row?.role_id ?? null,
        role_id: row?.role_id ?? null,
        updatedAt: row?.updated_at ?? null,
      });
    }
    return out;
  }

  levelRank(level) {
    const lvl = Math.max(1, Math.floor(Number(level) || 1));
    const ranks = this.listLevelRanks();
    return ranks.find((r) => r.level === lvl) || ranks[ranks.length - 1];
  }

  progressFor(xp, level) {
    return xpProgress(xp, level, this.leveling());
  }

  getUserRank(userId) {
    const row = this.store.get(
      `SELECT rank FROM (
         SELECT user_id, RANK() OVER (ORDER BY xp DESC, user_id ASC) AS rank
         FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0
       ) WHERE user_id = ?`,
      this.guildId,
      userId,
    );
    return row ? Number(row.rank) : null;
  }

  /** Rangi Discord z tabeli level_ranks (zgodnie z flagą autoAssignRoles). */
  levelRoleIdsForXp(xp) {
    const leveling = this.leveling();
    if (!leveling.autoAssignRoles) return [];
    const xpValue = Math.max(0, Number(xp) || 0);
    const ranks = this.listLevelRanks().filter((r) => r.roleId && r.level > 1);
    const eligible = ranks.filter((r) => r.xp_required <= xpValue);
    if (!eligible.length) return [];
    if (leveling.stackRewards === false) return [eligible[eligible.length - 1].roleId];
    return [...new Set(eligible.map((r) => r.roleId))];
  }

  /** Zwraca aktywny event XP (status aktualizowany leniwie na podstawie czasu). */
  sweepEvents(now = Date.now()) {
    this.store.run(
      "UPDATE xp_events SET status = 'active', updated_at = ? WHERE guild_id = ? AND status = 'scheduled' AND start_at <= ? AND end_at > ?",
      now,
      this.guildId,
      now,
      now,
    );
    this.store.run(
      "UPDATE xp_events SET status = 'ended', ended_at = COALESCE(ended_at, end_at), updated_at = ? WHERE guild_id = ? AND status IN ('scheduled','active') AND end_at <= ?",
      now,
      this.guildId,
      now,
    );
  }

  activeEvent(now = Date.now()) {
    this.sweepEvents(now);
    return this.store.get(
      "SELECT * FROM xp_events WHERE guild_id = ? AND status = 'active' AND start_at <= ? AND end_at > ? ORDER BY start_at ASC LIMIT 1",
      this.guildId,
      now,
      now,
    );
  }

  eventMultiplierFor(source, now = Date.now()) {
    const event = this.activeEvent(now);
    if (!event) return { multiplier: 1, event: null };
    const wants = source === 'message' ? 'messages' : source;
    if (event.sources !== 'both' && event.sources !== wants) return { multiplier: 1, event: null };
    const multiplier = Number(event.multiplier);
    return { multiplier: Number.isFinite(multiplier) && multiplier > 1 ? multiplier : 1, event };
  }

  applyEventGain(baseXp, source, now = Date.now()) {
    const { multiplier, event } = this.eventMultiplierFor(source, now);
    return { gained: Math.max(0, Math.round(baseXp * multiplier)), multiplier, eventId: event?.id || null };
  }

  applyXpChange(userId, newXp, { reason = '', actorId = null, actorTag = null, messageXpDelta = 0, voiceXpDelta = 0 } = {}) {
    const user = this.getUser(userId);
    if (!user) throw new Error('Użytkownik nie istnieje w bazie.');
    const before = { xp: user.xp, level: user.level };
    const xp = Math.max(0, Math.round(Number(newXp) || 0));
    const level = this.levelForXp(xp);
    const delta = xp - before.xp;
    const ts = currentTime();
    const msgXp = Math.max(0, Number(messageXpDelta) || 0);
    const vcXp = Math.max(0, Number(voiceXpDelta) || 0);
    if (delta !== 0 || reason || !user.leveling_joined_at) {
      this.store.run(
        `UPDATE users SET xp = ?, level = ?, message_xp = message_xp + ?, voice_xp = voice_xp + ?,
           leveling_joined_at = COALESCE(leveling_joined_at, ?), updated_at = ? WHERE guild_id = ? AND user_id = ?`,
        xp,
        level,
        msgXp,
        vcXp,
        ts,
        ts,
        this.guildId,
        userId,
      );
      this.store.run(
        `INSERT INTO xp_history (guild_id, user_id, delta, reason, actor_id, actor_tag, level_before, level_after, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        this.guildId,
        userId,
        delta,
        String(reason || '').slice(0, 300),
        actorId,
        actorTag,
        before.level,
        level,
        ts,
      );
    }
    const fresh = this.store.get(`SELECT xp, level, message_count, message_xp, voice_xp, voice_seconds FROM users WHERE guild_id = ? AND user_id = ?`, this.guildId, userId);
    return {
      user: { ...user, ...fresh },
      delta,
      xp,
      level,
      before,
      leveledUp: level > before.level,
      levelsGained: Math.max(0, level - before.level),
      rank: this.levelRank(level),
      progress: xpProgress(xp, level, this.leveling()),
    };
  }

  addXp(userId, amount, meta = {}) {
    const user = this.getUser(userId);
    if (!user) throw new Error('Użytkownik nie istnieje w bazie.');
    const delta = Math.round(Number(amount) || 0);
    return this.applyXpChange(userId, user.xp + delta, meta);
  }

  /**
   * Dodaje XP z aktywności z uwzględnieniem aktywnego eventu XP.
   * source: 'message' | 'voice'. Zwraca wynik applyXpChange + multiplier/eventId.
   */
  awardActivityXp(userId, baseAmount, source, meta = {}) {
    const user = this.getUser(userId);
    if (!user) return null;
    const { gained, multiplier, eventId } = this.applyEventGain(baseAmount, source);
    const result = this.applyXpChange(userId, user.xp + gained, {
      ...meta,
      messageXpDelta: source === 'message' ? gained : 0,
      voiceXpDelta: source === 'voice' ? gained : 0,
    });
    return { ...result, gained, multiplier, eventId };
  }

  setXp(userId, xp, meta = {}) {
    return this.applyXpChange(userId, Math.round(Number(xp) || 0), meta);
  }

  setLevel(userId, level, meta = {}) {
    const target = clamp(toInt(level, 1), 1, maxLevel(this.leveling()));
    return this.applyXpChange(userId, this.xpForLevel(target), { ...meta, reason: meta.reason || `Ustawienie poziomu na ${target}` });
  }

  resetUser(userId, { actorId = null, actorTag = null } = {}) {
    const ts = Date.now();
    const user = this.getUser(userId);
    if (!user) return null;
    this.store.run(
      `UPDATE users SET xp = 0, level = 1, message_xp = 0, voice_xp = 0, message_count = 0, voice_seconds = 0,
         leveling_joined_at = ?, last_active_at = NULL, updated_at = ? WHERE guild_id = ? AND user_id = ?`,
      ts,
      ts,
      this.guildId,
      userId,
    );
    this.store.run('DELETE FROM voice_sessions WHERE guild_id = ? AND user_id = ?', this.guildId, userId);
    this.store.run(
      `INSERT INTO xp_history (guild_id, user_id, delta, reason, actor_id, actor_tag, level_before, level_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      this.guildId,
      userId,
      -user.xp,
      'Reset statystyk użytkownika',
      actorId,
      actorTag,
      user.level,
      1,
      ts,
    );
    return this.getUser(userId);
  }

  recordMessageActivity(userId, { count = true } = {}) {
    const ts = currentTime();
    this.store.run(
      `UPDATE users SET message_count = message_count + ?, last_active_at = ?, updated_at = ?
       WHERE guild_id = ? AND user_id = ?`,
      count ? 1 : 0,
      ts,
      ts,
      this.guildId,
      userId,
    );
  }

  recordVoiceStats(userId, seconds) {
    const sec = Math.max(0, Math.round(Number(seconds) || 0));
    if (!sec) return;
    const ts = Date.now();
    this.store.run(
      `UPDATE users SET voice_seconds = voice_seconds + ?, last_active_at = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`,
      sec,
      ts,
      ts,
      this.guildId,
      userId,
    );
  }

  addDailyActivity(userId, day, { messages = 0, xp = 0, voiceSeconds = 0 } = {}) {
    this.store.run(
      `INSERT INTO activity_daily (guild_id, day, user_id, messages, xp, voice_seconds) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, day, user_id) DO UPDATE SET
         messages = messages + excluded.messages,
         xp = xp + excluded.xp,
         voice_seconds = voice_seconds + excluded.voice_seconds`,
      this.guildId,
      day,
      userId,
      Math.max(0, messages),
      Math.max(0, xp),
      Math.max(0, Math.round(voiceSeconds)),
    );
  }

  listRanks() {
    return this.store.all('SELECT * FROM ranks WHERE guild_id = ? ORDER BY xp_required ASC, sort_order ASC, id ASC', this.guildId);
  }

  eligibleRanks(xp) {
    return this.listRanks().filter((rank) => rank.xp_required <= xp);
  }

  desiredRankRoleIds(xp, stack = true) {
    const eligible = this.eligibleRanks(xp).filter((rank) => rank.role_id);
    if (stack) return [...new Set(eligible.map((rank) => rank.role_id))];
    if (eligible.length === 0) return [];
    return [eligible[eligible.length - 1].role_id];
  }

  leaderboard({ limit = 10, offset = 0, category = 'level' } = {}) {
    const order = {
      level: 'x.level DESC, x.xp DESC, x.user_id ASC',
      xp: 'x.xp DESC, x.user_id ASC',
      messages: 'x.message_count DESC, x.xp DESC, x.user_id ASC',
      voiceTime: 'x.voice_seconds DESC, x.xp DESC, x.user_id ASC',
      voiceXp: 'x.voice_xp DESC, x.xp DESC, x.user_id ASC',
      messageXp: 'x.message_xp DESC, x.xp DESC, x.user_id ASC',
    }[category] || 'x.xp DESC, x.user_id ASC';
    return this.store
      .all(
        `SELECT * FROM (
           SELECT u.*, ROW_NUMBER() OVER (ORDER BY xp DESC, user_id ASC) AS rank
           FROM users u WHERE u.guild_id = ? AND u.in_guild = 1 AND u.bot = 0
         ) x ORDER BY ${order} LIMIT ? OFFSET ?`,
        this.guildId,
        clamp(limit, 1, 100),
        offset,
      )
      .map((row) => ({ ...row, roles: parseJson(row.roles, []) }));
  }

  xpHistory(userId, { limit = 50, offset = 0 } = {}) {
    const total = this.store.get(
      'SELECT COUNT(*) AS count FROM xp_history WHERE guild_id = ? AND user_id = ?',
      this.guildId,
      userId,
    ).count;
    const items = this.store.all(
      'SELECT * FROM xp_history WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?',
      this.guildId,
      userId,
      limit,
      offset,
    );
    return { items, total };
  }

  recentLevelUps(limit = 10) {
    return this.store.all(
      `SELECT h.*, u.display_name, u.username, u.avatar
       FROM xp_history h JOIN users u ON u.guild_id = h.guild_id AND u.user_id = h.user_id
       WHERE h.guild_id = ? AND h.level_after > h.level_before
       ORDER BY h.created_at DESC, h.id DESC LIMIT ?`,
      this.guildId,
      limit,
    );
  }
}
