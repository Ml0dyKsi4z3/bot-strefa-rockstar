import fs from 'node:fs';
import path from 'node:path';
import { Database } from 'bun:sqlite';
import { config } from '../config.js';

const arg = process.argv[2];
if (!arg) {
  console.error('Użycie: bun run src/scripts/restore.js <nazwa-pliku-lub-ścieżka>');
  console.error(`Kopie zapasowe znajdują się w: ${config.backupDir}`);
  process.exit(1);
}

const candidates = [
  path.resolve(process.cwd(), arg),
  path.resolve(config.backupDir, arg),
  path.resolve(config.backupDir, path.basename(arg)),
];
const source = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
if (!source) {
  console.error(`Nie znaleziono pliku kopii: ${arg}`);
  console.error('Sprawdź listę plików w katalogu kopii zapasowych.');
  process.exit(1);
}

function validateBackup(file) {
  let db;
  try {
    db = new Database(file, { readonly: true });
    const integrity = db.query('PRAGMA integrity_check').get();
    const value = integrity ? Object.values(integrity)[0] : null;
    if (value !== 'ok') throw new Error(`integralność bazy: ${value}`);
    const tables = db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
    for (const required of ['schema_migrations', 'users', 'cases', 'settings', 'logs']) {
      if (!tables.includes(required)) throw new Error(`brak wymaganej tabeli: ${required}`);
    }
    const migrations = db.query('SELECT COUNT(*) AS count FROM schema_migrations').get()?.count || 0;
    return { migrations, tables: tables.length };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

let info;
try {
  info = validateBackup(source);
} catch (error) {
  console.error(`Plik nie jest poprawną kopią bazy California Records: ${error.message}`);
  process.exit(1);
}

const target = config.databasePath;
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.mkdirSync(config.backupDir, { recursive: true });

if (fs.existsSync(target)) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safety = path.join(config.backupDir, `pre-restore-${stamp}.sqlite`);
  fs.copyFileSync(target, safety);
  console.log(`Kopia bezpieczeństwa obecnej bazy: ${safety}`);
}

for (const suffix of ['-wal', '-shm']) {
  const side = `${target}${suffix}`;
  if (fs.existsSync(side)) fs.rmSync(side, { force: true });
}
fs.copyFileSync(source, target);

console.log(`Przywrócono bazę z: ${source}`);
console.log(`Baza docelowa: ${target} (${info.tables} tabel, ${info.migrations} migracji)`);
console.log('Uruchom ponownie kontenery: docker compose start bot panel');
