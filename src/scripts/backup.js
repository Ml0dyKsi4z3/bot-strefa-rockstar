import { config } from '../config.js';
import { openStore } from '../db/index.js';

const store = openStore({
  databasePath: config.databasePath,
  backupDir: config.backupDir,
  backupKeep: config.backupKeep,
});

try {
  const backup = store.createBackup('manual');
  console.log(`Utworzono kopię zapasową: ${backup.file} (${Math.max(1, Math.round(backup.size / 1024))} KB)`);
  console.log(`Katalog kopii: ${config.backupDir}`);
} finally {
  store.close();
}
