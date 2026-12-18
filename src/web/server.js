import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createLogger } from '../logger.js';
import { HttpError } from '../lib/util.js';
import { createAuth } from './auth.js';
import { createApi } from './api.js';
import { createAccountsRouter } from './accounts.js';
import { createLevelingRouter } from './leveling.js';

const log = createLogger('panel');

export function createServerApp({ store, settings, levels, logs, bridge, config, guildId }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.set('json spaces', 0);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https:",
        "font-src 'self'",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
    if (config.cookieSecure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '1024kb' }));

  app.get('/healthz', (req, res) => {
    let db = false;
    try {
      db = store.get('SELECT 1 AS ok')?.ok === 1;
    } catch {
      db = false;
    }
    res.status(db ? 200 : 503).json({
      ok: db,
      service: 'panel',
      db,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    });
  });

  const auth = createAuth({ store, config, bridge, panelLogs: logs });
  app.use(auth.router);

  const api = createApi({ store, settings, levels, logs, bridge, config, guildId });
  const accountsRouter = createAccountsRouter({ store, config, guildId });
  const levelingRouter = createLevelingRouter({ store, settings, levels, logs, bridge, guildId, config });
  const gate = (req, res, next) => {
    if (req.account?.must_change_password) {
      const allowed = req.path === '/me' || req.path === '/profile' || req.path.startsWith('/profile/');
      if (!allowed) {
        res.status(403).json({ error: 'Musisz zmienić hasło początkowe, zanim skorzystasz z panelu.', code: 'password_change_required' });
        return;
      }
    }
    next();
  };
  app.use('/api', auth.requireAuth, auth.requireCsrf, gate, accountsRouter, levelingRouter, api);

  const publicDir = path.join(config.root, 'public');
  app.use(
    express.static(publicDir, {
      index: 'index.html',
      extensions: [],
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        else if (filePath.endsWith('.js') || filePath.endsWith('.css')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'Nie znaleziono endpointu API.' });
      return;
    }
    res.status(404).send('Nie znaleziono strony.');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (res.headersSent) return;
    if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
      res.status(400).json({ error: 'Nieprawidłowy JSON w żądaniu.' });
      return;
    }
    if (error?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Żądanie jest zbyt duże.' });
      return;
    }
    const status = error instanceof HttpError ? error.status : Number(error?.status) || 500;
    if (status >= 500) log.error(`Błąd API ${req.method} ${req.originalUrl}`, error);
    const message = status >= 500 && !(error instanceof HttpError) ? 'Wystąpił błąd serwera panelu. Szczegóły zapisano w logach.' : error.message || 'Wystąpił błąd.';
    if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) res.status(status).json({ error: message });
    else res.status(status).send(message);
  });

  return { app, auth };
}
