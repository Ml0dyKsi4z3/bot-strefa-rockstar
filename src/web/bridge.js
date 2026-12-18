import { HttpError } from '../lib/util.js';
import { createLogger } from '../logger.js';

const log = createLogger('bridge');

export class BotBridge {
  constructor({ baseUrl, token }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  async rawRequest(path, { method = 'GET', body, timeoutMs = 12000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'x-internal-token': this.token,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        const message = data?.error || `Usługa bota zwróciła błąd HTTP ${response.status}.`;
        const status = response.status === 401 || response.status === 403 ? response.status : response.status >= 500 ? 503 : response.status;
        throw new HttpError(status === 404 ? 404 : status, message);
      }
      return data;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const reason = error.name === 'AbortError' ? 'przekroczono czas oczekiwania' : 'brak połączenia';
      log.warn(`Most do bota: ${method} ${path} — ${reason}`);
      throw new HttpError(503, `Bot jest chwilowo niedostępny (${reason}). Spróbuj ponownie za moment.`);
    } finally {
      clearTimeout(timer);
    }
  }

  request(path, options) {
    return this.rawRequest(path, options);
  }

  async status() {
    try {
      const data = await this.rawRequest('/internal/status', { timeoutMs: 2500 });
      return { ...data, offline: false };
    } catch (error) {
      return {
        service: 'bot',
        ready: false,
        offline: true,
        error: error.message,
        presence: { customStatusSupported: false, status: 'offline', currentActivity: null },
        invites: null,
      };
    }
  }

  async checkAccess(userId) {
    return this.rawRequest('/internal/access/check', { method: 'POST', body: { userId } });
  }

  async guildData() {
    return this.rawRequest('/internal/guild-data', { timeoutMs: 8000 });
  }

  action(action, payload, actor) {
    return this.rawRequest('/internal/actions', { method: 'POST', body: { action, payload, actor }, timeoutMs: 30000 });
  }

  sendEmbed(channelId, data, actor) {
    return this.rawRequest('/internal/embeds/send', { method: 'POST', body: { channelId, data, actor }, timeoutMs: 20000 });
  }

  welcomeTest(kind, actor) {
    return this.rawRequest('/internal/welcome/test', { method: 'POST', body: { kind, actor }, timeoutMs: 20000 });
  }

  applyPreset(presetId, createDiscordRoles, actor) {
    return this.rawRequest('/internal/ranks/apply-preset', { method: 'POST', body: { presetId, createDiscordRoles, actor }, timeoutMs: 60000 });
  }

  syncRanks(createMissing, actor) {
    return this.rawRequest('/internal/ranks/sync', { method: 'POST', body: { createMissing, actor }, timeoutMs: 60000 });
  }

  syncUserRoles(userId) {
    return this.rawRequest('/internal/roles/sync-user', { method: 'POST', body: { userId }, timeoutMs: 30000 });
  }

  createDiscordRole(role, actor) {
    return this.rawRequest('/internal/discord-roles', { method: 'POST', body: { role, actor }, timeoutMs: 30000 });
  }

  updateDiscordRole(roleId, role, actor) {
    return this.rawRequest(`/internal/discord-roles/${encodeURIComponent(roleId)}`, { method: 'PATCH', body: { role, actor }, timeoutMs: 30000 });
  }

  resyncInvites(actor) {
    return this.rawRequest('/internal/invites/resync', { method: 'POST', body: { actor }, timeoutMs: 30000 });
  }

  resetGame(game, actor, promptId = null) {
    return this.rawRequest('/internal/games/reset', { method: 'POST', body: { game, actor, promptId }, timeoutMs: 30000 });
  }

  gamesChannelChanged(game, previousChannelId, actor) {
    return this.rawRequest('/internal/games/channel-changed', { method: 'POST', body: { game, previousChannelId, actor }, timeoutMs: 30000 });
  }

  refreshPresence() {
    return this.rawRequest('/internal/presence/refresh', { method: 'POST', body: {}, timeoutMs: 8000 });
  }

  syncMembers(actor) {
    return this.rawRequest('/internal/members/sync', { method: 'POST', body: { actor }, timeoutMs: 120000 });
  }
}
