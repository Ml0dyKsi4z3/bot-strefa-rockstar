import { escapeSqlLike, pageParams, parseJson, toInt } from '../lib/util.js';

export const CASE_TYPES = ['warn', 'timeout', 'kick', 'ban', 'roles_add', 'roles_remove'];
export const PUNISHMENT_TYPES = ['warn', 'timeout', 'kick', 'ban'];
export const CASE_STATUSES = ['active', 'completed', 'expired', 'revoked'];

export function createCase(store, guildId, data) {
  const ts = data.createdAt || Date.now();
  const status = data.status || 'active';
  const id = store.insert(
    `INSERT INTO cases (guild_id, case_number, user_id, user_tag, moderator_id, moderator_tag, type, reason, status, created_at, expires_at, metadata, source)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    guildId,
    data.userId,
    data.userTag || data.userId,
    data.moderatorId,
    data.moderatorTag || data.moderatorId,
    data.type,
    String(data.reason || '').slice(0, 1000),
    status,
    ts,
    data.expiresAt || null,
    JSON.stringify(data.metadata || {}),
    data.source || 'discord',
  );
  const caseNumber = `CR-${String(id).padStart(6, '0')}`;
  store.run('UPDATE cases SET case_number = ? WHERE id = ?', caseNumber, id);
  return getCase(store, id);
}

export function getCase(store, id) {
  const row = store.get('SELECT * FROM cases WHERE id = ?', toInt(id, 0));
  return row ? { ...row, metadata: parseJson(row.metadata, {}) } : null;
}

export function getCaseDetail(store, guildId, id) {
  const item = getCase(store, id);
  if (!item || item.guild_id !== guildId) return null;
  const notes = store.all(
    'SELECT * FROM case_notes WHERE case_id = ? ORDER BY created_at ASC, id ASC',
    item.id,
  );
  const user = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, item.user_id);
  const moderator = store.get('SELECT * FROM users WHERE guild_id = ? AND user_id = ?', guildId, item.moderator_id);
  return {
    ...item,
    notes,
    user: user ? { ...user, roles: parseJson(user.roles, []) } : null,
    moderator: moderator ? { ...moderator, roles: parseJson(moderator.roles, []) } : null,
  };
}

export function addCaseNote(store, guildId, caseId, author, text) {
  const item = getCase(store, caseId);
  if (!item || item.guild_id !== guildId) throw new Error('Sprawa nie istnieje.');
  const ts = Date.now();
  const id = store.insert(
    'INSERT INTO case_notes (case_id, guild_id, author_id, author_tag, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    item.id,
    guildId,
    author.id,
    author.tag,
    text,
    ts,
  );
  return { id, case_id: item.id, author_id: author.id, author_tag: author.tag, text, created_at: ts };
}

export function listCases(store, guildId, query = {}) {
  const { page, limit, offset } = pageParams(query, { defaultLimit: 25, maxLimit: 100 });
  const now = Date.now();
  const where = ['c.guild_id = ?'];
  const params = [guildId];

  if (query.status === 'active') {
    where.push("c.status = 'active' AND (c.expires_at IS NULL OR c.expires_at > ?)");
    params.push(now);
  } else if (query.status && CASE_STATUSES.includes(query.status)) {
    where.push('c.status = ?');
    params.push(query.status);
  }
  if (query.type) {
    const types = String(query.type).split(',').filter((t) => CASE_TYPES.includes(t));
    if (types.length) {
      where.push(`c.type IN (${types.map(() => '?').join(',')})`);
      params.push(...types);
    }
  }
  if (query.userId) {
    where.push('c.user_id = ?');
    params.push(String(query.userId));
  }
  if (query.moderatorId) {
    where.push('c.moderator_id = ?');
    params.push(String(query.moderatorId));
  }
  if (query.search) {
    const like = `%${escapeSqlLike(String(query.search).slice(0, 100))}%`;
    where.push("(c.case_number LIKE ? ESCAPE '\\' OR c.user_tag LIKE ? ESCAPE '\\' OR c.user_id LIKE ? ESCAPE '\\' OR c.reason LIKE ? ESCAPE '\\' OR c.moderator_tag LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like, like, like);
  }
  if (query.from) {
    const ts = Date.parse(`${query.from}T00:00:00.000Z`);
    if (Number.isFinite(ts)) {
      where.push('c.created_at >= ?');
      params.push(ts);
    }
  }
  if (query.to) {
    const ts = Date.parse(`${query.to}T23:59:59.999Z`);
    if (Number.isFinite(ts)) {
      where.push('c.created_at <= ?');
      params.push(ts);
    }
  }
  const whereSql = where.join(' AND ');
  const joinSql = 'LEFT JOIN users u ON u.guild_id = c.guild_id AND u.user_id = c.user_id';
  const total = store.get(`SELECT COUNT(*) AS count FROM cases c ${joinSql} WHERE ${whereSql}`, ...params).count;
  const rows = store.all(
    `SELECT c.*, u.display_name AS user_display_name, u.username AS user_username, u.avatar AS user_avatar
     FROM cases c ${joinSql} WHERE ${whereSql}
     ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  );
  return {
    items: rows.map((row) => ({ ...row, metadata: parseJson(row.metadata, {}) })),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function expireDueCases(store, guildId, ts = Date.now()) {
  const due = store.all(
    "SELECT * FROM cases WHERE guild_id = ? AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?",
    guildId,
    ts,
  );
  for (const item of due) {
    store.run(
      "UPDATE cases SET status = 'expired', metadata = json_set(COALESCE(metadata, '{}'), '$.expiredAt', ?) WHERE id = ?",
      ts,
      item.id,
    );
  }
  return due.map((item) => ({ ...item, metadata: parseJson(item.metadata, {}) }));
}

export function caseSummaryLine(item) {
  return `${item.case_number || `#${item.id}`} • ${item.type} • ${item.user_tag || item.user_id} • ${item.reason || 'bez powodu'}`;
}

export function activeCaseTypeCounts(store, guildId, ts = Date.now()) {
  return store.all(
    `SELECT type, COUNT(*) AS count FROM cases
     WHERE guild_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)
     GROUP BY type`,
    guildId,
    ts,
  );
}
