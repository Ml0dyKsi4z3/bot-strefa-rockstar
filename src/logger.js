import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const MAX_LOG_BYTES = 5 * 1024 * 1024;
let logFile = null;

function ensureLogFile() {
  if (logFile) return logFile;
  try {
    fs.mkdirSync(config.logDir, { recursive: true });
    logFile = path.join(config.logDir, 'app.log');
  } catch {
    logFile = '';
  }
  return logFile;
}

function rotateIfNeeded(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.size > MAX_LOG_BYTES) {
      fs.renameSync(file, `${file}.1`);
    }
  } catch {
    // Brak pliku lub brak uprawnień do rotacji - log trafia tylko do konsoli.
  }
}

function serializeMeta(meta) {
  if (meta === undefined) return '';
  if (meta instanceof Error) return ` ${meta.stack || meta.message}`;
  try {
    return ` ${JSON.stringify(meta, (_key, value) => (typeof value === 'bigint' ? String(value) : value))}`;
  } catch {
    return ' [meta nie do zapisania]';
  }
}

function write(level, scope, message, meta) {
  const line = `${new Date().toISOString()} [${level}] [${scope}] ${message}${serializeMeta(meta)}`;
  const out = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
  out(line);
  const file = ensureLogFile();
  if (!file) return;
  try {
    rotateIfNeeded(file);
    fs.appendFileSync(file, `${line}\n`);
  } catch {
    // Zapis pliku logu nie może zatrzymać aplikacji.
  }
}

export function createLogger(scope = 'app') {
  return {
    info: (message, meta) => write('INFO', scope, message, meta),
    warn: (message, meta) => write('WARN', scope, message, meta),
    error: (message, meta) => write('ERROR', scope, message, meta),
    debug: (message, meta) => {
      if (!config.isProd) write('DEBUG', scope, message, meta);
    },
  };
}

export const logger = createLogger('app');
