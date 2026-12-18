import { parseJson } from '../lib/util.js';

/** Zapis wpisu do dziennika aktywności administratorów (tabela audit_log). */
export function writeAudit(store, guildId, entry) {
  const details = entry.details && typeof entry.details === 'object' ? entry.details : {};
  const createdAt = entry.createdAt || Date.now();
  store.run(
    `INSERT INTO audit_log (guild_id, admin_id, admin_username, account_id, action, target_type, target_id, target_label, details, ip, result, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    guildId || null,
    String(entry.adminId ?? entry.username ?? 'system'),
    String(entry.username || entry.adminId || 'system'),
    entry.accountId ?? null,
    String(entry.action),
    entry.targetType ?? null,
    entry.targetId === null || entry.targetId === undefined ? null : String(entry.targetId),
    entry.targetLabel ?? null,
    JSON.stringify(details),
    entry.ip || null,
    entry.result || 'success',
    createdAt,
  );
}

export function auditFromRequest(store, guildId, req, entry) {
  const account = req.account;
  return writeAudit(store, guildId, {
    adminId: req.session?.user_id || account?.id || 'unknown',
    username: account?.username || req.session?.username || 'unknown',
    accountId: account?.id ?? null,
    ip: req.ip || null,
    ...entry,
  });
}

export function listAudit(store, { where = [], params = [], limit = 30, offset = 0 } = {}) {
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = store.get(`SELECT COUNT(*) AS count FROM audit_log a ${whereSql}`, ...params).count;
  const rows = store.all(
    `SELECT a.* FROM audit_log a ${whereSql} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  );
  return {
    items: rows.map((row) => ({ ...row, details: parseJson(row.details, {}) })),
    total,
  };
}
