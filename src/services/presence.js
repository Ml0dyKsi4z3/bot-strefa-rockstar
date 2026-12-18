import { ActivityType } from 'discord.js';
import { createLogger } from '../logger.js';
import { LOG_TYPES } from '../lib/defaults.js';

const log = createLogger('presence');

export class BotPresenceManager {
  constructor({ client, settings, logs, guildId }) {
    this.client = client;
    this.settings = settings;
    this.logs = logs;
    this.guildId = guildId;
    this.index = 0;
    this.lastSwitchAt = 0;
    this.signature = '';
    this.timer = null;
    this.pollTimer = null;
    this.lastAppliedAt = null;
    this.error = null;
  }

  start() {
    this.apply(true);
    this.timer = setInterval(() => this.tick(), 1000);
    this.pollTimer = setInterval(() => this.apply(false), 1500);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.timer = null;
    this.pollTimer = null;
  }

  currentSettings() {
    return this.settings.get('bot');
  }

  tick() {
    const cfg = this.currentSettings();
    const interval = Math.max(10, Number(cfg.rotationIntervalSeconds) || 30) * 1000;
    const hasMultiple = Array.isArray(cfg.activities) && cfg.activities.length > 1;
    if (!hasMultiple) return;
    if (Date.now() - this.lastSwitchAt >= interval) {
      this.index = (this.index + 1) % cfg.activities.length;
      this.applyPresence(cfg);
      this.lastSwitchAt = Date.now();
    }
  }

  signatureOf(cfg) {
    return JSON.stringify({ status: cfg.status, activities: cfg.activities });
  }

  apply(force) {
    try {
      const cfg = this.currentSettings();
      const sig = this.signatureOf(cfg);
      if (!force && sig === this.signature) return false;
      const changed = this.signature !== '' && sig !== this.signature;
      this.signature = sig;
      this.index = 0;
      this.applyPresence(cfg);
      this.lastAppliedAt = Date.now();
      this.lastSwitchAt = Date.now();
      this.error = null;
      if (changed) {
        const activity = cfg.activities[0];
        this.logs.log({
          type: 'bot_status',
          actorId: this.client.user?.id || null,
          actorTag: this.client.user?.username || 'Bot',
          summary: `Zmieniono status bota: ${cfg.status} • ${activity.type} ${activity.text}`,
          details: { Status: cfg.status, Aktywności: cfg.activities.map((a) => `${a.type}: ${a.text}`).join(' | '), Rotacja: `${cfg.rotationIntervalSeconds} s` },
        });
      }
      return true;
    } catch (error) {
      this.error = error.message;
      log.warn('Nie udało się ustawić obecności bota', { error: error.message });
      return false;
    }
  }

  applyPresence(cfg) {
    if (!this.client?.user) return;
    const activities = Array.isArray(cfg.activities) && cfg.activities.length ? cfg.activities : [{ type: 'Listening', text: 'California Records' }];
    const activity = activities[this.index % activities.length];
    const type = ActivityType[activity.type] ?? ActivityType.Playing;
    this.client.user.setPresence({
      status: ['online', 'idle', 'dnd', 'invisible'].includes(cfg.status) ? cfg.status : 'online',
      activities: [{ name: activity.text, type }],
    });
    this.currentActivity = { type: activity.type, text: activity.text };
    this.currentStatus = cfg.status;
  }

  status() {
    const cfg = this.currentSettings();
    return {
      configuredStatus: cfg.status,
      status: this.currentStatus || cfg.status,
      currentActivity: this.currentActivity || (cfg.activities[0] ? { type: cfg.activities[0].type, text: cfg.activities[0].text } : null),
      rotationIntervalSeconds: cfg.rotationIntervalSeconds,
      activities: cfg.activities,
      activityIndex: this.index,
      lastAppliedAt: this.lastAppliedAt,
      error: this.error,
      customStatusSupported: false,
      customStatusNote: 'Boty Discord nie mogą ustawiać własnego statusu (Custom Status: tekst + emoji) przez API. Obsługiwane są statusy online/idle/dnd oraz aktywności Playing, Watching, Listening i Competing.',
      logTypes: Object.keys(LOG_TYPES).length,
    };
  }
}
