import express from 'express';
import { HttpError, avatarUrl, cleanMultiline, cleanText, escapeSqlLike, isSnowflake, isValidHexColor, pageParams, parseJson, toInt } from '../lib/util.js';
import { LEVEL_RANKS, LEVEL_THRESHOLDS } from '../lib/leveling.js';
import { can } from '../lib/permissions.js';
import { decorateUser } from '../services/users.js';
import { generateLevelCard } from '../services/levelCard.js';
import { auditFromRequest } from './activity.js';

export const LEADERBOARD_CATEGORIES = {
  level: { label: 'Najwyższy poziom', order: 'x.level DESC, x.xp DESC, x.user_id ASC' },
  xp: { label: 'Najwięcej XP', order: 'x.xp DESC, x.user_id ASC' },
  messages: { label: 'Najwięcej wiadomości', order: 'x.message_count DESC, x.xp DESC, x.user_id ASC' },
  voiceTime: { label: 'Najwięcej czasu na VC', order: 'x.voice_seconds DESC, x.xp DESC, x.user_id ASC' },
  voiceXp: { label: 'Najwięcej XP z VC', order: 'x.voice_xp DESC, x.xp DESC, x.user_id ASC' },
  messageXp: { label: 'Najwięcej XP z chat', order: 'x.message_xp DESC, x.xp DESC, x.user_id ASC' },
};

const RANGE_MS = { '24h': 86400000, '7d': 7 * 86400000, '14d': 14 * 86400000, '30d': 30 * 86400000, all: 0 };

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function userRankInfo(levels, user) {
  const rank = levels.levelRank(user.level);
  const progress = levels.progressFor(user.xp, user.level);
  return {
    levelRank: rank,
    rankName: rank?.name || null,
    rankColor: rank?.color || null,
    rankIcon: rank?.icon || null,
    progress,
    nextLevelXp: progress.maxLevel ? null : progress.nextLevelXp,
  };
}

