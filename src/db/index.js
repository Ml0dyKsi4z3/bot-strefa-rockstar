import fs from 'node:fs';
import path from 'node:path';
import { Database } from 'bun:sqlite';
import { MIGRATIONS } from './migrations.js';
import { createLogger } from '../logger.js';

const log = createLogger('db');

function quoteSqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export class Store {
  constructor(filePath, { backupDir = null, keepBackups = 14 } = {}) {
    this.filePath = filePath;
    this.backupDir = backupDir || path.join(path.dirname(filePath), 'backups');
    this.keepBackups = keepBackups;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });

    this.db = new Database(filePath, { create: true });
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA wal_autocheckpoint = 1000;');

    this.migrate();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);
    const applied = new Set(
      this.db.query('SELECT version FROM schema_migrations').all().map((row) => row.version),
    );
    const pending = MIGRATIONS.filter((m) => !applied.has(m.version)).sort((a, b) => a.version - b.version);
    if (pending.length === 0) return;

    const hasData = this.all(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('schema_migrations') LIMIT 1",
    ).length > 0;
    if (hasData) {
      try {
        const safe = this.createBackup(`pre-migration-v${pending[0].version}`, { keep: true });
        log.info('Kopia bazy przed migracją', { file: safe.file });
      } catch (error) {
        log.warn('Nie udało się wykonać kopii przed migracją', error);
      }
    }

    for (const migration of pending) {
      const run = this.db.transaction(() => {
        migration.up(this.db);
        this.db
          .query('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(migration.version, migration.name, Date.now());
      });
      run();
      log.info(`Migracja bazy ${migration.version}: ${migration.name}`);
    }
  }

  get(sql, ...params) {
    return this.db.query(sql).get(...params) ?? null;
  }

  all(sql, ...params) {
    return this.db.query(sql).all(...params);
  }

  run(sql, ...params) {
    return this.db.query(sql).run(...params);
  }

  insert(sql, ...params) {
    return Number(this.run(sql, ...params).lastInsertRowid);
  }

  exec(sql) {
    this.db.exec(sql);
  }

  transaction(fn) {
    return this.db.transaction(fn)();
  }

  getMeta(key, fallback = null) {
    const row = this.get('SELECT value FROM app_meta WHERE key = ?', key);
    return row ? row.value : fallback;
  }

  setMeta(key, value) {
    this.run(
      'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      String(value),
    );
  }

  createBackup(label = 'manual', { keep = false } = {}) {
    fs.mkdirSync(this.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'manual';
    const file = path.join(this.backupDir, `bot-${stamp}-${safeLabel}.sqlite`);
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
    this.db.exec(`VACUUM INTO ${quoteSqlString(file)}`);
    if (!keep) this.pruneBackups();
    return { file: path.basename(file), size: fs.statSync(file).size, createdAt: Date.now() };
  }

  pruneBackups() {
    const files = fs
      .readdirSync(this.backupDir)
      .filter((name) => /^bot-.*\.sqlite$/.test(name))
      .map((name) => ({ name, mtime: fs.statSync(path.join(this.backupDir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of files.slice(this.keepBackups)) {
      try {
        fs.rmSync(path.join(this.backupDir, old.name), { force: true });
      } catch (error) {
        log.warn('Nie udało się usunąć starej kopii', { file: old.name, error: error.message });
      }
    }
  }

  listBackups() {
    if (!fs.existsSync(this.backupDir)) return [];
    return fs
      .readdirSync(this.backupDir)
      .filter((name) => /^bot-.*\.sqlite$/.test(name))
      .map((name) => {
        const stat = fs.statSync(path.join(this.backupDir, name));
        return { file: name, size: stat.size, createdAt: stat.mtimeMs };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  checkpoint() {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch (error) {
      log.warn('WAL checkpoint nie powiódł się', error);
    }
  }

  close() {
    this.checkpoint();
    this.db.close();
  }
}

export function openStore({ databasePath, backupDir, backupKeep }) {
  return new Store(databasePath, { backupDir, keepBackups: backupKeep });
}
