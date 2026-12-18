import express from 'express';
import { config } from '../config.js';
import { createLogger } from '../logger.js';
import {
  ACTIVITY_TYPES,
  BOT_STATUSES,
  GAME_KEYS,
  GAME_META,
  LOG_CATEGORIES,
  LOG_TYPES,
  MODULE_META,
  RANK_PRESETS,
  WELCOME_PRESETS,
} from '../lib/defaults.js';
import {
  HttpError,
  avatarUrl,
  cleanMultiline,
  cleanText,
  escapeSqlLike,
  isSnowflake,
  isValidHexColor,
  isValidDateString,
  pageParams,
  parseJson,
  toInt,
  truncate,
  uniqueStrings,
} from '../lib/util.js';
import {
  CASE_STATUSES,
  CASE_TYPES,
  PUNISHMENT_TYPES,
  addCaseNote,
  getCaseDetail,
  listCases,
} from '../services/cases.js';
import { decorateUser, displayNameOf, getUser } from '../services/users.js';
import { levelForXp, xpForLevel, xpProgress } from '../services/levels.js';
import { sanitizeEmbedTemplateData } from '../services/embedBuilder.js';
import { GameEngine } from '../services/games/engine.js';
import { inviteUrl } from '../services/inviteTracker.js';
import { can } from '../lib/permissions.js';
import { DISCORD_PERMISSIONS, normalizeDiscordPermissions } from '../lib/discordRoles.js';

const log = createLogger('panel-api');

const ACTION_WHITELIST = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'purge', 'slowmode', 'lock', 'unlock', 'roles', 'note', 'revoke'];
const GAME_CHANNEL_LABEL = { jamnik: 'Jamnik', skojarzenia: 'Skojarzenia', liczenie: 'Liczenie', dokoncz: 'Dokończ tekst' };

function addDateFilters(where, params, query, column) {
  if (query.from && isValidDateString(query.from)) {
    const ts = Date.parse(`${query.from}T00:00:00.000Z`);
    if (Number.isFinite(ts)) {
      where.push(`${column} >= ?`);
      params.push(ts);
    }
  }
  if (query.to && isValidDateString(query.to)) {
    const ts = Date.parse(`${query.to}T23:59:59.999Z`);
    if (Number.isFinite(ts)) {
      where.push(`${column} <= ?`);
      params.push(ts);
    }
  }
}

function normalizeExpected(value) {
  let list = [];
  if (Array.isArray(value)) list = value.map((v) => cleanText(v, 300));
  else if (typeof value === 'string') list = value.split(/\n|\|/).map((v) => cleanText(v, 300));
  list = [...new Set(list.filter(Boolean))];
  if (list.length > 10) throw new HttpError(400, 'Prompt może mieć maksymalnie 10 zaakceptowanych dokończeń.');
  return list;
}

function mapUserLite(row) {
  if (!row) return null;
  return {
    id: row.user_id,
    username: row.username,
    displayName: row.display_name || row.global_name || row.username || row.user_id,
    avatarUrl: avatarUrl(row.user_id, row.avatar),
  };
}