export function createLevelingRouter({ store, settings, levels, logs, bridge, guildId, config }) {
  const router = express.Router();
  const requirePerm = (permission) => (req, res, next) => {
    if (!can(req.account, permission)) {
      res.status(403).json({ error: `Brak uprawnienia: ${permission}.` });
      return;
    }
    next();
  };
  const audit = (req, action, targetType, targetId, details = {}, result = 'success', targetLabel = null) => {
    try {
      auditFromRequest(store, guildId, req, { action, targetType, targetId, targetLabel, details, result });
    } catch {
      // audyt nie może przerwać operacji
    }
  };
  const logPanel = (req, summary, details = {}) => {
    try {
      logs.log({ type: 'panel_action', actorId: req.session.user_id, actorTag: req.account?.display_name || req.account?.username, summary, details, send: false });
    } catch {
      // ignore
    }
  };
  const snapshot = () => parseJson(store.getMeta(`guild_snapshot:${guildId}`), { channels: [], roles: [] });

  async function trySyncRoles(req, userId) {
    if (!settings.get('bot').modules.leveling) return { roles: null, warning: null };
    try {
      const roles = await bridge.syncUserRoles(userId);
      return { roles, warning: roles?.skipped?.length ? roles.skipped.join(' ') : null };
    } catch (error) {
      return { roles: null, warning: `Zmiana zapisana, ale nie udało się zaktualizować rang Discord: ${error.message}` };
    }
  }

  function getEventOr404(idParam) {
    const id = toInt(idParam, 0);
    const event = store.get('SELECT * FROM xp_events WHERE guild_id = ? AND id = ?', guildId, id);
    if (!event) throw new HttpError(404, 'Event nie istnieje.');
    return event;
  }

  function decorateEvent(event, now = Date.now()) {
    const remainingMs = Math.max(0, Number(event.end_at) - now);
    const effectiveStatus = ['ended', 'cancelled'].includes(event.status) ? event.status : now >= Number(event.end_at) ? 'ended' : now >= Number(event.start_at) ? 'active' : 'scheduled';
    return { ...event, effectiveStatus: effectiveStatus === 'active' ? 'active' : effectiveStatus, remainingMs: effectiveStatus === 'active' ? remainingMs : 0, progressPercent: event.start_at < event.end_at ? Math.min(100, Math.max(0, Math.round(((now - event.start_at) / (event.end_at - event.start_at)) * 100))) : 0 };
  }

  function hasOverlap(startAt, endAt, excludeId = null) {
    return store.get(
      `SELECT id, name FROM xp_events WHERE guild_id = ? AND status IN ('scheduled','active') AND start_at < ? AND end_at > ? ${excludeId ? 'AND id != ?' : ''} LIMIT 1`,
      ...(excludeId ? [guildId, endAt, startAt, excludeId] : [guildId, endAt, startAt]),
    );
  }

  function validateEventInput(body, existing = null, { requireAll = false } = {}) {
    const p = body || {};
    const out = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(p, k);
    if (has('name') || requireAll) {
      const name = cleanText(p.name, 80);
      if (name.length < 2) throw new HttpError(400, 'Nazwa eventu musi mieć co najmniej 2 znaki.');
      out.name = name;
    } else if (existing) out.name = existing.name;
    if (has('description') || requireAll) out.description = cleanMultiline(p.description, 500);
    else if (existing) out.description = existing.description;
    if (has('multiplier') || requireAll) {
      const m = Number(p.multiplier);
      if (!Number.isFinite(m) || m < 1.01 || m > 10) throw new HttpError(400, 'Mnożnik XP musi wynosić od 1.01 do 10.');
      out.multiplier = Math.round(m * 100) / 100;
    } else if (existing) out.multiplier = existing.multiplier;
    if (has('sources') || requireAll) {
      const s = String(p.sources || 'both');
      if (!['both', 'messages', 'voice'].includes(s)) throw new HttpError(400, 'Źródła eventu: both, messages lub voice.');
      out.sources = s;
    } else if (existing) out.sources = existing.sources;
    if (has('announceEnd') || has('announce_end') || requireAll) {
      const v = has('announceEnd') ? p.announceEnd : p.announce_end;
      out.announce_end = v === undefined ? 1 : v ? 1 : 0;
    } else if (existing) out.announce_end = existing.announce_end;
    if (has('announceChannelId') || requireAll) {
      const v = p.announceChannelId ? String(p.announceChannelId) : null;
      if (v && !isSnowflake(v)) throw new HttpError(400, 'Nieprawidłowe ID kanału ogłoszeń eventu.');
      out.announce_channel_id = v;
    } else if (existing) out.announce_channel_id = existing.announce_channel_id;
    const now = Date.now();
    if (requireAll || has('startAt') || has('durationMinutes') || has('endAt')) {
      let startAt = has('startAt') ? Number(p.startAt) : existing ? existing.start_at : now;
      if (p.startAt && typeof p.startAt === 'string' && !Number.isFinite(Number(p.startAt))) startAt = Date.parse(p.startAt);
      if (!Number.isFinite(startAt)) throw new HttpError(400, 'Podaj poprawną datę rozpoczęcia eventu.');
      let endAt;
      if (has('endAt') && p.endAt) {
        endAt = Number(p.endAt);
        if (typeof p.endAt === 'string' && !Number.isFinite(Number(p.endAt))) endAt = Date.parse(p.endAt);
      } else if (has('durationMinutes') && p.durationMinutes !== '' && p.durationMinutes !== null && p.durationMinutes !== undefined) {
        const minutes = Number(p.durationMinutes);
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 60 * 24 * 365) throw new HttpError(400, 'Czas trwania eventu musi wynosić od 1 minuty do 1 roku.');
        endAt = startAt + Math.round(minutes * 60000);
      } else if (existing && !has('startAt')) {
        endAt = existing.end_at;
      } else {
        throw new HttpError(400, 'Podaj czas trwania eventu.');
      }
      if (!Number.isFinite(endAt)) throw new HttpError(400, 'Podaj poprawny czas zakończenia eventu.');
      if (endAt <= startAt) throw new HttpError(400, 'Koniec eventu musi być po jego rozpoczęciu.');
      out.start_at = startAt;
      out.end_at = endAt;
    } else if (existing) {
      out.start_at = existing.start_at;
      out.end_at = existing.end_at;
    }
    return out;
  }

  // ---------- Dashboard ----------

  router.get('/leveling/dashboard', requirePerm('levels.view'), (req, res) => {
    levels.sweepEvents();
    const now = Date.now();
    const rangeKey = ['24h', '7d', '14d', '30d', 'all'].includes(String(req.query.range)) ? String(req.query.range) : '7d';
    const ms = RANGE_MS[rangeKey];
    const since = ms ? now - ms : 0;
    const totals = store.get(
      `SELECT COUNT(*) AS users, COALESCE(SUM(xp),0) AS total_xp, COALESCE(SUM(message_count),0) AS messages,
              COALESCE(SUM(voice_seconds),0) AS voice_seconds, COALESCE(SUM(message_xp),0) AS message_xp,
              COALESCE(SUM(voice_xp),0) AS voice_xp, COALESCE(AVG(level),0) AS avg_level, COALESCE(MAX(level),0) AS max_level
       FROM users WHERE guild_id = ? AND bot = 0`,
      guildId,
    );
    const activeUsers = store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 AND (xp > 0 OR leveling_joined_at IS NOT NULL OR message_count > 0 OR voice_seconds > 0)', guildId).count;
    const levelUps = store.get(
      `SELECT COUNT(*) AS count FROM xp_history WHERE guild_id = ? AND level_after > level_before ${since ? 'AND created_at >= ?' : ''}`,
      ...(since ? [guildId, since] : [guildId]),
    ).count;
    const activeEventRaw = levels.activeEvent(now);
    const activeEvent = activeEventRaw ? decorateEvent(activeEventRaw, now) : null;
    const topUsers = levels.leaderboard({ limit: 10, offset: 0 }).map((u) => ({ ...decorateUser(u), ...userRankInfo(levels, u) }));
    const distribution = store
      .all('SELECT level, COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 GROUP BY level ORDER BY level ASC', guildId)
      .map((r) => ({ level: r.level, count: r.count }));
    const buckets = [
      { label: '1–4', min: 1, max: 4 },
      { label: '5–9', min: 5, max: 9 },
      { label: '10–14', min: 10, max: 14 },
      { label: '15–19', min: 15, max: 19 },
      { label: '20–24', min: 20, max: 24 },
      { label: '25–29', min: 25, max: 29 },
      { label: '30', min: 30, max: 1000 },
    ].map((b) => ({ label: b.label, count: store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 AND level >= ? AND level <= ?', guildId, b.min, b.max).count }));
    const days = rangeKey === '24h' ? 1 : rangeKey === '7d' ? 7 : rangeKey === '14d' ? 14 : rangeKey === '30d' ? 30 : 30;
    const startDay = new Date(now - (days - 1) * 86400000).toISOString().slice(0, 10);
    const raw = store.all('SELECT day, SUM(messages) AS messages, SUM(xp) AS xp, SUM(voice_seconds) AS voice_seconds FROM activity_daily WHERE guild_id = ? AND day >= ? GROUP BY day ORDER BY day ASC', guildId, startDay);
    const map = new Map(raw.map((r) => [r.day, r]));
    const activity = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const day = new Date(now - i * 86400000).toISOString().slice(0, 10);
      const row = map.get(day);
      activity.push({ day, messages: Number(row?.messages) || 0, xp: Number(row?.xp) || 0, voiceSeconds: Number(row?.voice_seconds) || 0 });
    }
    const rangeXp = store.get(
      `SELECT COALESCE(SUM(delta),0) AS xp FROM xp_history WHERE guild_id = ? AND delta > 0 ${since ? 'AND created_at >= ?' : ''}`,
      ...(since ? [guildId, since] : [guildId]),
    ).xp;
    const rangeMessages = store.get(
      `SELECT COALESCE(SUM(messages),0) AS messages, COALESCE(SUM(voice_seconds),0) AS voice_seconds FROM activity_daily WHERE guild_id = ? ${since ? 'AND day >= ?' : ''}`,
      ...(since ? [guildId, new Date(since).toISOString().slice(0, 10)] : [guildId]),
    );
    res.json({
      range: rangeKey,
      stats: {
        users: totals.users,
        activeUsers,
        totalXp: totals.total_xp,
        messages: totals.messages,
        voiceSeconds: totals.voice_seconds,
        messageXp: totals.message_xp,
        voiceXp: totals.voice_xp,
        manualXp: Math.max(0, totals.total_xp - totals.message_xp - totals.voice_xp),
        avgLevel: round1(totals.avg_level),
        maxLevel: totals.max_level,
        levelUps,
        rangeXp,
        rangeMessages: rangeMessages.messages,
        rangeVoiceSeconds: rangeMessages.voice_seconds,
        maxConfiguredLevel: levels.listLevelRanks().length,
      },
      activeEvent,
      topUsers,
      distribution: buckets,
      levelDistribution: distribution,
      activity,
      recentLevelUps: levels.recentLevelUps(10),
    });
  });

  // ---------- Rangi poziomów / progi ----------

  router.get('/leveling/ranks', requirePerm('levels.view'), (req, res) => {
    const snap = snapshot();
    const ranks = levels.listLevelRanks().map((r) => {
      const role = r.roleId ? snap.roles?.find((x) => x.id === r.roleId) || null : null;
      return { ...r, role };
    });
    const prevXp = ranks.map((r, i) => r.xpRequired - (i > 0 ? ranks[i - 1].xpRequired : 0));
    res.json({ ranks: ranks.map((r, i) => ({ ...r, deltaXp: prevXp[i] })), defaults: { thresholds: LEVEL_THRESHOLDS, ranks: LEVEL_RANKS }, roles: snap.roles || [] });
  });

  router.put('/leveling/ranks', requirePerm('levels.manage'), (req, res) => {
    const input = Array.isArray(req.body?.levels) ? req.body.levels : null;
    if (!input) throw new HttpError(400, 'Brak tabeli poziomów.');
    if (input.length < 30 || input.length > 100) throw new HttpError(400, 'Tabela musi mieć od 30 do 100 poziomów.');
    const snap = snapshot();
    const current = new Map(levels.listLevelRanks().map((r) => [r.level, r]));
    const clean = [];
    let prevXp = -1;
    const usedRoles = new Set();
    for (let i = 0; i < input.length; i += 1) {
      const level = i + 1;
      const item = input[i] || {};
      const xp = Math.round(Number(item.xpRequired ?? item.xp_required));
      if (!Number.isFinite(xp) || xp < 0 || xp > 2_000_000_000) throw new HttpError(400, `Poziom ${level}: podaj poprawny próg XP.`);
      if (level === 1 && xp !== 0) throw new HttpError(400, 'Poziom 1 musi zaczynać się od 0 XP.');
      if (level > 1 && xp <= prevXp) throw new HttpError(400, `Poziom ${level}: próg XP musi być większy od poziomu ${level - 1} (${prevXp} XP).`);
      prevXp = xp;
      const name = cleanText(item.name, 60) || `Poziom ${level}`;
      if (name.length < 2) throw new HttpError(400, `Poziom ${level}: nazwa rangi musi mieć co najmniej 2 znaki.`);
      const color = isValidHexColor(String(item.color || '')) ? String(item.color).toUpperCase() : null;
      if (!color) throw new HttpError(400, `Poziom ${level}: kolor rangi musi mieć format #RRGGBB.`);
      const icon = cleanText(item.icon, 16) || '⭐';
      let roleId = item.roleId ?? item.role_id ?? null;
      roleId = roleId ? String(roleId) : null;
      if (roleId) {
        if (!isSnowflake(roleId)) throw new HttpError(400, `Poziom ${level}: nieprawidłowe ID roli Discord.`);
        if (snap.roles?.length && !snap.roles.some((r) => r.id === roleId)) throw new HttpError(400, `Poziom ${level}: rola Discord nie istnieje na serwerze.`);
        if (usedRoles.has(roleId)) throw new HttpError(400, `Rola Discord jest już przypisana do innego poziomu.`);
        usedRoles.add(roleId);
      }
      clean.push({ level, xp, name, color, icon, roleId, sortOrder: level });
    }
    const previousLevels = store.all('SELECT user_id, xp, level FROM users WHERE guild_id = ?', guildId);
    const now = Date.now();
    store.transaction(() => {
      for (const row of clean) {
        const existing = current.get(row.level);
        if (existing) {
          store.run('UPDATE level_ranks SET name = ?, color = ?, icon = ?, role_id = ?, xp_required = ?, updated_at = ? WHERE guild_id = ? AND level = ?', row.name, row.color, row.icon, row.roleId, row.xp, now, guildId, row.level);
        } else {
          store.run('INSERT INTO level_ranks (guild_id, level, name, color, icon, role_id, xp_required, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', guildId, row.level, row.name, row.color, row.icon, row.roleId, row.xp, now, now);
        }
      }
      store.run('DELETE FROM level_ranks WHERE guild_id = ? AND level > ?', guildId, clean.length);
      settings.update('leveling', { thresholds: clean.map((r) => r.xp) }, req.account.username);
      // Przelicz poziomy graczy bez zmiany ich XP.
      for (const u of previousLevels) {
        const lvl = levels.levelForXp(u.xp);
        if (lvl !== u.level) store.run('UPDATE users SET level = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?', lvl, now, guildId, u.user_id);
      }
    });
    const changed = previousLevels.filter((u) => levels.levelForXp(u.xp) !== u.level).length;
    audit(req, 'levels.ranks.update', 'levels', null, { levels: clean.length, changedUsers: changed });
    logPanel(req, `Zapisano progi i rangi poziomów (${clean.length} poziomów, zmieniony poziom ${changed} graczy)`, { Poziomy: String(clean.length), Gracze: String(changed) });
    res.json({ ok: true, changedUsers: changed, ranks: levels.listLevelRanks(), message: `Zapisano tabelę poziomów. XP graczy pozostało bez zmian${changed ? ` (poziom zmienił się u ${changed} graczy)` : ''}.` });
  });

  router.post('/leveling/ranks/reset', requirePerm('levels.manage'), (req, res) => {
    const now = Date.now();
    const existing = new Map(store.all('SELECT level, role_id FROM level_ranks WHERE guild_id = ?', guildId).map((r) => [r.level, r.role_id]));
    store.transaction(() => {
      store.run('DELETE FROM level_ranks WHERE guild_id = ? AND level > 30', guildId);
      for (const def of LEVEL_RANKS) {
        const xp = LEVEL_THRESHOLDS[def.level - 1];
        store.run(
          `INSERT INTO level_ranks (guild_id, level, name, color, icon, role_id, xp_required, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(guild_id, level) DO UPDATE SET name = excluded.name, color = excluded.color, icon = excluded.icon, xp_required = excluded.xp_required, updated_at = excluded.updated_at`,
          guildId, def.level, def.name, def.color, def.icon, existing.get(def.level) || null, xp, now, now,
        );
      }
      settings.update('leveling', { thresholds: [...LEVEL_THRESHOLDS] }, req.account.username);
    });
    audit(req, 'levels.ranks.reset', 'levels', null, {});
    logPanel(req, 'Przywrócono domyślne progi i rangi poziomów', {});
    res.json({ ok: true, ranks: levels.listLevelRanks(), message: 'Przywrócono domyślny system 30 poziomów. XP i poziomy graczy zostaną przeliczone automatycznie.' });
  });

  // ---------- Użytkownicy i XP ----------

  router.get('/leveling/users', requirePerm('levels.view'), (req, res) => {
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 25, maxLimit: 100 });
    const search = cleanText(req.query.search, 80);
    const where = ['u.guild_id = ?', 'u.bot = 0'];
    const params = [guildId];
    if (search) {
      const like = `%${escapeSqlLike(search)}%`;
      where.push("(u.user_id LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR u.global_name LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    const total = store.get(`SELECT COUNT(*) AS count FROM users u WHERE ${where.join(' AND ')}`, ...params).count;
    const rows = store.all(`SELECT * FROM users u WHERE ${where.join(' AND ')} ORDER BY u.xp DESC, u.user_id ASC LIMIT ? OFFSET ?`, ...params, limit, offset);
    const allSorted = store.all('SELECT user_id FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 ORDER BY xp DESC, user_id ASC', guildId);
    const rankMap = new Map(allSorted.map((r, i) => [r.user_id, i + 1]));
    res.json({
      items: rows.map((u) => ({ ...decorateUser(u), ...userRankInfo(levels, u), rank: rankMap.get(u.user_id) || null })),
      total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  });

  router.get('/leveling/users/:id', requirePerm('levels.view'), (req, res) => {
    const userId = String(req.params.id);
    if (!isSnowflake(userId)) throw new HttpError(400, 'Nieprawidłowe ID użytkownika.');
    const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
    if (!user) throw new HttpError(404, 'Nie znaleziono użytkownika w bazie.');
    const rankNumber = levels.getUserRank(userId);
    const history = levels.xpHistory(userId, { limit: 50, offset: 0 });
    const voiceSessions = store.all('SELECT * FROM voice_sessions WHERE guild_id = ? AND user_id = ? ORDER BY started_at DESC LIMIT 20', guildId, userId);
    const daily = store.all('SELECT * FROM activity_daily WHERE guild_id = ? AND user_id = ? ORDER BY day DESC LIMIT 30', guildId, userId);
    res.json({ user: { ...decorateUser(user), rank: rankNumber }, ...userRankInfo(levels, user), rank: rankNumber, xpHistory: history, voiceSessions, daily });
  });

  router.get('/leveling/users/:id/card.png', requirePerm('levels.view'), async (req, res) => {
    const userId = String(req.params.id);
    if (!isSnowflake(userId)) throw new HttpError(400, 'Nieprawidłowe ID użytkownika.');
    const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
    if (!user) throw new HttpError(404, 'Nie znaleziono użytkownika.');
    const rank = levels.levelRank(user.level);
    const rankNumber = levels.getUserRank(userId);
    const progress = levels.progressFor(user.xp, user.level);
    const total = store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0', guildId).count;
    const png = await generateLevelCard({
      user: { displayName: user.display_name || user.username || userId, avatarUrl: avatarUrl(userId, user.avatar, 256), level: user.level, xp: user.xp, message_count: user.message_count, voice_seconds: user.voice_seconds, message_xp: user.message_xp, voice_xp: user.voice_xp },
      rankNumber, rank, progress, leaderboardTotal: total,
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  });

  router.post('/leveling/users/:id/xp', requirePerm('levels.manage'), async (req, res) => {
    const userId = String(req.params.id);
    const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
    if (!user) throw new HttpError(404, 'Użytkownik nie istnieje w bazie.');
    const mode = ['add', 'subtract', 'set'].includes(req.body?.mode) ? req.body.mode : null;
    if (!mode) throw new HttpError(400, 'Tryb musi być: add, subtract lub set.');
    const amount = Math.round(Number(req.body?.amount));
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) throw new HttpError(400, 'Podaj poprawną liczbę XP (0–1 000 000 000).');
    const reason = cleanText(req.body?.reason, 200) || (mode === 'set' ? 'Ręczne ustawienie XP' : mode === 'add' ? 'Ręczne dodanie XP' : 'Ręczne odjęcie XP');
    const actor = { id: req.session.user_id, tag: req.account?.display_name || req.account?.username };
    let result;
    if (mode === 'add') result = levels.addXp(userId, amount, { reason, actorId: actor.id, actorTag: actor.tag });
    else if (mode === 'subtract') result = levels.addXp(userId, -amount, { reason, actorId: actor.id, actorTag: actor.tag });
    else result = levels.setXp(userId, amount, { reason, actorId: actor.id, actorTag: actor.tag });
    const { roles, warning } = await trySyncRoles(req, userId);
    audit(req, 'levels.xp.change', 'user', userId, { mode, amount, delta: result.delta, newXp: result.xp, newLevel: result.level, reason }, 'success', user.display_name || user.username);
    logPanel(req, `Zmieniono XP: ${user.display_name || userId} (${result.before.xp} → ${result.xp} XP, poziom ${result.before.level} → ${result.level})`, { Powód: reason });
    res.json({ ...result, roles, warning });
  });

  router.post('/leveling/users/:id/level', requirePerm('levels.manage'), async (req, res) => {
    const userId = String(req.params.id);
    const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
    if (!user) throw new HttpError(404, 'Użytkownik nie istnieje w bazie.');
    const max = levels.listLevelRanks().length;
    const level = Math.round(Number(req.body?.level));
    if (!Number.isFinite(level) || level < 1 || level > max) throw new HttpError(400, `Poziom musi być liczbą od 1 do ${max}.`);
    const reason = cleanText(req.body?.reason, 200) || `Ustawienie poziomu na ${level}`;
    const actor = { id: req.session.user_id, tag: req.account?.display_name || req.account?.username };
    const result = levels.setLevel(userId, level, { reason, actorId: actor.id, actorTag: actor.tag });
    const { roles, warning } = await trySyncRoles(req, userId);
    audit(req, 'levels.level.set', 'user', userId, { level, newXp: result.xp, reason }, 'success', user.display_name || user.username);
    logPanel(req, `Ustawiono poziom ${level} dla ${user.display_name || userId}`, { XP: String(result.xp), Powód: reason });
    res.json({ ...result, roles, warning });
  });

  router.post('/leveling/users/:id/reset', requirePerm('levels.manage'), async (req, res) => {
    const userId = String(req.params.id);
    const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, userId);
    if (!user) throw new HttpError(404, 'Użytkownik nie istnieje w bazie.');
    if (req.body?.confirm !== true && req.body?.confirm !== 'RESET') throw new HttpError(400, 'Potwierdź reset statystyk (confirm: true).');
    const actor = { id: req.session.user_id, tag: req.account?.display_name || req.account?.username };
    levels.resetUser(userId, { actorId: actor.id, actorTag: actor.tag });
    const { roles, warning } = await trySyncRoles(req, userId);
    audit(req, 'levels.user.reset', 'user', userId, { previousXp: user.xp, previousLevel: user.level }, 'success', user.display_name || user.username);
    logPanel(req, `Zresetowano statystyki gracza ${user.display_name || userId}`, { PoprzednieXP: String(user.xp) });
    res.json({ ok: true, roles, warning, message: `Statystyki gracza „${user.display_name || user.username || userId}” zostały zresetowane.` });
  });

  // ---------- Ranking ----------

  router.get('/leveling/leaderboard', requirePerm('levels.view'), (req, res) => {
    const category = LEADERBOARD_CATEGORIES[String(req.query.category)] ? String(req.query.category) : 'level';
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 25, maxLimit: 100 });
    const order = LEADERBOARD_CATEGORIES[category].order;
    const total = store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0', guildId).count;
    const rows = store.all(
      `SELECT * FROM (SELECT u.*, ROW_NUMBER() OVER (ORDER BY xp DESC, user_id ASC) AS xp_rank FROM users u WHERE u.guild_id = ? AND u.in_guild = 1 AND u.bot = 0) x ORDER BY ${order} LIMIT ? OFFSET ?`,
      guildId, limit, offset,
    );
    const categories = Object.entries(LEADERBOARD_CATEGORIES).map(([key, v]) => ({ key, label: v.label }));
    res.json({
      category, categories, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)),
      items: rows.map((u, i) => ({ ...decorateUser(u), position: offset + i + 1, ...userRankInfo(levels, u) })),
    });
  });

  // ---------- Eventy XP ----------

  router.get('/leveling/events', requirePerm('levels.view'), (req, res) => {
    levels.sweepEvents();
    const now = Date.now();
    const rows = store.all('SELECT * FROM xp_events WHERE guild_id = ? ORDER BY CASE status WHEN \'active\' THEN 0 WHEN \'scheduled\' THEN 1 ELSE 2 END, COALESCE(ended_at, start_at) DESC, id DESC LIMIT 100', guildId);
    const active = levels.activeEvent(now);
    res.json({
      active: active ? decorateEvent(active, now) : null,
      items: rows.map((r) => decorateEvent(r, now)),
      now,
      previews: { double: 2, triple: 3, half: 1.5 },
    });
  });

  router.post('/leveling/events', requirePerm('levels.manage'), (req, res) => {
    const input = validateEventInput(req.body || {}, null, { requireAll: true });
    if (input.start_at < Date.now() - 60000) {
      // Start w przeszłości traktujemy jako start teraz, jeśli podano czas trwania.
      const dur = input.end_at - input.start_at;
      input.start_at = Date.now();
      input.end_at = input.start_at + Math.max(60000, dur);
    }
    const overlap = hasOverlap(input.start_at, input.end_at);
    if (overlap && req.body?.force !== true) {
      throw new HttpError(409, `Event nakłada się na zaplanowany/aktywny event „${overlap.name}”. Zakończ go lub wybierz inny termin.`);
    }
    if (overlap && req.body?.force === true) {
      const activeNow = store.get("SELECT id FROM xp_events WHERE guild_id = ? AND status = 'active'", guildId);
      if (activeNow) throw new HttpError(409, `Trwa już aktywny event „${overlap.name}”. Zatrzymaj go przed uruchomieniem kolejnego.`);
    }
    const now = Date.now();
    const status = input.start_at <= now && input.end_at > now ? 'active' : 'scheduled';
    const id = store.insert(
      `INSERT INTO xp_events (guild_id, name, description, multiplier, sources, start_at, end_at, status, announce_end, announce_channel_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      guildId, input.name, input.description || '', input.multiplier, input.sources, input.start_at, input.end_at, status, input.announce_end, input.announce_channel_id, req.account.username, now, now,
    );
    const event = getEventOr404(id);
    audit(req, 'xp_event.create', 'xp_event', id, { name: event.name, multiplier: event.multiplier, sources: event.sources, startAt: event.start_at, endAt: event.end_at }, 'success', event.name);
    logPanel(req, `Utworzono event XP „${event.name}” (${event.multiplier}x, ${status === 'active' ? 'aktywny' : 'zaplanowany'})`, { Mnożnik: `${event.multiplier}x`, Źródła: event.sources });
    res.status(201).json({ event: decorateEvent(event), message: status === 'active' ? 'Event został uruchomiony.' : 'Event został zaplanowany.' });
  });

  router.patch('/leveling/events/:id', requirePerm('levels.manage'), (req, res) => {
    const existing = getEventOr404(req.params.id);
    if (['ended', 'cancelled'].includes(existing.status)) throw new HttpError(409, 'Zakończonego eventu nie można edytować.');
    const input = validateEventInput(req.body || {}, existing);
    const overlap = hasOverlap(input.start_at, input.end_at, existing.id);
    if (overlap) throw new HttpError(409, `Event nakłada się na „${overlap.name}”. Wybierz inny termin.`);
    const now = Date.now();
    const status = input.start_at <= now && input.end_at > now ? 'active' : input.end_at <= now ? 'ended' : 'scheduled';
    store.run(
      `UPDATE xp_events SET name = ?, description = ?, multiplier = ?, sources = ?, start_at = ?, end_at = ?, status = ?, announce_end = ?, announce_channel_id = ?, updated_at = ? WHERE id = ?`,
      input.name, input.description || '', input.multiplier, input.sources, input.start_at, input.end_at, status, input.announce_end, input.announce_channel_id, now, existing.id,
    );
    const event = getEventOr404(existing.id);
    audit(req, 'xp_event.update', 'xp_event', existing.id, { name: event.name, multiplier: event.multiplier, sources: event.sources, startAt: event.start_at, endAt: event.end_at }, 'success', event.name);
    logPanel(req, `Zaktualizowano event XP „${event.name}”`, { Mnożnik: `${event.multiplier}x` });
    res.json({ event: decorateEvent(event), message: 'Event został zapisany.' });
  });

  router.post('/leveling/events/:id/start', requirePerm('levels.manage'), (req, res) => {
    const existing = getEventOr404(req.params.id);
    if (['ended', 'cancelled'].includes(existing.status)) throw new HttpError(409, 'Ten event został już zakończony.');
    const active = store.get("SELECT id, name FROM xp_events WHERE guild_id = ? AND status = 'active' AND id != ? AND end_at > ?", guildId, existing.id, Date.now());
    if (active) throw new HttpError(409, `Trwa już aktywny event „${active.name}”. Zatrzymaj go przed uruchomieniem kolejnego.`);
    const now = Date.now();
    const minutes = Number(req.body?.durationMinutes);
    const endAt = Number.isFinite(minutes) && minutes >= 1 ? now + Math.round(minutes * 60000) : existing.end_at > now ? existing.end_at : now + 60 * 60000;
    store.run("UPDATE xp_events SET start_at = ?, end_at = ?, status = 'active', ended_at = NULL, end_announced = 0, updated_at = ? WHERE id = ?", now, endAt, now, existing.id);
    const event = getEventOr404(existing.id);
    audit(req, 'xp_event.start', 'xp_event', existing.id, { name: event.name, endAt }, 'success', event.name);
    logPanel(req, `Uruchomiono event XP „${event.name}” (${event.multiplier}x)`, { Koniec: new Date(endAt).toISOString() });
    res.json({ event: decorateEvent(event), message: `Event „${event.name}” został uruchomiony.` });
  });

  router.post('/leveling/events/:id/stop', requirePerm('levels.manage'), (req, res) => {
    const existing = getEventOr404(req.params.id);
    if (['ended', 'cancelled'].includes(existing.status)) throw new HttpError(409, 'Event już się zakończył.');
    const now = Date.now();
    store.run("UPDATE xp_events SET status = 'ended', end_at = ?, ended_at = ?, end_announced = ?, updated_at = ? WHERE id = ?", now, now, existing.announce_end ? 0 : 1, now, existing.id);
    const event = getEventOr404(existing.id);
    audit(req, 'xp_event.stop', 'xp_event', existing.id, { name: event.name }, 'success', event.name);
    logPanel(req, `Ręcznie zakończono event XP „${event.name}”`, {});
    res.json({ event: decorateEvent(event), message: `Event „${event.name}” został zakończony. Mnożnik wrócił do 1x.` });
  });

  router.delete('/leveling/events/:id', requirePerm('levels.manage'), (req, res) => {
    const existing = getEventOr404(req.params.id);
    store.run('DELETE FROM xp_events WHERE id = ? AND guild_id = ?', existing.id, guildId);
    audit(req, 'xp_event.delete', 'xp_event', existing.id, { name: existing.name }, 'success', existing.name);
    logPanel(req, `Usunięto event XP „${existing.name}” z historii`, {});
    res.json({ ok: true, message: 'Event został usunięty.' });
  });

  // ---------- Statystyki ----------

  router.get('/leveling/stats', requirePerm('levels.view'), (req, res) => {
    const now = Date.now();
    const totals = store.get(
      `SELECT COUNT(*) AS users, COALESCE(SUM(xp),0) AS xp, COALESCE(SUM(message_count),0) AS messages, COALESCE(SUM(voice_seconds),0) AS voice_seconds,
              COALESCE(SUM(message_xp),0) AS message_xp, COALESCE(SUM(voice_xp),0) AS voice_xp, COALESCE(MAX(level),0) AS max_level
       FROM users WHERE guild_id = ? AND bot = 0`,
      guildId,
    );
    const levelUps = store.get('SELECT COUNT(*) AS count FROM xp_history WHERE guild_id = ? AND level_after > level_before', guildId).count;
    const sessions = store.get('SELECT COUNT(*) AS count, COALESCE(AVG(seconds),0) AS avg_seconds, COALESCE(SUM(seconds),0) AS total_seconds FROM voice_sessions WHERE guild_id = ?', guildId);
    const bySource = store.get('SELECT COALESCE(SUM(CASE WHEN reason LIKE \'%głosowa%\' THEN delta ELSE 0 END),0) AS voice, COALESCE(SUM(CASE WHEN reason LIKE \'%czacie%\' OR reason LIKE \'%grze%\' THEN delta ELSE 0 END),0) AS chat, COALESCE(SUM(CASE WHEN reason NOT LIKE \'%głosowa%\' AND reason NOT LIKE \'%czacie%\' AND reason NOT LIKE \'%grze%\' THEN delta ELSE 0 END),0) AS other FROM xp_history WHERE guild_id = ? AND delta > 0', guildId);
    const days = 30;
    const startDay = new Date(now - (days - 1) * 86400000).toISOString().slice(0, 10);
    const raw = store.all('SELECT day, SUM(messages) AS messages, SUM(xp) AS xp, SUM(voice_seconds) AS voice_seconds FROM activity_daily WHERE guild_id = ? AND day >= ? GROUP BY day ORDER BY day ASC', guildId, startDay);
    const map = new Map(raw.map((r) => [r.day, r]));
    const activity = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const day = new Date(now - i * 86400000).toISOString().slice(0, 10);
      const row = map.get(day);
      activity.push({ day, messages: Number(row?.messages) || 0, xp: Number(row?.xp) || 0, voiceSeconds: Number(row?.voice_seconds) || 0 });
    }
    const levelDistribution = store.all('SELECT level, COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 GROUP BY level ORDER BY level ASC', guildId);
    const topVoice = store.all('SELECT user_id, display_name, username, avatar, voice_seconds, voice_xp, level FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 ORDER BY voice_seconds DESC LIMIT 10', guildId).map((u) => ({ ...decorateUser(u), rankInfo: levels.levelRank(u.level) }));
    const topMessages = store.all('SELECT user_id, display_name, username, avatar, message_count, message_xp, level FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 ORDER BY message_count DESC LIMIT 10', guildId).map((u) => ({ ...decorateUser(u), rankInfo: levels.levelRank(u.level) }));
    const events = store.all('SELECT * FROM xp_events WHERE guild_id = ? ORDER BY created_at DESC LIMIT 20', guildId).map((e) => decorateEvent(e, now));
    const ranks = levels.listLevelRanks();
    const mostReached = ranks.map((r) => ({ level: r.level, name: r.name, count: store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0 AND level >= ?', guildId, r.level).count }));
    res.json({
      totals: { ...totals, levelUps, manual_xp: Math.max(0, totals.xp - totals.message_xp - totals.voice_xp) },
      voice: { sessions: sessions.count, avgSeconds: Math.round(sessions.avg_seconds), totalSeconds: sessions.total_seconds },
      bySource,
      activity,
      levelDistribution,
      mostReached,
      topVoice,
      topMessages,
      events,
    });
  });

  void config;
  return router;
}