export function createApi({ store, settings, levels, logs, bridge, guildId }) {
  const api = express.Router();
  const panelLogs = logs;
  const gameViewer = new GameEngine({ client: null, store, settings, logs: panelLogs, moderation: null, guildId });

  const requirePerm = (permission) => (req, res, next) => {
    if (!can(req.account, permission)) {
      res.status(403).json({ error: `Brak uprawnienia: ${permission}.` });
      return;
    }
    next();
  };
  const requireAnyPerm = (...permissions) => (req, res, next) => {
    if (!permissions.some((p) => can(req.account, p))) {
      res.status(403).json({ error: 'Brak wymaganych uprawnień do tej operacji.' });
      return;
    }
    next();
  };

  const actorTagOf = (req) => req.account?.display_name || req.account?.username || req.session.username || req.session.user_id;
  const actorOf = (req) => ({ id: req.session.user_id, tag: actorTagOf(req), panelAdmin: true });
  const audit = (req, action, targetType = null, targetId = null, details = {}, result = 'success') => {
    store.run(
      `INSERT INTO audit_log (guild_id, admin_id, admin_username, account_id, action, target_type, target_id, details, ip, result, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      guildId || null,
      req.session.user_id,
      actorTagOf(req),
      req.account?.id ?? null,
      action,
      targetType,
      targetId === null || targetId === undefined ? null : String(targetId),
      JSON.stringify(details || {}),
      req.ip || null,
      result,
      Date.now(),
    );
  };
  const logPanel = (req, summary, details = {}) => {
    panelLogs.log({
      type: 'panel_action',
      actorId: req.session.user_id,
      actorTag: actorTagOf(req),
      summary,
      details,
      send: false,
    });
  };
  const logSettings = (req, summary, details = {}) => {
    panelLogs.log({
      type: 'settings_change',
      actorId: req.session.user_id,
      actorTag: actorTagOf(req),
      summary,
      details,
      send: false,
    });
    audit(req, 'settings.update', 'settings', null, { summary, ...details });
  };

  async function getSnapshot() {
    try {
      const data = await bridge.guildData();
      store.setMeta(`guild_snapshot:${guildId}`, JSON.stringify(data));
      return data;
    } catch {
      return parseJson(store.getMeta(`guild_snapshot:${guildId}`), { guild: null, channels: [], roles: [], fetchedAt: null });
    }
  }

  function assertChannel(snap, id, label) {
    if (!id) return;
    if (!isSnowflake(String(id))) throw new HttpError(400, `Nieprawidłowe ID kanału (${label}).`);
    if (!snap.channels?.length) return;
    const channel = snap.channels.find((c) => c.id === String(id));
    if (!channel || !channel.sendable) throw new HttpError(400, `Kanał dla pola „${label}” nie istnieje lub nie obsługuje wiadomości.`);
  }

  function assertRole(snap, id, label, { assignable = false } = {}) {
    if (!id) return;
    if (!isSnowflake(String(id))) throw new HttpError(400, `Nieprawidłowe ID roli (${label}).`);
    if (!snap.roles?.length) return;
    const role = snap.roles.find((r) => r.id === String(id));
    if (!role) throw new HttpError(400, `Rola dla pola „${label}” nie istnieje na serwerze.`);
    if (assignable && !role.assignable) throw new HttpError(400, `Bot nie może zarządzać rolą „${role.name}”. Przenieś rolę bota wyżej.`);
  }

  function assertRoleList(snap, ids, label, opts = {}) {
    if (!Array.isArray(ids)) return;
    for (const id of ids) assertRole(snap, id, label, opts);
  }

  // ---------- /api/me i /api/meta ----------

  api.get('/me', async (req, res) => {
    const session = req.session;
    const account = req.account;
    const snap = parseJson(store.getMeta(`guild_snapshot:${guildId}`), { guild: null });
    res.json({
      user: {
        id: session.user_id,
        accountId: account.id,
        username: account.username,
        globalName: null,
        displayName: account.display_name || account.username,
        avatarUrl: null,
        role: { id: account.role?.id || null, key: account.role_key, name: account.role_name },
        permissions: account.permissionsList,
        isOwner: account.role_key === 'OWNER',
        isSuperadmin: account.role_key === 'OWNER',
        mustChangePassword: Boolean(account.must_change_password),
      },
      csrfToken: session.csrf_token,
      guild: snap.guild ? { id: snap.guild.id, name: snap.guild.name, icon: snap.guild.icon } : { id: guildId, name: '', icon: null },
      modules: settings.get('bot').modules,
      flags: {
        authMode: 'password',
        aiConfigured: Boolean(config.ai.apiKey),
      },
    });
  });

  api.get('/meta', async (req, res) => {
    const snap = await getSnapshot();
    const botStatus = await bridge.status();
    res.json({
      guild: snap.guild || { id: guildId, name: '', icon: null },
      channels: snap.channels || [],
      roles: snap.roles || [],
      snapshotAt: snap.fetchedAt || null,
      fetchedAt: snap.fetchedAt || null,
      bot: botStatus,
      modules: settings.get('bot').modules,
      ai: { configured: Boolean(config.ai.apiKey) },
      flags: {
        authMode: 'password',
      },
    });
  });

  // ---------- Dashboard ----------

  api.get('/dashboard', requirePerm('dashboard.view'), async (req, res) => {
    const now = Date.now();
    const memberCount = store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1', guildId).count;
    const activeUsers = store.get(
      'SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND last_active_at >= ?',
      guildId,
      now - 7 * 86400000,
    ).count;
    const totalCases = store.get('SELECT COUNT(*) AS count FROM cases WHERE guild_id = ?', guildId).count;
    const totalWarnings = store.get("SELECT COUNT(*) AS count FROM cases WHERE guild_id = ? AND type = 'warn'", guildId).count;
    const activePunishments = store.get(
      "SELECT COUNT(*) AS count FROM cases WHERE guild_id = ? AND status = 'active' AND type IN ('warn','timeout','ban') AND (expires_at IS NULL OR expires_at > ?)",
      guildId,
      now,
    ).count;
    const activeByType = store.all(
      "SELECT type, COUNT(*) AS count FROM cases WHERE guild_id = ? AND status = 'active' AND type IN ('warn','timeout','ban') AND (expires_at IS NULL OR expires_at > ?) GROUP BY type",
      guildId,
      now,
    );
    const casesByType = store.all('SELECT type, COUNT(*) AS count FROM cases WHERE guild_id = ? GROUP BY type', guildId);
    const recentCases = listCases(store, guildId, { page: 1, limit: 8 }).items;
    const recentLogs = store.all('SELECT * FROM logs WHERE guild_id = ? ORDER BY created_at DESC, id DESC LIMIT 12', guildId).map((row) => ({
      ...row,
      details: parseJson(row.details, {}),
    }));
    const startDay = new Date(now - 6 * 86400000).toISOString().slice(0, 10);
    const rawDays = store.all(
      `SELECT day, SUM(messages) AS messages, SUM(xp) AS xp,
              COUNT(DISTINCT CASE WHEN messages > 0 THEN user_id END) AS active_users
       FROM activity_daily WHERE guild_id = ? AND day >= ? GROUP BY day ORDER BY day ASC`,
      guildId,
      startDay,
    );
    const byDay = new Map(rawDays.map((d) => [d.day, d]));
    const activity = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date(now - i * 86400000).toISOString().slice(0, 10);
      const row = byDay.get(day);
      activity.push({
        day,
        messages: Number(row?.messages) || 0,
        xp: Number(row?.xp) || 0,
        activeUsers: Number(row?.active_users) || 0,
      });
    }
    const topUsers = levels.leaderboard({ limit: 5, offset: 0 }).map((u) => decorateUser(u));
    const latestMembers = store.all(
      'SELECT * FROM users WHERE guild_id = ? AND in_guild = 1 ORDER BY joined_at DESC LIMIT 6',
      guildId,
    ).map(decorateUser);
    const inviteTotals = store.get(
      'SELECT COUNT(*) AS total, COALESCE(SUM(is_active),0) AS active, COALESCE(SUM(CASE WHEN is_unknown = 1 THEN 1 ELSE 0 END),0) AS unknown FROM invite_joins WHERE guild_id = ?',
      guildId,
    );
    res.json({
      stats: {
        memberCount,
        activeUsers,
        activePunishments,
        totalCases,
        totalWarnings,
        trackedJoins: inviteTotals.total,
        activeInviteJoins: inviteTotals.active,
        unknownInvites: inviteTotals.unknown,
      },
      activeByType,
      casesByType,
      recentCases,
      recentLogs,
      activity,
      topUsers,
      latestMembers,
      recentLevelUps: levels.recentLevelUps(6),
    });
  });

  // ---------- Users / player cards ----------

  api.get('/users/lookup', requirePerm('players.view'), (req, res) => {
    const q = cleanText(req.query.q, 60);
    const like = `%${escapeSqlLike(q)}%`;
    const rows = q
      ? store.all(
          `SELECT * FROM users WHERE guild_id = ? AND (user_id LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\' OR global_name LIKE ? ESCAPE '\\')
           ORDER BY in_guild DESC, xp DESC LIMIT 20`,
          guildId,
          like,
          like,
          like,
          like,
        )
      : store.all('SELECT * FROM users WHERE guild_id = ? ORDER BY in_guild DESC, xp DESC LIMIT 20', guildId);
    res.json({ items: rows.map(mapUserLite) });
  });

  api.get('/users', requirePerm('players.view'), (req, res) => {
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 25, maxLimit: 100 });
    const now = Date.now();
    const where = [];
    const params = [];
    const q = req.query;
    if (q.search) {
      const like = `%${escapeSqlLike(cleanText(q.search, 80))}%`;
      where.push("(x.user_id LIKE ? ESCAPE '\\' OR x.username LIKE ? ESCAPE '\\' OR x.display_name LIKE ? ESCAPE '\\' OR x.global_name LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    if (q.roleId && isSnowflake(String(q.roleId))) {
      where.push('EXISTS (SELECT 1 FROM json_each(x.roles) j WHERE j.value = ?)');
      params.push(String(q.roleId));
    }
    if (q.minLevel !== undefined && q.minLevel !== '') {
      where.push('x.level >= ?');
      params.push(Math.max(0, toInt(q.minLevel, 0)));
    }
    if (q.maxLevel !== undefined && q.maxLevel !== '') {
      where.push('x.level <= ?');
      params.push(Math.max(0, toInt(q.maxLevel, 0)));
    }
    if (q.inGuild === '1') where.push('x.in_guild = 1');
    if (q.inGuild === '0') where.push('x.in_guild = 0');

    const activePunishSql = (typeClause = '') =>
      `EXISTS (SELECT 1 FROM cases c WHERE c.guild_id = x.guild_id AND c.user_id = x.user_id AND c.status = 'active' AND (c.expires_at IS NULL OR c.expires_at > ?)${typeClause})`;
    const modStatus = String(q.modStatus || '');
    if (modStatus === 'clean') {
      where.push(`NOT ${activePunishSql(" AND c.type IN ('warn','timeout','ban')")}`);
      params.push(now);
    } else if (modStatus === 'warned') {
      where.push(activePunishSql(" AND c.type = 'warn'"));
      params.push(now);
    } else if (modStatus === 'timed_out') {
      where.push(activePunishSql(" AND c.type = 'timeout'"));
      params.push(now);
    } else if (modStatus === 'banned') {
      where.push(activePunishSql(" AND c.type = 'ban'"));
      params.push(now);
    } else if (modStatus === 'noted') {
      where.push('EXISTS (SELECT 1 FROM user_notes n WHERE n.guild_id = x.guild_id AND n.user_id = x.user_id)');
    } else if (modStatus === 'punished') {
      where.push("EXISTS (SELECT 1 FROM cases c WHERE c.guild_id = x.guild_id AND c.user_id = x.user_id AND c.type IN ('warn','timeout','kick','ban'))");
    }

    const orderMap = {
      rank: 'x.rank ASC',
      xp: 'x.xp DESC, x.user_id ASC',
      messages: 'x.message_count DESC, x.xp DESC',
      recent: 'x.last_active_at DESC NULLS LAST, x.joined_at DESC',
      name: 'x.display_name COLLATE NOCASE ASC',
    };
    const order = orderMap[String(q.sort || 'rank')] || orderMap.rank;
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const nowLit = Number(now);
    const activeSub = (typeClause) =>
      `(SELECT COUNT(*) FROM cases c WHERE c.guild_id = u.guild_id AND c.user_id = u.user_id AND c.status = 'active' AND (c.expires_at IS NULL OR c.expires_at > ${nowLit})${typeClause})`;
    const inner = `SELECT u.*, RANK() OVER (ORDER BY u.xp DESC, u.user_id ASC) AS rank,
      ${activeSub(" AND c.type = 'warn'")} AS active_warns,
      ${activeSub(" AND c.type = 'timeout'")} AS active_timeouts,
      ${activeSub(" AND c.type = 'ban'")} AS active_bans,
      (SELECT COUNT(*) FROM user_notes n WHERE n.guild_id = u.guild_id AND n.user_id = u.user_id) AS notes_count
      FROM users u WHERE u.guild_id = ?`;
    const allParams = [guildId, ...params];
    const total = store.get(`SELECT COUNT(*) AS count FROM (${inner}) x ${whereSql}`, ...allParams).count;
    const rows = store.all(`SELECT * FROM (${inner}) x ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`, ...allParams, limit, offset);
    res.json({ items: rows.map(decorateUser), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
  });

  api.get('/users/:id', requirePerm('players.view'), async (req, res) => {
    const userId = String(req.params.id);
    if (!isSnowflake(userId)) throw new HttpError(400, 'Nieprawidłowe ID użytkownika.');
    const user = getUser(store, guildId, userId);
    if (!user) throw new HttpError(404, 'Nie znaleziono użytkownika w bazie. Karta pojawi się po pierwszej aktywności lub synchronizacji członków.');
    const snap = await getSnapshot();
    const leveling = settings.get('leveling', { fresh: true });
    const progress = xpProgress(user.xp, user.level, leveling);
    const rank = levels.getUserRank(userId);
    const ranks = levels.listRanks();
    const eligible = ranks.filter((r) => r.xp_required <= user.xp);
    const currentRank = eligible.length ? eligible[eligible.length - 1] : null;
    const roles = user.roles.map((id) => {
      const role = snap.roles?.find((r) => r.id === id);
      return role ? { ...role, missing: false } : { id, name: id, color: '#8B8E99', position: -1, missing: true, managed: false, assignable: false };
    });
    const cases = store
      .all('SELECT * FROM cases WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 300', guildId, userId)
      .map((c) => ({ ...c, metadata: parseJson(c.metadata, {}) }));
    const now = Date.now();
    const activeCases = cases.filter((c) => c.status === 'active' && (!c.expires_at || c.expires_at > now));
    const notes = store.all('SELECT * FROM user_notes WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200', guildId, userId);
    const xpHistory = levels.xpHistory(userId, { limit: 60, offset: 0 });
    const inviteRow = store.get(
      'SELECT * FROM invite_joins WHERE guild_id = ? AND user_id = ? ORDER BY is_active DESC, joined_at DESC, id DESC LIMIT 1',
      guildId,
      userId,
    );
    const inviter = inviteRow?.inviter_id ? getUser(store, guildId, inviteRow.inviter_id) : null;
    const invitedBy = inviteRow
      ? {
          join: inviteRow,
          inviter: inviter ? mapUserLite({ ...inviter, user_id: inviter.user_id }) : null,
          inviterDisplayName: inviter ? displayNameOf(inviter) : inviteRow.is_unknown ? 'Nieznany' : inviteRow.source === 'vanity' ? 'Link vanity' : 'Nieznany',
          link: inviteUrl(inviteRow.invite_code),
          source: inviteRow.source,
          isUnknown: Boolean(inviteRow.is_unknown),
        }
      : null;
    const madeRows = store.all(
      'SELECT * FROM invite_joins WHERE guild_id = ? AND inviter_id = ? ORDER BY joined_at DESC, id DESC LIMIT 100',
      guildId,
      userId,
    );
    const madeCounts = store.get(
      `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END),0) AS active,
              COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END),0) AS left_count
       FROM invite_joins WHERE guild_id = ? AND inviter_id = ?`,
      guildId,
      userId,
    );
    const made = madeRows.map((row) => {
      const joined = getUser(store, guildId, row.user_id);
      return { ...row, user: joined ? mapUserLite(joined) : { id: row.user_id, displayName: row.user_id, username: '', avatarUrl: avatarUrl(row.user_id, null) } };
    });
    res.json({
      user,
      rank,
      level: {
        ...progress,
        level: user.level,
        xp: user.xp,
        nextLevelXp: progress.nextLevelXp,
        rankLabel: currentRank?.name || null,
        rankColor: currentRank?.color || null,
        ranksCount: ranks.length,
      },
      roles,
      cases,
      activeCases,
      warnings: cases.filter((c) => c.type === 'warn'),
      timeouts: cases.filter((c) => c.type === 'timeout'),
      bans: cases.filter((c) => c.type === 'ban'),
      kicks: cases.filter((c) => c.type === 'kick'),
      roleChanges: cases.filter((c) => c.type === 'roles_add' || c.type === 'roles_remove'),
      notes,
      xpHistory: { items: xpHistory.items, total: xpHistory.total },
      invitedBy,
      invitesMade: {
        counts: { total: madeCounts.total, active: madeCounts.active, left: madeCounts.left_count },
        items: made,
      },
      aiConfigured: Boolean(config.ai.apiKey),
    });
  });

  api.post('/users/:id/notes', requirePerm('players.manage'), async (req, res) => {
    const userId = String(req.params.id);
    if (!isSnowflake(userId)) throw new HttpError(400, 'Nieprawidłowe ID użytkownika.');
    const text = cleanMultiline(req.body?.text, 1500);
    if (!text) throw new HttpError(400, 'Treść notatki jest wymagana.');
    const result = await bridge.action('note', { userId, text }, actorOf(req));
    audit(req, 'user.note.add', 'user', userId, { text: truncate(text, 200) });
    res.json(result);
  });

  api.post('/levels/users/:id/xp', requirePerm('levels.manage'), async (req, res) => {
    const userId = String(req.params.id);
    const user = getUser(store, guildId, userId);
    if (!user) throw new HttpError(404, 'Użytkownik nie istnieje w bazie.');
    const mode = ['add', 'subtract', 'set'].includes(req.body?.mode) ? req.body.mode : null;
    if (!mode) throw new HttpError(400, 'Tryb musi być: add, subtract lub set.');
    const amount = Math.round(Number(req.body?.amount));
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) throw new HttpError(400, 'Podaj poprawną liczbę XP (0–1 000 000 000).');
    const reason = cleanText(req.body?.reason, 200) || (mode === 'set' ? 'Ręczne ustawienie XP' : mode === 'add' ? 'Ręczne dodanie XP' : 'Ręczne odjęcie XP');
    const actor = actorOf(req);
    let result;
    if (mode === 'add') result = levels.addXp(userId, amount, { reason, actorId: actor.id, actorTag: actor.tag });
    else if (mode === 'subtract') result = levels.addXp(userId, -amount, { reason, actorId: actor.id, actorTag: actor.tag });
    else result = levels.setXp(userId, amount, { reason, actorId: actor.id, actorTag: actor.tag });
    let roles = null;
    let warning = null;
    if (settings.get('bot').modules.leveling) {
      try {
        roles = await bridge.syncUserRoles(userId);
        if (roles?.skipped?.length) warning = roles.skipped.join(' ');
      } catch (error) {
        warning = `XP zapisano, ale nie udało się zaktualizować rang na Discordzie: ${error.message}`;
      }
    }
    audit(req, 'levels.xp.change', 'user', userId, { mode, amount, delta: result.delta, newXp: result.xp, reason });
    logPanel(req, `Zmieniono XP: ${user.display_name || userId} (${result.before.xp} → ${result.xp} XP, poziom ${result.before.level} → ${result.level})`, { Powód: reason });
    res.json({ ...result, roles, warning });
  });

  api.post('/levels/users/:id/level', requirePerm('levels.manage'), async (req, res) => {
    const userId = String(req.params.id);
    const user = getUser(store, guildId, userId);
    if (!user) throw new HttpError(404, 'Użytkownik nie istnieje w bazie.');
    const level = Math.round(Number(req.body?.level));
    if (!Number.isFinite(level) || level < 0 || level > 10000) throw new HttpError(400, 'Poziom musi być liczbą od 0 do 10000.');
    const reason = cleanText(req.body?.reason, 200) || `Ustawienie poziomu na ${level}`;
    const actor = actorOf(req);
    const result = levels.setLevel(userId, level, { reason, actorId: actor.id, actorTag: actor.tag });
    let roles = null;
    let warning = null;
    try {
      roles = await bridge.syncUserRoles(userId);
      if (roles?.skipped?.length) warning = roles.skipped.join(' ');
    } catch (error) {
      warning = `Poziom zapisano, ale nie udało się zaktualizować rang na Discordzie: ${error.message}`;
    }
    audit(req, 'levels.level.set', 'user', userId, { level, newXp: result.xp, reason });
    logPanel(req, `Ustawiono poziom ${level} dla ${user.display_name || userId}`, { XP: String(result.xp), Powód: reason });
    res.json({ ...result, roles, warning });
  });

  api.get('/levels/overview', requirePerm('levels.view'), async (req, res) => {
    const leveling = settings.get('leveling', { fresh: true });
    const stats = store.get(
      `SELECT COUNT(*) AS users, COALESCE(SUM(xp),0) AS total_xp, COALESCE(AVG(level),0) AS avg_level, COALESCE(MAX(level),0) AS max_level
       FROM users WHERE guild_id = ? AND in_guild = 1`,
      guildId,
    );
    const buckets = [
      { label: '0', min: 0, max: 0 },
      { label: '1–4', min: 1, max: 4 },
      { label: '5–9', min: 5, max: 9 },
      { label: '10–19', min: 10, max: 19 },
      { label: '20–29', min: 20, max: 29 },
      { label: '30+', min: 30, max: 1000000 },
    ];
    const distribution = buckets.map((b) => ({
      label: b.label,
      count: store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND level >= ? AND level <= ?', guildId, b.min, b.max).count,
    }));
    const startDay = new Date(Date.now() - 13 * 86400000).toISOString().slice(0, 10);
    const raw = store.all(
      'SELECT day, SUM(messages) AS messages, SUM(xp) AS xp FROM activity_daily WHERE guild_id = ? AND day >= ? GROUP BY day ORDER BY day ASC',
      guildId,
      startDay,
    );
    const map = new Map(raw.map((r) => [r.day, r]));
    const activity = [];
    for (let i = 13; i >= 0; i -= 1) {
      const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      activity.push({ day, messages: Number(map.get(day)?.messages) || 0, xp: Number(map.get(day)?.xp) || 0 });
    }
    res.json({
      stats: {
        users: stats.users,
        totalXp: stats.total_xp,
        avgLevel: Math.round(Number(stats.avg_level) * 10) / 10,
        maxLevel: stats.max_level,
        ranksCount: levels.listRanks().length,
        xpForNextFormula: { base: leveling.base, exponent: leveling.exponent, customThresholds: leveling.thresholds.length },
      },
      top: levels.leaderboard({ limit: 10, offset: 0 }).map((u) => ({ ...u, displayName: u.display_name || u.username, avatarUrl: avatarUrl(u.user_id, u.avatar) })),
      distribution,
      activity,
      recentLevelUps: levels.recentLevelUps(10),
    });
  });

  api.get('/levels/users', requirePerm('levels.view'), (req, res) => {
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 25, maxLimit: 100 });
    const search = cleanText(req.query.search, 80);
    const where = ['u.guild_id = ?'];
    const params = [guildId];
    if (search) {
      const like = `%${escapeSqlLike(search)}%`;
      where.push("(u.user_id LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\')");
      params.push(like, like, like);
    }
    const inner = `SELECT u.*, RANK() OVER (ORDER BY u.xp DESC, u.user_id ASC) AS rank FROM users u WHERE ${where.join(' AND ')}`;
    const total = store.get(`SELECT COUNT(*) AS count FROM (${inner}) x`, ...params).count;
    const rows = store.all(`SELECT * FROM (${inner}) x ORDER BY x.xp DESC, x.user_id ASC LIMIT ? OFFSET ?`, ...params, limit, offset);
    const leveling = settings.get('leveling');
    res.json({
      items: rows.map((row) => ({
        ...decorateUser(row),
        progress: xpProgress(row.xp, row.level, leveling),
        nextLevelXp: xpForLevel(row.level + 1, leveling),
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  });

  // ---------- Cases / punishments ----------

  api.get('/cases', requirePerm('moderation.view'), (req, res) => {
    const data = listCases(store, guildId, req.query);
    res.json({ ...data, types: CASE_TYPES, statuses: CASE_STATUSES });
  });

  api.get('/cases/:id', requirePerm('moderation.view'), (req, res) => {
    const detail = getCaseDetail(store, guildId, toInt(req.params.id, 0));
    if (!detail) throw new HttpError(404, 'Sprawa nie istnieje.');
    res.json({
      ...detail,
      user: detail.user ? { ...detail.user, avatarUrl: avatarUrl(detail.user.user_id, detail.user.avatar) } : null,
      moderator: detail.moderator
        ? { ...detail.moderator, avatarUrl: avatarUrl(detail.moderator.user_id, detail.moderator.avatar) }
        : { user_id: detail.moderator_id, display_name: detail.moderator_tag, username: detail.moderator_tag, avatarUrl: avatarUrl(detail.moderator_id, null) },
    });
  });

  api.post('/cases/:id/notes', requirePerm('players.manage'), (req, res) => {
    const caseId = toInt(req.params.id, 0);
    const text = cleanMultiline(req.body?.text, 1500);
    if (!text) throw new HttpError(400, 'Treść notatki jest wymagana.');
    const note = addCaseNote(store, guildId, caseId, actorOf(req), text);
    audit(req, 'case.note.add', 'case', caseId, { noteId: note.id, text: truncate(text, 200) });
    logPanel(req, `Dodano notatkę do sprawy #${caseId}`, { Notatka: truncate(text, 200) });
    res.json({ note });
  });

  api.post('/cases/:id/revoke', requireAnyPerm('moderation.warn', 'moderation.timeout', 'moderation.kick', 'moderation.ban'), async (req, res) => {
    const caseId = toInt(req.params.id, 0);
    const reason = cleanText(req.body?.reason, 300) || 'Uchylenie kary z panelu';
    const result = await bridge.action('revoke', { caseId, reason }, actorOf(req));
    audit(req, 'case.revoke', 'case', caseId, { reason });
    res.json(result);
  });

  // ---------- Actions ----------

  const ACTION_PERMISSION = {
    warn: 'moderation.warn',
    timeout: 'moderation.timeout',
    untimeout: 'moderation.timeout',
    kick: 'moderation.kick',
    ban: 'moderation.ban',
    unban: 'moderation.ban',
    purge: 'moderation.kick',
    roles: 'moderation.kick',
    slowmode: 'moderation.timeout',
    lock: 'moderation.timeout',
    unlock: 'moderation.timeout',
    note: 'players.manage',
    revoke: null,
  };
  api.post('/actions', async (req, res) => {
    const action = String(req.body?.action || '');
    if (!ACTION_WHITELIST.includes(action)) throw new HttpError(400, 'Nieznana akcja moderacyjna.');
    const needed = ACTION_PERMISSION[action];
    const allowed = needed
      ? can(req.account, needed)
      : ['moderation.warn', 'moderation.timeout', 'moderation.kick', 'moderation.ban'].some((p) => can(req.account, p));
    if (!allowed) throw new HttpError(403, `Brak uprawnienia do akcji: ${action}.`);
    const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
    try {
      const result = await bridge.action(action, payload, actorOf(req));
      audit(req, `action.${action}`, payload.userId || payload.channelId || null, null, { payload: truncate(JSON.stringify(payload), 500), message: result?.message || '' }, 'success');
      res.json(result);
    } catch (error) {
      audit(req, `action.${action}`, payload.userId || payload.channelId || null, null, { payload: truncate(JSON.stringify(payload), 500), error: truncate(error?.message || 'błąd', 300) }, 'failure');
      throw error;
    }
  });

  // ---------- Settings: moderation, levels, welcome, channels ----------

  api.get('/settings/moderation', requirePerm('bot.settings'), (req, res) => {
    res.json({ settings: settings.get('moderation', { fresh: true }) });
  });

  api.patch('/settings/moderation', requirePerm('bot.settings'), async (req, res) => {
    const snap = await getSnapshot();
    const body = req.body || {};
    const current = settings.get('moderation', { fresh: true });
    assertRoleList(snap, body.modRoles, 'role moderatorów');
    assertRoleList(snap, body.adminRoles, 'role administratorów');
    const channels = body.logChannels && typeof body.logChannels === 'object' ? body.logChannels : null;
    if (channels) {
      for (const [key, value] of Object.entries(channels)) {
        if (value) assertChannel(snap, value, `logi: ${key}`);
      }
    }
    const patch = {};
    for (const key of ['modRoles', 'adminRoles', 'defaultTimeoutMinutes', 'warnExpiryDays', 'defaultBanDeleteDays', 'dmOnPunishment', 'logChannels']) {
      if (key in body) patch[key] = body[key];
    }
    const updated = settings.update('moderation', patch, req.session.user_id);
    logSettings(req, 'Zmieniono ustawienia moderacji', {
      RoleModeratorów: updated.modRoles.length,
      RoleAdministratorów: updated.adminRoles.length,
      DomyślnyTimeout: `${updated.defaultTimeoutMinutes} min`,
      KanałyLogów: Object.entries(updated.logChannels).filter(([, v]) => v).map(([k]) => k).join(', ') || 'brak',
    });
    void current;
    res.json({ settings: updated });
  });

  api.get('/settings/leveling', requirePerm('levels.view'), (req, res) => {
    res.json({ settings: settings.get('leveling', { fresh: true }) });
  });

  api.patch('/settings/leveling', requirePerm('levels.manage'), async (req, res) => {
    const snap = await getSnapshot();
    const body = req.body || {};
    if (Array.isArray(body.excludedChannels)) for (const id of body.excludedChannels) assertChannel(snap, id, 'kanał wykluczony z XP');
    if (Array.isArray(body.excludedRoles)) for (const id of body.excludedRoles) assertRole(snap, id, 'rola wykluczona z XP');
    if (body.announceChannelId) assertChannel(snap, body.announceChannelId, 'kanał ogłoszeń poziomów');
    if (body.eventAnnounceChannelId) assertChannel(snap, body.eventAnnounceChannelId, 'kanał ogłoszeń eventów');
    const patch = {};
    for (const key of ['xpEnabled', 'xpMin', 'xpMax', 'cooldownSeconds', 'antiSpamMinLength', 'antiSpamDuplicateWindowSeconds', 'antiSpamMaxDuplicates', 'thresholds', 'excludedChannels', 'excludedCategories', 'excludedRoles', 'voiceEnabled', 'voiceXp', 'voiceIntervalSeconds', 'voiceMinUsers', 'voiceIgnoreMuted', 'voiceIgnoreDeafened', 'voiceExcludedChannels', 'voiceExcludedCategories', 'announce', 'announceChannelId', 'announceTemplate', 'announceCard', 'dmEnabled', 'dmTemplate', 'autoAssignRoles', 'eventAnnounceChannelId', 'eventEndAnnounce', 'stackRewards', 'base', 'exponent']) {
      if (key in body) patch[key] = body[key];
    }
    const updated = settings.update('leveling', patch, req.session.user_id);
    logSettings(req, 'Zmieniono ustawienia poziomów', {
      XP: `${updated.xpMin}–${updated.xpMax}`,
      Cooldown: `${updated.cooldownSeconds} s`,
      ProgiWłasne: String(updated.thresholds.length),
      Ogłaszanie: updated.announce ? 'tak' : 'nie',
      KanałOgłoszeń: updated.announceChannelId || 'bieżący kanał',
    });
    res.json({ settings: updated });
  });

  api.get('/settings/welcome', requirePerm('bot.settings'), (req, res) => {
    res.json({ settings: settings.get('welcome', { fresh: true }), presets: WELCOME_PRESETS });
  });

  api.patch('/settings/welcome', requirePerm('bot.settings'), async (req, res) => {
    const snap = await getSnapshot();
    const body = req.body || {};
    if (body.channelId) assertChannel(snap, body.channelId, 'kanał powitań');
    if (body.leave?.channelId) assertChannel(snap, body.leave.channelId, 'kanał pożegnań');
    if (Array.isArray(body.autoRoles)) assertRoleList(snap, body.autoRoles, 'automatyczne role', { assignable: true });
    const patch = {};
    for (const key of ['enabled', 'channelId', 'content', 'embed', 'deleteAfterSeconds', 'autoRoles', 'leave']) {
      if (key in body) patch[key] = body[key];
    }
    const updated = settings.update('welcome', patch, req.session.user_id);
    logSettings(req, 'Zmieniono ustawienia powitań i automatycznych ról', {
      Powitania: updated.enabled ? `włączone (${updated.channelId || 'brak kanału'})` : 'wyłączone',
      Pożegnania: updated.leave?.enabled ? `włączone (${updated.leave.channelId || 'brak kanału'})` : 'wyłączone',
      AutomatyczneRole: String(updated.autoRoles.length),
    });
    res.json({ settings: updated });
  });

  api.post('/welcome/test', requirePerm('bot.settings'), async (req, res) => {
    const kind = req.body?.kind === 'leave' ? 'leave' : 'welcome';
    const result = await bridge.welcomeTest(kind, actorOf(req));
    audit(req, 'welcome.test', 'settings', kind, { channelId: result.channelId, messageId: result.messageId });
    res.json(result);
  });

  api.get('/settings/suggestions', requirePerm('bot.settings'), (req, res) => {
    res.json({ settings: settings.get('suggestions', { fresh: true }) });
  });

  api.patch('/settings/suggestions', requirePerm('bot.settings'), async (req, res) => {
    const snap = await getSnapshot();
    const body = req.body || {};
    if (body.channelId) assertChannel(snap, body.channelId, 'kanał propozycji');
    const patch = {};
    for (const key of ['enabled', 'channelId', 'deleteOriginal', 'color']) {
      if (key in body) patch[key] = body[key];
    }
    const updated = settings.update('suggestions', patch, req.session.user_id);
    logSettings(req, 'Zmieniono ustawienia kanału propozycji', {
      Włączone: updated.enabled ? 'tak' : 'nie',
      Kanał: updated.channelId || 'brak',
      UsuwanieOryginału: updated.deleteOriginal ? 'tak' : 'nie',
    });
    res.json({ settings: updated });
  });

  api.get('/channels', requirePerm('bot.settings'), async (req, res) => {
    const snap = await getSnapshot();
    const mod = settings.get('moderation', { fresh: true });
    const lvl = settings.get('leveling', { fresh: true });
    const welcome = settings.get('welcome', { fresh: true });
    const games = settings.get('games', { fresh: true });
    const suggestions = settings.get('suggestions', { fresh: true });
    const usage = {};
    const add = (channelId, label) => {
      if (!channelId) return;
      (usage[channelId] ||= []).push(label);
    };
    for (const [key, id] of Object.entries(mod.logChannels || {})) add(id, `Logi: ${LOG_CATEGORIES.find((c) => c.key === key)?.name || key}`);
    add(lvl.announceChannelId, 'Ogłoszenia poziomów');
    add(welcome.channelId, 'Powitania');
    add(welcome.leave?.channelId, 'Pożegnania');
    add(suggestions.channelId, 'Propozycje');
    for (const game of GAME_KEYS) add(games[game]?.channelId, `Gra: ${GAME_META[game].name}`);
    res.json({ channels: snap.channels || [], categories: [...new Set((snap.channels || []).map((c) => c.category).filter(Boolean))], logChannels: mod.logChannels, suggestions, usage, fetchedAt: snap.fetchedAt || null });
  });

  api.patch('/settings/channels', requirePerm('bot.settings'), async (req, res) => {
    const snap = await getSnapshot();
    const logChannels = req.body?.logChannels && typeof req.body.logChannels === 'object' ? req.body.logChannels : {};
    for (const [key, value] of Object.entries(logChannels)) {
      if (value) assertChannel(snap, value, `logi: ${key}`);
    }
    const updated = settings.update('moderation', { logChannels }, req.session.user_id);
    logSettings(req, 'Zmieniono kanały logów serwerowych', {
      Kanały: Object.entries(updated.logChannels).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ') || 'wszystkie wyłączone',
    });
    res.json({ logChannels: updated.logChannels });
  });

  // ---------- Statystyki serwera ----------

  api.get('/server-stats', requirePerm('dashboard.view'), async (req, res) => {
    const snap = await getSnapshot();
    const count = (sql, ...params) => Number(store.get(sql, ...params)?.count) || 0;
    const membersInGuild = count('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND in_guild = 1 AND bot = 0', guildId);
    const membersTracked = count('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND bot = 0', guildId);
    const membersLeft = count('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND bot = 0 AND in_guild = 0', guildId);
    const xpOwners = count('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND bot = 0 AND xp > 0', guildId);
    const active7 = count('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND bot = 0 AND in_guild = 1 AND last_active_at >= ?', guildId, Date.now() - 7 * 86400000);
    const totals = store.get(
      'SELECT COALESCE(SUM(xp),0) AS xp, COALESCE(SUM(message_count),0) AS messages, COALESCE(SUM(voice_seconds),0) AS voice_seconds, COALESCE(AVG(level),0) AS avg_level FROM users WHERE guild_id = ? AND bot = 0 AND in_guild = 1',
      guildId,
    );
    const roleCounts = new Map(
      store
        .all(
          `SELECT j.value AS role_id, COUNT(*) AS count FROM users u, json_each(u.roles) j
           WHERE u.guild_id = ? AND u.in_guild = 1 AND u.bot = 0 GROUP BY j.value`,
          guildId,
        )
        .map((r) => [String(r.role_id), Number(r.count) || 0]),
    );
    const roles = (snap.roles || []).map((r) => ({ ...r, members: roleCounts.get(String(r.id)) || 0 }));
    const rolesWithMembers = roles.filter((r) => r.members > 0).sort((a, b) => b.members - a.members || b.position - a.position);
    const roleless = count("SELECT COUNT(*) AS count FROM users u WHERE u.guild_id = ? AND u.in_guild = 1 AND u.bot = 0 AND json_array_length(u.roles) = 0", guildId);
    const membersWithAnyRole = count("SELECT COUNT(*) AS count FROM users u WHERE u.guild_id = ? AND u.in_guild = 1 AND u.bot = 0 AND json_array_length(u.roles) > 0", guildId);
    const ranks = levels.listRanks().map((rank) => ({
      ...rank,
      members: count('SELECT COUNT(*) AS count FROM users WHERE guild_id = ? AND bot = 0 AND in_guild = 1 AND xp >= ?', guildId, rank.xp_required),
    }));
    const channels = snap.channels || [];
    res.json({
      guild: snap.guild || { id: guildId, name: '', icon: null },
      fetchedAt: snap.fetchedAt || null,
      members: {
        onServer: membersInGuild,
        inDatabase: membersTracked,
        left: membersLeft,
        withXp: xpOwners,
        active7d: active7,
        withAnyRole: membersWithAnyRole,
        withoutRole: roleless,
      },
      totals: {
        xp: Number(totals?.xp) || 0,
        messages: Number(totals?.messages) || 0,
        voiceSeconds: Number(totals?.voice_seconds) || 0,
        avgLevel: Math.round((Number(totals?.avg_level) || 0) * 10) / 10,
      },
      roles,
      rolesWithMembers,
      ranks,
      channels: {
        total: channels.length,
        text: channels.filter((c) => c.sendable).length,
        categories: channels.filter((c) => c.type === 4).length,
      },
    });
  });

  // ---------- Role Discord ----------

  function validateDiscordRoleBody(body, { requireAll = false } = {}) {
    const input = body && typeof body === 'object' ? body : {};
    const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
    const out = {};
    if (requireAll || has('name')) {
      const name = cleanText(input.name, 100);
      if (name.length < 1) throw new HttpError(400, 'Podaj nazwę roli.');
      out.name = name;
    }
    if (requireAll || has('color')) {
      if (!isValidHexColor(input.color)) throw new HttpError(400, 'Kolor roli musi mieć format #RRGGBB.');
      out.color = String(input.color).toUpperCase();
    }
    if (requireAll || has('hoist')) out.hoist = input.hoist === true;
    if (requireAll || has('mentionable')) out.mentionable = input.mentionable === true;
    if (requireAll || has('permissions')) out.permissions = normalizeDiscordPermissions(input.permissions);
    return out;
  }

  api.get('/discord-roles', requirePerm('discord.roles'), async (req, res) => {
    const snap = await getSnapshot();
    const bot = await bridge.status();
    res.json({
      roles: snap.roles || [],
      permissionsCatalog: DISCORD_PERMISSIONS,
      botOffline: Boolean(bot.offline || !bot.ready),
      fetchedAt: snap.fetchedAt || null,
    });
  });

  api.post('/discord-roles', requirePerm('discord.roles'), async (req, res) => {
    const input = validateDiscordRoleBody(req.body, { requireAll: true });
    const actor = actorOf(req);
    const result = await bridge.createDiscordRole(input, actor);
    await getSnapshot();
    audit(req, 'discord_role.create', 'role', result.role.id, { name: result.role.name, color: result.role.color, permissions: input.permissions }, 'success');
    logPanel(req, `Utworzono rolę Discord „${result.role.name}”`, { Rola: result.role.name, ID: result.role.id });
    res.status(201).json(result);
  });

  api.patch('/discord-roles/:id', requirePerm('discord.roles'), async (req, res) => {
    const roleId = String(req.params.id || '');
    if (!isSnowflake(roleId)) throw new HttpError(400, 'Nieprawidłowe ID roli.');
    const input = validateDiscordRoleBody(req.body, { requireAll: false });
    if (Object.keys(input).length === 0) throw new HttpError(400, 'Brak zmian do zapisania.');
    const actor = actorOf(req);
    const result = await bridge.updateDiscordRole(roleId, input, actor);
    await getSnapshot();
    audit(req, 'discord_role.update', 'role', roleId, { name: result.role.name, color: result.role.color, ...(input.permissions ? { permissions: input.permissions } : {}) }, 'success');
    logPanel(req, `Zmieniono rolę Discord „${result.role.name}”`, { Rola: result.role.name, ID: result.role.id });
    res.json(result);
  });

  // ---------- Ranks / presets ----------

  function rankDecorated(rank, snap) {
    const role = rank.role_id ? snap.roles?.find((r) => r.id === rank.role_id) : null;
    return {
      ...rank,
      role: role || null,
      xpLevel: levelForXp(rank.xp_required, settings.get('leveling')),
    };
  }

  function validateRankInput(snap, input, existing = null) {
    const out = {};
    if ('name' in input || !existing) {
      const name = cleanText(input.name, 80);
      if (name.length < 1) throw new HttpError(400, 'Nazwa rangi jest wymagana.');
      out.name = name;
    }
    if ('color' in input || !existing) {
      if (!isValidHexColor(input.color)) throw new HttpError(400, 'Kolor rangi musi mieć format #RRGGBB.');
      out.color = String(input.color).toUpperCase();
    }
    if ('xp_required' in input || !existing) {
      const xp = Math.round(Number(input.xp_required));
      if (!Number.isFinite(xp) || xp < 1 || xp > 1_000_000_000) throw new HttpError(400, 'Próg XP musi być liczbą od 1 do 1 000 000 000.');
      out.xp_required = xp;
    }
    if ('sort_order' in input || !existing) {
      out.sort_order = toInt(input.sort_order, existing?.sort_order ?? 0);
    }
    if ('description' in input || !existing) {
      out.description = cleanText(input.description, 300);
    }
    if ('role_id' in input) {
      const roleId = input.role_id ? String(input.role_id) : null;
      if (roleId) assertRole(snap, roleId, 'rola rangi', { assignable: true });
      out.role_id = roleId;
    }
    return out;
  }

  api.get('/ranks', requirePerm('levels.view'), async (req, res) => {
    const snap = await getSnapshot();
    const ranks = levels.listRanks().map((r) => rankDecorated(r, snap));
    const leveling = settings.get('leveling');
    res.json({
      ranks,
      presets: RANK_PRESETS,
      stackRewards: leveling.stackRewards,
      formula: { base: leveling.base, exponent: leveling.exponent, thresholds: leveling.thresholds },
      channels: snap.channels || [],
      roles: snap.roles || [],
      xpForLevel: [1, 2, 3, 4, 5, 7, 10, 15, 20, 30].map((l) => ({ level: l, xp: xpForLevel(l, leveling) })),
    });
  });

  api.post('/ranks', requirePerm('levels.manage'), async (req, res) => {
    const snap = await getSnapshot();
    const input = validateRankInput(snap, req.body || {}, null);
    if (input.role_id) {
      const used = store.get('SELECT id, name FROM ranks WHERE guild_id = ? AND role_id = ?', guildId, input.role_id);
      if (used) throw new HttpError(409, `Rola jest już przypisana do rangi „${used.name}”.`);
    }
    const ts = Date.now();
    const id = store.insert(
      'INSERT INTO ranks (guild_id, name, color, xp_required, sort_order, description, role_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      guildId,
      input.name,
      input.color,
      input.xp_required,
      input.sort_order,
      input.description,
      input.role_id || null,
      ts,
      ts,
    );
    const rank = store.get('SELECT * FROM ranks WHERE id = ?', id);
    logSettings(req, `Dodano rangę „${rank.name}” (próg ${rank.xp_required} XP)`, { Ranga: rank.name, XP: String(rank.xp_required), Rola: rank.role_id || 'brak' });
    res.status(201).json({ rank: rankDecorated(rank, snap) });
  });

  api.patch('/ranks/:id', requirePerm('levels.manage'), async (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get('SELECT * FROM ranks WHERE id = ? AND guild_id = ?', id, guildId);
    if (!existing) throw new HttpError(404, 'Ranga nie istnieje.');
    const snap = await getSnapshot();
    const input = validateRankInput(snap, req.body || {}, existing);
    if (input.role_id) {
      const used = store.get('SELECT id, name FROM ranks WHERE guild_id = ? AND role_id = ? AND id != ?', guildId, input.role_id, id);
      if (used) throw new HttpError(409, `Rola jest już przypisana do rangi „${used.name}”.`);
    }
    const next = { ...existing, ...input };
    store.run(
      'UPDATE ranks SET name = ?, color = ?, xp_required = ?, sort_order = ?, description = ?, role_id = ?, updated_at = ? WHERE id = ? AND guild_id = ?',
      next.name,
      next.color,
      next.xp_required,
      next.sort_order,
      next.description,
      next.role_id || null,
      Date.now(),
      id,
      guildId,
    );
    const rank = store.get('SELECT * FROM ranks WHERE id = ?', id);
    logSettings(req, `Zmieniono rangę „${rank.name}”`, { Ranga: rank.name, XP: String(rank.xp_required), Kolor: rank.color, Rola: rank.role_id || 'brak' });
    res.json({ rank: rankDecorated(rank, snap) });
  });

  api.delete('/ranks/:id', requirePerm('levels.manage'), (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get('SELECT * FROM ranks WHERE id = ? AND guild_id = ?', id, guildId);
    if (!existing) throw new HttpError(404, 'Ranga nie istnieje.');
    store.run('DELETE FROM ranks WHERE id = ? AND guild_id = ?', id, guildId);
    logSettings(req, `Usunięto rangę „${existing.name}” z systemu XP`, { Ranga: existing.name, Uwaga: 'Rola Discord pozostaje na serwerze' });
    res.json({ ok: true, message: `Usunięto rangę „${existing.name}” z systemu XP. Rola na Discordzie nie została usunięta.` });
  });

  api.post('/ranks/apply-preset', requirePerm('levels.manage'), async (req, res) => {
    const presetId = String(req.body?.presetId || '');
    const preset = RANK_PRESETS.find((p) => p.id === presetId);
    if (!preset) throw new HttpError(404, 'Nie znaleziono presetu rang.');
    const result = await bridge.applyPreset(presetId, Boolean(req.body?.createDiscordRoles), actorOf(req));
    audit(req, 'ranks.apply_preset', 'preset', presetId, { replaced: true, createDiscordRoles: Boolean(req.body?.createDiscordRoles), createdRoles: result.createdRoles?.length || 0 });
    res.json(result);
  });

  api.post('/ranks/sync', requirePerm('levels.manage'), async (req, res) => {
    const result = await bridge.syncRanks(req.body?.createMissing !== false, actorOf(req));
    audit(req, 'ranks.sync', 'ranks', null, { created: result.created, updated: result.updated, errors: result.errors });
    res.json(result);
  });

  // ---------- Logs ----------

  api.get('/logs', requirePerm('logs.view'), (req, res) => {
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 30, maxLimit: 100 });
    const where = ['l.guild_id = ?'];
    const params = [guildId];
    const q = req.query;
    if (q.type && LOG_TYPES[String(q.type)]) {
      where.push('l.type = ?');
      params.push(String(q.type));
    }
    if (q.category && LOG_CATEGORIES.some((c) => c.key === q.category)) {
      where.push('l.category = ?');
      params.push(String(q.category));
    }
    if (q.userId && isSnowflake(String(q.userId))) {
      where.push('l.target_id = ?');
      params.push(String(q.userId));
    }
    if (q.moderatorId && isSnowflake(String(q.moderatorId))) {
      where.push('l.actor_id = ?');
      params.push(String(q.moderatorId));
    }
    if (q.search) {
      const like = `%${escapeSqlLike(cleanText(q.search, 80))}%`;
      where.push("(l.summary LIKE ? ESCAPE '\\' OR l.details LIKE ? ESCAPE '\\' OR l.target_tag LIKE ? ESCAPE '\\' OR l.actor_tag LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    addDateFilters(where, params, q, 'l.created_at');
    const whereSql = where.join(' AND ');
    const total = store.get(`SELECT COUNT(*) AS count FROM logs l WHERE ${whereSql}`, ...params).count;
    const rows = store
      .all(`SELECT l.* FROM logs l WHERE ${whereSql} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset)
      .map((row) => ({ ...row, details: parseJson(row.details, {}) }));
    res.json({ items: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)), types: LOG_TYPES, categories: LOG_CATEGORIES });
  });

  // ---------- Invites ----------

  api.get('/invites/overview', requirePerm('invites.view'), async (req, res) => {
    const totals = store.get(
      `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END),0) AS active,
              COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END),0) AS left_count,
              COALESCE(SUM(CASE WHEN is_unknown = 1 THEN 1 ELSE 0 END),0) AS unknown,
              COUNT(DISTINCT CASE WHEN inviter_id IS NOT NULL THEN inviter_id END) AS inviters
       FROM invite_joins WHERE guild_id = ?`,
      guildId,
    );
    const leaderboard = store
      .all(
        `SELECT inviter_id, COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END),0) AS active,
                COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END),0) AS left_count
         FROM invite_joins WHERE guild_id = ? AND inviter_id IS NOT NULL
         GROUP BY inviter_id ORDER BY total DESC, active DESC LIMIT 20`,
        guildId,
      )
      .map((row) => {
        const user = getUser(store, guildId, row.inviter_id);
        return { ...row, user: user ? mapUserLite(user) : { id: row.inviter_id, displayName: row.inviter_id, username: '', avatarUrl: avatarUrl(row.inviter_id, null) } };
      });
    const links = store.all('SELECT * FROM invites WHERE guild_id = ? ORDER BY uses DESC, last_seen_at DESC LIMIT 100', guildId).map((row) => {
      const user = row.inviter_id ? getUser(store, guildId, row.inviter_id) : null;
      return { ...row, link: inviteUrl(row.code), inviter: user ? mapUserLite(user) : null };
    });
    const recent = store.all('SELECT * FROM invite_joins WHERE guild_id = ? ORDER BY joined_at DESC, id DESC LIMIT 12', guildId).map((row) => {
      const joined = getUser(store, guildId, row.user_id);
      const inviter = row.inviter_id ? getUser(store, guildId, row.inviter_id) : null;
      return { ...row, link: inviteUrl(row.invite_code), user: joined ? mapUserLite(joined) : null, inviter: inviter ? mapUserLite(inviter) : null };
    });
    const bot = await bridge.status();
    res.json({
      stats: {
        total: totals.total,
        active: totals.active,
        left: totals.left_count,
        unknown: totals.unknown,
        inviters: totals.inviters,
        activeLinks: links.length,
      },
      leaderboard,
      links,
      recent,
      tracker: bot.invites || null,
      botOffline: Boolean(bot.offline),
      limitations: [
        'Discord nie wysyła w zdarzeniu dołączenia informacji, którego zaproszenia użył nowy członek. Bot porównuje liczniki użyć po partii dołączeń.',
        'Gdy w krótkim czasie użyto kilku różnych zaproszeń, przypisanie jest niejednoznaczne — takie dołączenia są oznaczone jako nieznane, zamiast zgadywać.',
        'Linki vanity (discord.gg/nazwa) nie mają twórcy. Są zapisywane jako źródło „vanity” bez osoby zapraszającej.',
        'Śledzenie wymaga uprawnienia bota „Zarządzanie serwerem”. Po zmianie zaproszeń poza botem liczniki są aktualizowane przy każdej partii dołączeń.',
      ],
    });
  });

  api.get('/invites', requirePerm('invites.view'), (req, res) => {
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 30, maxLimit: 100 });
    const q = req.query;
    const where = ['j.guild_id = ?'];
    const params = [guildId];
    if (q.status === 'active') where.push('j.is_active = 1');
    else if (q.status === 'left') where.push('j.is_active = 0');
    else if (q.status === 'unknown') where.push('j.is_unknown = 1');
    if (q.inviterId && isSnowflake(String(q.inviterId))) {
      where.push('j.inviter_id = ?');
      params.push(String(q.inviterId));
    }
    if (q.search) {
      const like = `%${escapeSqlLike(cleanText(q.search, 80))}%`;
      where.push("(j.user_id LIKE ? ESCAPE '\\' OR j.invite_code LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR inv.display_name LIKE ? ESCAPE '\\' OR inv.username LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like, like, like);
    }
    addDateFilters(where, params, q, 'j.joined_at');
    const whereSql = where.join(' AND ');
    const joins = `FROM invite_joins j
      LEFT JOIN users u ON u.guild_id = j.guild_id AND u.user_id = j.user_id
      LEFT JOIN users inv ON inv.guild_id = j.guild_id AND inv.user_id = j.inviter_id`;
    const total = store.get(`SELECT COUNT(*) AS count ${joins} WHERE ${whereSql}`, ...params).count;
    const rows = store.all(
      `SELECT j.*, u.username AS user_username, u.display_name AS user_display_name, u.avatar AS user_avatar,
              inv.username AS inviter_username, inv.display_name AS inviter_display_name, inv.avatar AS inviter_avatar
       ${joins} WHERE ${whereSql} ORDER BY j.joined_at DESC, j.id DESC LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset,
    );
    res.json({
      items: rows.map((r) => ({
        ...r,
        link: inviteUrl(r.invite_code),
        user: { id: r.user_id, username: r.user_username, displayName: r.user_display_name || r.user_username || r.user_id, avatarUrl: avatarUrl(r.user_id, r.user_avatar) },
        inviter: r.inviter_id
          ? { id: r.inviter_id, username: r.inviter_username, displayName: r.inviter_display_name || r.inviter_username || r.inviter_id, avatarUrl: avatarUrl(r.inviter_id, r.inviter_avatar) }
          : null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  });

  api.post('/invites/resync', requirePerm('invites.view'), async (req, res) => {
    const result = await bridge.resyncInvites(actorOf(req));
    audit(req, 'invites.resync', 'invites', null, { count: result.count });
    res.json(result);
  });

  // ---------- Embed builder ----------

  api.get('/embeds', requirePerm('embeds.view'), (req, res) => {
    const rows = store.all('SELECT * FROM embed_templates WHERE guild_id = ? ORDER BY updated_at DESC, id DESC', guildId);
    res.json({ templates: rows.map((row) => ({ ...row, data: parseJson(row.data, { embed: {}, buttons: [] }) })) });
  });

  api.post('/embeds/templates', requirePerm('embeds.manage'), (req, res) => {
    const name = cleanText(req.body?.name, 80);
    if (!name) throw new HttpError(400, 'Nazwa szablonu jest wymagana.');
    let data;
    try {
      data = sanitizeEmbedTemplateData(req.body?.data);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    const ts = Date.now();
    const id = store.insert(
      'INSERT INTO embed_templates (guild_id, name, data, created_by, created_by_tag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      guildId,
      name,
      JSON.stringify(data),
      req.session.user_id,
      actorTagOf(req),
      ts,
      ts,
    );
    audit(req, 'embed.template.create', 'embed_template', id, { name });
    res.status(201).json({ template: { id, guild_id: guildId, name, data, created_by: req.session.user_id, created_by_tag: actorTagOf(req), created_at: ts, updated_at: ts } });
  });

  api.patch('/embeds/templates/:id', requirePerm('embeds.manage'), (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get('SELECT * FROM embed_templates WHERE id = ? AND guild_id = ?', id, guildId);
    if (!existing) throw new HttpError(404, 'Szablon nie istnieje.');
    const name = 'name' in (req.body || {}) ? cleanText(req.body.name, 80) : existing.name;
    if (!name) throw new HttpError(400, 'Nazwa szablonu jest wymagana.');
    let data = parseJson(existing.data, {});
    if ('data' in (req.body || {})) {
      try {
        data = sanitizeEmbedTemplateData(req.body.data);
      } catch (error) {
        throw new HttpError(400, error.message);
      }
    }
    const ts = Date.now();
    store.run('UPDATE embed_templates SET name = ?, data = ?, updated_at = ? WHERE id = ? AND guild_id = ?', name, JSON.stringify(data), ts, id, guildId);
    audit(req, 'embed.template.update', 'embed_template', id, { name });
    res.json({ template: { ...existing, name, data, updated_at: ts } });
  });

  api.delete('/embeds/templates/:id', requirePerm('embeds.manage'), (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get('SELECT * FROM embed_templates WHERE id = ? AND guild_id = ?', id, guildId);
    if (!existing) throw new HttpError(404, 'Szablon nie istnieje.');
    store.run('DELETE FROM embed_templates WHERE id = ? AND guild_id = ?', id, guildId);
    audit(req, 'embed.template.delete', 'embed_template', id, { name: existing.name });
    res.json({ ok: true });
  });

  api.post('/embeds/templates/:id/duplicate', requirePerm('embeds.manage'), (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get('SELECT * FROM embed_templates WHERE id = ? AND guild_id = ?', id, guildId);
    if (!existing) throw new HttpError(404, 'Szablon nie istnieje.');
    const name = `${existing.name} (kopia)`.slice(0, 80);
    const ts = Date.now();
    const newId = store.insert(
      'INSERT INTO embed_templates (guild_id, name, data, created_by, created_by_tag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      guildId,
      name,
      existing.data,
      req.session.user_id,
      actorTagOf(req),
      ts,
      ts,
    );
    audit(req, 'embed.template.duplicate', 'embed_template', newId, { from: id, name });
    res.status(201).json({ template: { id: newId, guild_id: guildId, name, data: parseJson(existing.data, {}), created_by: req.session.user_id, created_by_tag: actorTagOf(req), created_at: ts, updated_at: ts } });
  });

  api.post('/embeds/send', requirePerm('embeds.manage'), async (req, res) => {
    let data;
    try {
      data = sanitizeEmbedTemplateData(req.body?.data);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    const result = await bridge.sendEmbed(String(req.body?.channelId || ''), data, actorOf(req));
    audit(req, 'embed.send', 'channel', req.body?.channelId || null, { messageId: result.messageId, buttons: result.buttons });
    res.json(result);
  });

  // ---------- Games ----------

  async function gamesPayload() {
    const snap = await getSnapshot();
    return {
      games: GAME_KEYS.map((g) => gameViewer.gameView(g, { withPrompts: g === 'dokoncz' })),
      ai: {
        configured: Boolean(config.ai.apiKey),
        note: 'Tryb AI korzysta z zewnętrznego API zgodnego z OpenAI (AI_API_URL, AI_API_KEY, AI_MODEL). Brak konfiguracji lub błąd API oznacza akceptację odpowiedzi. Odrzucenie następuje tylko przy wysokiej pewności (≥ 0,9).',
      },
      channels: snap.channels || [],
      fetchedAt: snap.fetchedAt || null,
    };
  }

  api.get('/games', requirePerm('games.view'), async (req, res) => {
    res.json(await gamesPayload());
  });

  api.patch('/games/:game', requirePerm('games.manage'), async (req, res) => {
    const game = String(req.params.game);
    if (!GAME_KEYS.includes(game)) throw new HttpError(404, 'Nieznana gra.');
    const patch = req.body && typeof req.body === 'object' ? req.body : {};
    const snap = await getSnapshot();
    const oldCfg = settings.get('games', { fresh: true })[game];
    if ('channelId' in patch && patch.channelId) {
      assertChannel(snap, patch.channelId, `kanał gry ${GAME_META[game].name}`);
      const all = settings.get('games', { fresh: true });
      for (const other of GAME_KEYS) {
        if (other !== game && all[other]?.channelId === String(patch.channelId)) {
          throw new HttpError(409, `Ten kanał jest już przypisany do gry „${GAME_META[other].name}”. Jedna gra na kanał.`);
        }
      }
    }
    let updated;
    try {
      updated = settings.updateGame(game, patch, req.session.user_id);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    const oldChannel = oldCfg.channelId || null;
    const newChannel = updated.channelId || null;
    let warning = null;
    if (oldChannel !== newChannel) {
      try {
        const result = await bridge.gamesChannelChanged(game, oldChannel, actorOf(req));
        warning = result?.warning || null;
      } catch (error) {
        warning = `Ustawienia zapisano, ale bot nie mógł rozpocząć gry na nowym kanale: ${error.message}`;
      }
    }
    logSettings(req, `Zmieniono ustawienia gry ${GAME_META[game].name}`, {
      Gra: GAME_META[game].name,
      Włączona: updated.enabled ? 'tak' : 'nie',
      Kanał: newChannel ? `<#${newChannel}>` : 'brak',
      Tryb: updated.mode || undefined,
    });
    const payload = await gamesPayload();
    res.json({ config: updated, warning, ...payload });
  });

  api.post('/games/:game/reset', requirePerm('games.manage'), async (req, res) => {
    const game = String(req.params.game);
    if (!GAME_KEYS.includes(game)) throw new HttpError(404, 'Nieznana gra.');
    const promptId = req.body?.promptId ? toInt(req.body.promptId, 0) : null;
    const result = await bridge.resetGame(game, actorOf(req), promptId);
    audit(req, 'game.reset', 'game', game, { promptId });
    const payload = await gamesPayload();
    res.json({ ...result, ...payload });
  });

  api.get('/games/:game/history', requirePerm('games.view'), (req, res) => {
    const game = String(req.params.game);
    if (!GAME_KEYS.includes(game)) throw new HttpError(404, 'Nieznana gra.');
    const { page, limit, offset } = pageParams(req.query, { defaultLimit: 30, maxLimit: 100 });
    const where = ['h.guild_id = ?', 'h.game = ?'];
    const params = [guildId, game];
    if (req.query.correct === '1') where.push('h.correct = 1');
    else if (req.query.correct === '0') where.push('h.correct = 0');
    if (req.query.userId && isSnowflake(String(req.query.userId))) {
      where.push('h.user_id = ?');
      params.push(String(req.query.userId));
    }
    if (req.query.action) {
      where.push('h.action = ?');
      params.push(String(req.query.action));
    }
    const whereSql = where.join(' AND ');
    const total = store.get(`SELECT COUNT(*) AS count FROM game_history h WHERE ${whereSql}`, ...params).count;
    const rows = store
      .all(
        `SELECT h.*, u.display_name AS user_display_name, u.username AS user_username, u.avatar AS user_avatar
         FROM game_history h LEFT JOIN users u ON u.guild_id = h.guild_id AND u.user_id = h.user_id
         WHERE ${whereSql} ORDER BY h.created_at DESC, h.id DESC LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset,
      )
      .map((row) => ({ ...row, details: parseJson(row.details, {}) }));
    res.json({ items: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
  });

  // Prompty Dokończ tekst
  api.get('/games/dokoncz/prompts', requirePerm('games.view'), (req, res) => {
    const items = gameViewer.prompts(false);
    res.json({ items });
  });

  api.post('/games/dokoncz/prompts', requirePerm('games.manage'), (req, res) => {
    const prompt = cleanMultiline(req.body?.prompt, 500);
    if (prompt.length < 3) throw new HttpError(400, 'Początek tekstu musi mieć co najmniej 3 znaki.');
    const expected = normalizeExpected(req.body?.expected);
    const active = req.body?.active === undefined ? 1 : req.body?.active ? 1 : 0;
    const ts = Date.now();
    const id = store.insert(
      "INSERT INTO game_prompts (guild_id, game, prompt, expected, active, created_at, updated_at) VALUES (?, 'dokoncz', ?, ?, ?, ?, ?)",
      guildId,
      prompt,
      JSON.stringify(expected),
      active,
      ts,
      ts,
    );
    audit(req, 'game.prompt.create', 'game_prompt', id, { prompt: truncate(prompt, 120) });
    res.status(201).json({ prompt: { id, guild_id: guildId, game: 'dokoncz', prompt, expected, active, created_at: ts, updated_at: ts } });
  });

  api.patch('/games/dokoncz/prompts/:id', requirePerm('games.manage'), (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get("SELECT * FROM game_prompts WHERE id = ? AND guild_id = ? AND game = 'dokoncz'", id, guildId);
    if (!existing) throw new HttpError(404, 'Prompt nie istnieje.');
    const prompt = 'prompt' in (req.body || {}) ? cleanMultiline(req.body.prompt, 500) : existing.prompt;
    if (prompt.length < 3) throw new HttpError(400, 'Początek tekstu musi mieć co najmniej 3 znaki.');
    const expected = 'expected' in (req.body || {}) ? normalizeExpected(req.body.expected) : parseJson(existing.expected, []);
    const active = 'active' in (req.body || {}) ? (req.body.active ? 1 : 0) : existing.active;
    const ts = Date.now();
    store.run("UPDATE game_prompts SET prompt = ?, expected = ?, active = ?, updated_at = ? WHERE id = ? AND guild_id = ?", prompt, JSON.stringify(expected), active, ts, id, guildId);
    audit(req, 'game.prompt.update', 'game_prompt', id, { prompt: truncate(prompt, 120) });
    res.json({ prompt: { ...existing, prompt, expected, active, updated_at: ts } });
  });

  api.delete('/games/dokoncz/prompts/:id', requirePerm('games.manage'), (req, res) => {
    const id = toInt(req.params.id, 0);
    const existing = store.get("SELECT * FROM game_prompts WHERE id = ? AND guild_id = ? AND game = 'dokoncz'", id, guildId);
    if (!existing) throw new HttpError(404, 'Prompt nie istnieje.');
    store.run("DELETE FROM game_prompts WHERE id = ? AND guild_id = ? AND game = 'dokoncz'", id, guildId);
    audit(req, 'game.prompt.delete', 'game_prompt', id, { prompt: truncate(existing.prompt, 120) });
    res.json({ ok: true });
  });

  // ---------- Bot config / system ----------

  api.get('/settings/bot', requirePerm('bot.settings'), async (req, res) => {
    const bot = await bridge.status();
    res.json({
      settings: settings.get('bot', { fresh: true }),
      modulesMeta: MODULE_META,
      activityTypes: ACTIVITY_TYPES,
      statuses: BOT_STATUSES,
      bot,
      system: {
        startedAt: Date.now() - process.uptime() * 1000,
        uptimeSeconds: Math.floor(process.uptime()),
        backups: store.listBackups().slice(0, 10),
        backupIntervalHours: config.backupIntervalHours,
        backupKeep: config.backupKeep,
        databaseFile: 'data/bot.sqlite',
      },
    });
  });

  api.patch('/settings/bot', requirePerm('bot.settings'), async (req, res) => {
    const body = req.body || {};
    const patch = {};
    for (const key of ['status', 'activities', 'rotationIntervalSeconds', 'modules']) {
      if (key in body) patch[key] = body[key];
    }
    if (patch.modules && typeof patch.modules === 'object') {
      const current = settings.get('bot', { fresh: true }).modules;
      patch.modules = { ...current, ...patch.modules };
    }
    let updated;
    try {
      updated = settings.update('bot', patch, req.session.user_id);
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    let presence = null;
    let warning = null;
    try {
      presence = await bridge.refreshPresence();
    } catch (error) {
      warning = `Ustawienia zapisano, ale bot nie zastosował ich od razu: ${error.message}`;
    }
    logSettings(req, 'Zmieniono konfigurację bota', {
      Status: updated.status,
      Aktywności: updated.activities.map((a) => `${a.type}: ${a.text}`).join(' | '),
      Rotacja: `${updated.rotationIntervalSeconds} s`,
      Moduły: Object.entries(updated.modules).map(([k, v]) => `${k}:${v ? 'on' : 'off'}`).join(', '),
    });
    res.json({ settings: updated, presence, warning });
  });

  api.get('/system', requirePerm('bot.settings'), async (req, res) => {
    const bot = await bridge.status();
    const backups = store.listBackups();
    res.json({
      bot,
      backups,
      backupIntervalHours: config.backupIntervalHours,
      backupKeep: config.backupKeep,
      panel: {
        uptimeSeconds: Math.floor(process.uptime()),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        databaseFile: 'data/bot.sqlite',
        sessionTtlHours: config.sessionTtlHours,
        cookieSecure: config.cookieSecure,
        publicUrl: config.publicUrl,
      },
      counts: {
        users: store.get('SELECT COUNT(*) AS count FROM users WHERE guild_id = ?', guildId).count,
        cases: store.get('SELECT COUNT(*) AS count FROM cases WHERE guild_id = ?', guildId).count,
        logs: store.get('SELECT COUNT(*) AS count FROM logs WHERE guild_id = ?', guildId).count,
        inviteJoins: store.get('SELECT COUNT(*) AS count FROM invite_joins WHERE guild_id = ?', guildId).count,
        templates: store.get('SELECT COUNT(*) AS count FROM embed_templates WHERE guild_id = ?', guildId).count,
        prompts: store.get("SELECT COUNT(*) AS count FROM game_prompts WHERE guild_id = ? AND game = 'dokoncz'", guildId).count,
        ranks: store.get('SELECT COUNT(*) AS count FROM ranks WHERE guild_id = ?', guildId).count,
      },
    });
  });

  api.post('/system/backup', requirePerm('bot.settings'), (req, res) => {
    const backup = store.createBackup('manual');
    audit(req, 'system.backup', 'database', backup.file, { size: backup.size });
    logPanel(req, `Wykonano kopię zapasową bazy: ${backup.file}`, { Rozmiar: `${Math.round(backup.size / 1024)} KB` });
    res.json({ backup, backups: store.listBackups() });
  });

  api.post('/system/sync-members', requirePerm('bot.settings'), async (req, res) => {
    const result = await bridge.syncMembers(actorOf(req));
    audit(req, 'system.sync_members', 'guild', guildId, result);
    res.json(result);
  });

  api.use((req, res) => res.status(404).json({ error: 'Nie znaleziono endpointu API.' }));

  void log;
  return api;
}

export { PUNISHMENT_TYPES };
