import {
  ACTIVITY_TYPES,
  BOT_STATUSES,
  DEFAULT_GAME_CONFIGS,
  DEFAULT_SETTINGS,
  GAME_KEYS,
  LOG_CATEGORIES,
} from '../lib/defaults.js';
import {
  asString,
  cleanMultiline,
  cleanText,
  clamp,
  isSnowflake,
  isValidHexColor,
  isValidDateString,
  parseJson,
  splitList,
  toInt,
  uniqueStrings,
} from '../lib/util.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function deepMerge(base, extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return base;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

const LOG_CHANNEL_KEYS = LOG_CATEGORIES.map((c) => c.key);

function sanitizeChannelOrNull(value) {
  if (value === null || value === '' || value === undefined) return null;
  if (!isSnowflake(String(value))) throw new Error('Nieprawidłowe ID kanału.');
  return String(value);
}

function sanitizeRoleList(value, max = 50) {
  const list = uniqueStrings(Array.isArray(value) ? value.map(String) : splitList(value), max);
  for (const id of list) {
    if (!isSnowflake(id)) throw new Error('Nieprawidłowe ID roli.');
  }
  return list;
}

function sanitizeLogChannels(patch, current) {
  const input = patch && typeof patch === 'object' ? patch : {};
  const out = { ...current };
  for (const key of LOG_CHANNEL_KEYS) {
    if (Object.prototype.hasOwnProperty.call(input, key)) out[key] = sanitizeChannelOrNull(input[key]);
  }
  return out;
}

function sanitizeModeration(patch, current) {
  const p = patch || {};
  const out = { ...current };
  if ('modRoles' in p) out.modRoles = sanitizeRoleList(p.modRoles);
  if ('adminRoles' in p) out.adminRoles = sanitizeRoleList(p.adminRoles);
  if ('defaultTimeoutMinutes' in p) out.defaultTimeoutMinutes = clamp(toInt(p.defaultTimeoutMinutes, 60), 1, 40320);
  if ('warnExpiryDays' in p) out.warnExpiryDays = clamp(toInt(p.warnExpiryDays, 0), 0, 3650);
  if ('defaultBanDeleteDays' in p) out.defaultBanDeleteDays = clamp(toInt(p.defaultBanDeleteDays, 0), 0, 7);
  if ('dmOnPunishment' in p) out.dmOnPunishment = Boolean(p.dmOnPunishment);
  // Zapis wszystkich działań moderacji jest zawsze włączony — to wymóg audytu.
  out.saveAllActions = true;
  if ('logChannels' in p) out.logChannels = sanitizeLogChannels(p.logChannels, current.logChannels);
  return out;
}

function sanitizeLeveling(patch, current) {
  const p = patch || {};
  const out = { ...current };
  if ('xpEnabled' in p) out.xpEnabled = Boolean(p.xpEnabled);
  if ('xpMin' in p) out.xpMin = clamp(toInt(p.xpMin, 15), 1, 1000);
  if ('xpMax' in p) out.xpMax = clamp(toInt(p.xpMax, 25), 1, 1000);
  if (out.xpMax < out.xpMin) [out.xpMin, out.xpMax] = [out.xpMax, out.xpMin];
  if ('cooldownSeconds' in p) out.cooldownSeconds = clamp(toInt(p.cooldownSeconds, 60), 0, 3600);
  if ('base' in p) out.base = clamp(toInt(p.base, 100), 10, 10000);
  if ('exponent' in p) out.exponent = clamp(Number(p.exponent) || 1.5, 1, 3);
  if ('antiSpamMinLength' in p) out.antiSpamMinLength = clamp(toInt(p.antiSpamMinLength, 4), 1, 50);
  if ('antiSpamDuplicateWindowSeconds' in p) out.antiSpamDuplicateWindowSeconds = clamp(toInt(p.antiSpamDuplicateWindowSeconds, 30), 0, 3600);
  if ('antiSpamMaxDuplicates' in p) out.antiSpamMaxDuplicates = clamp(toInt(p.antiSpamMaxDuplicates, 1), 0, 20);
  if ('thresholds' in p) {
    const raw = Array.isArray(p.thresholds) ? p.thresholds : splitList(p.thresholds, 200);
    const nums = raw.map((v) => Number(v)).filter((v) => Number.isFinite(v));
    for (let i = 0; i < nums.length; i += 1) {
      nums[i] = Math.round(nums[i]);
      if (nums[i] < 0) throw new Error('Progi XP nie mogą być ujemne.');
      if (i === 0 && nums[i] !== 0) throw new Error('Poziom 1 musi zaczynać się od 0 XP.');
      if (i > 0 && nums[i] <= nums[i - 1]) throw new Error('Progi XP muszą być coraz większe (każdy kolejny większy od poprzedniego).');
    }
    if (nums.length < 30) throw new Error('Tabela poziomów musi mieć co najmniej 30 poziomów.');
    if (nums.length > 100) throw new Error('Maksymalnie 100 poziomów.');
    out.thresholds = nums;
  }
  if ('excludedChannels' in p) {
    const list = uniqueStrings(Array.isArray(p.excludedChannels) ? p.excludedChannels.map(String) : [], 100);
    for (const id of list) if (!isSnowflake(id)) throw new Error('Nieprawidłowe ID kanału w wykluczeniach.');
    out.excludedChannels = list;
  }
  if ('excludedCategories' in p) {
    const list = uniqueStrings(Array.isArray(p.excludedCategories) ? p.excludedCategories.map(String) : [], 100);
    for (const id of list) if (!isSnowflake(id)) throw new Error('Nieprawidłowe ID kategorii w wykluczeniach.');
    out.excludedCategories = list;
  }
  if ('excludedRoles' in p) out.excludedRoles = sanitizeRoleList(p.excludedRoles, 100);
  if ('voiceEnabled' in p) out.voiceEnabled = Boolean(p.voiceEnabled);
  if ('voiceXp' in p) out.voiceXp = clamp(toInt(p.voiceXp, 10), 1, 1000);
  if ('voiceIntervalSeconds' in p) out.voiceIntervalSeconds = clamp(toInt(p.voiceIntervalSeconds, 60), 10, 3600);
  if ('voiceMinUsers' in p) out.voiceMinUsers = clamp(toInt(p.voiceMinUsers, 2), 1, 50);
  if ('voiceIgnoreMuted' in p) out.voiceIgnoreMuted = Boolean(p.voiceIgnoreMuted);
  if ('voiceIgnoreDeafened' in p) out.voiceIgnoreDeafened = Boolean(p.voiceIgnoreDeafened);
  if ('voiceExcludedChannels' in p) {
    const list = uniqueStrings(Array.isArray(p.voiceExcludedChannels) ? p.voiceExcludedChannels.map(String) : [], 100);
    for (const id of list) if (!isSnowflake(id)) throw new Error('Nieprawidłowe ID kanału głosowego w wykluczeniach.');
    out.voiceExcludedChannels = list;
  }
  if ('voiceExcludedCategories' in p) {
    const list = uniqueStrings(Array.isArray(p.voiceExcludedCategories) ? p.voiceExcludedCategories.map(String) : [], 100);
    for (const id of list) if (!isSnowflake(id)) throw new Error('Nieprawidłowe ID kategorii głosowej w wykluczeniach.');
    out.voiceExcludedCategories = list;
  }
  if ('announce' in p) out.announce = Boolean(p.announce);
  if ('announceChannelId' in p) out.announceChannelId = sanitizeChannelOrNull(p.announceChannelId);
  if ('announceTemplate' in p) out.announceTemplate = cleanMultiline(p.announceTemplate, 800) || DEFAULT_SETTINGS.leveling.announceTemplate;
  if ('announceCard' in p) out.announceCard = Boolean(p.announceCard);
  if ('dmEnabled' in p) out.dmEnabled = Boolean(p.dmEnabled);
  if ('dmTemplate' in p) out.dmTemplate = cleanMultiline(p.dmTemplate, 800) || DEFAULT_SETTINGS.leveling.dmTemplate;
  if ('autoAssignRoles' in p) out.autoAssignRoles = Boolean(p.autoAssignRoles);
  if ('eventAnnounceChannelId' in p) out.eventAnnounceChannelId = sanitizeChannelOrNull(p.eventAnnounceChannelId);
  if ('eventEndAnnounce' in p) out.eventEndAnnounce = Boolean(p.eventEndAnnounce);
  if ('stackRewards' in p) out.stackRewards = Boolean(p.stackRewards);
  return out;
}

function sanitizeEmbed(patch, current) {
  const p = patch && typeof patch === 'object' ? patch : {};
  const out = { ...current };
  if ('title' in p) out.title = cleanText(p.title, 256);
  if ('description' in p) out.description = cleanMultiline(p.description, 2000);
  if ('color' in p) {
    if (!isValidHexColor(p.color)) throw new Error('Kolor embeda musi mieć format #RRGGBB.');
    out.color = p.color.toUpperCase();
  }
  if ('image' in p) out.image = cleanText(p.image, 1000);
  if ('thumbnail' in p) out.thumbnail = cleanText(p.thumbnail, 1000);
  if ('footer' in p) out.footer = cleanText(p.footer, 256);
  return out;
}

function sanitizeWelcome(patch, current) {
  const p = patch || {};
  const out = { ...current, embed: { ...current.embed }, leave: { ...current.leave, embed: { ...current.leave.embed } } };
  if ('enabled' in p) out.enabled = Boolean(p.enabled);
  if ('channelId' in p) out.channelId = sanitizeChannelOrNull(p.channelId);
  if ('content' in p) out.content = cleanMultiline(p.content, 800);
  if ('embed' in p) out.embed = sanitizeEmbed(p.embed, current.embed);
  if ('deleteAfterSeconds' in p) out.deleteAfterSeconds = clamp(toInt(p.deleteAfterSeconds, 0), 0, 86400);
  if ('autoRoles' in p) out.autoRoles = sanitizeRoleList(p.autoRoles);
  if ('leave' in p && p.leave && typeof p.leave === 'object') {
    if ('enabled' in p.leave) out.leave.enabled = Boolean(p.leave.enabled);
    if ('channelId' in p.leave) out.leave.channelId = sanitizeChannelOrNull(p.leave.channelId);
    if ('content' in p.leave) out.leave.content = cleanMultiline(p.leave.content, 800);
    if ('embed' in p.leave) out.leave.embed = sanitizeEmbed(p.leave.embed, current.leave.embed);
  }
  return out;
}

function sanitizeSuggestions(patch, current) {
  const p = patch || {};
  const out = { ...current };
  if ('enabled' in p) out.enabled = Boolean(p.enabled);
  if ('channelId' in p) out.channelId = sanitizeChannelOrNull(p.channelId);
  if ('deleteOriginal' in p) out.deleteOriginal = Boolean(p.deleteOriginal);
  if ('color' in p) {
    if (!isValidHexColor(p.color)) throw new Error('Kolor embeda propozycji musi mieć format #RRGGBB.');
    out.color = p.color.toUpperCase();
  }
  return out;
}

function sanitizeBot(patch, current) {
  const p = patch || {};
  const out = { ...current, modules: { ...current.modules }, activities: current.activities.map((a) => ({ ...a })) };
  if ('status' in p) {
    if (!BOT_STATUSES.includes(p.status)) throw new Error('Status bota musi być: online, idle lub dnd.');
    out.status = p.status;
  }
  if ('rotationIntervalSeconds' in p) out.rotationIntervalSeconds = clamp(toInt(p.rotationIntervalSeconds, 30), 10, 3600);
  if ('activities' in p) {
    if (!Array.isArray(p.activities) || p.activities.length < 1 || p.activities.length > 10) {
      throw new Error('Podaj od 1 do 10 aktywności bota.');
    }
    out.activities = p.activities.map((item, index) => {
      const type = ACTIVITY_TYPES.includes(item?.type) ? item.type : null;
      const text = cleanText(item?.text, 128);
      if (!type) throw new Error(`Nieprawidłowy typ aktywności nr ${index + 1}.`);
      if (!text) throw new Error(`Treść aktywności nr ${index + 1} nie może być pusta.`);
      return { type, text };
    });
  }
  if ('modules' in p && p.modules && typeof p.modules === 'object') {
    for (const key of Object.keys(out.modules)) {
      if (key in p.modules) out.modules[key] = Boolean(p.modules[key]);
    }
  }
  return out;
}

function sanitizeGameConfig(game, patch, current) {
  const p = patch || {};
  const base = DEFAULT_GAME_CONFIGS[game];
  const out = { ...current };
  const has = (key) => Object.prototype.hasOwnProperty.call(p, key);
  const num = (key, min, max) => {
    if (has(key)) out[key] = clamp(toInt(p[key], base[key]), min, max);
  };
  const text = (key, max = 500) => {
    if (has(key)) out[key] = cleanMultiline(p[key], max) || base[key];
  };
  if (has('enabled')) out.enabled = Boolean(p.enabled);
  if (has('channelId')) out.channelId = sanitizeChannelOrNull(p.channelId);
  if (has('moderatorBypass')) out.moderatorBypass = Boolean(p.moderatorBypass);
  if (has('errorDeleteSeconds')) out.errorDeleteSeconds = clamp(toInt(p.errorDeleteSeconds, 8), 2, 120);
  text('errorMessage');

  if (game === 'jamnik') {
    num('minLength', 2, 10);
    if (has('allowRepeatedWords')) out.allowRepeatedWords = Boolean(p.allowRepeatedWords);
  }
  if (game === 'skojarzenia') {
    if (has('mode')) {
      if (!['manual', 'ai'].includes(p.mode)) throw new Error('Tryb Skojarzeń musi być manual lub ai.');
      out.mode = p.mode;
    }
    text('unrelatedMessage');
  }
  if (game === 'liczenie') {
    if (has('preventSameUserTwice')) out.preventSameUserTwice = Boolean(p.preventSameUserTwice);
    if (has('milestones')) {
      const raw = Array.isArray(p.milestones) ? p.milestones : splitList(p.milestones, 50);
      out.milestones = [...new Set(raw.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n > 0 && n <= 1000000))].sort((a, b) => a - b).slice(0, 50);
    }
  }
  if (game === 'dokoncz') {
    num('responseTimeSeconds', 15, 3600);
    num('autoNextDelaySeconds', 2, 300);
    if (has('autoNext')) out.autoNext = Boolean(p.autoNext);
    text('successMessage');
    text('timeoutMessage');
  }
  return out;
}

export class SettingsService {
  constructor(store, guildId) {
    this.store = store;
    this.guildId = guildId;
    this.cache = new Map();
    this.cacheTtlMs = 1500;
  }

  defaults(section) {
    return clone(DEFAULT_SETTINGS[section]);
  }

  get(section, { fresh = false } = {}) {
    if (!DEFAULT_SETTINGS[section]) throw new Error(`Nieznana sekcja ustawień: ${section}`);
    const cached = this.cache.get(section);
    if (!fresh && cached && Date.now() - cached.at < this.cacheTtlMs) return clone(cached.value);
    const row = this.store.get('SELECT value FROM settings WHERE guild_id = ? AND key = ?', this.guildId, section);
    const stored = parseJson(row?.value, {});
    const merged = deepMerge(this.defaults(section), stored);
    if (section === 'leveling' && (!Array.isArray(merged.thresholds) || merged.thresholds.length < 30)) {
      merged.thresholds = this.defaults('leveling').thresholds;
    }
    this.cache.set(section, { at: Date.now(), value: merged });
    return clone(merged);
  }

  getAll() {
    return {
      moderation: this.get('moderation'),
      leveling: this.get('leveling'),
      welcome: this.get('welcome'),
      bot: this.get('bot'),
      games: this.get('games'),
      suggestions: this.get('suggestions'),
    };
  }

  getGame(game) {
    if (!GAME_KEYS.includes(game)) throw new Error('Nieznana gra.');
    return this.get('games')[game];
  }

  save(section, value, actorId = 'system') {
    const now = Date.now();
    this.store.run(
      `INSERT INTO settings (guild_id, key, value, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      this.guildId,
      section,
      JSON.stringify(value),
      now,
      actorId,
    );
    this.cache.delete(section);
    return value;
  }

  update(section, patch, actorId = null) {
    const current = this.get(section, { fresh: true });
    let next;
    if (section === 'moderation') next = sanitizeModeration(patch, current);
    else if (section === 'leveling') next = sanitizeLeveling(patch, current);
    else if (section === 'welcome') next = sanitizeWelcome(patch, current);
    else if (section === 'suggestions') next = sanitizeSuggestions(patch, current);
    else if (section === 'bot') next = sanitizeBot(patch, current);
    else if (section === 'games') {
      next = { ...current };
      for (const game of GAME_KEYS) {
        if (patch && game in patch) next[game] = sanitizeGameConfig(game, patch[game], current[game]);
      }
    } else throw new Error('Nieznana sekcja ustawień.');
    return this.save(section, next, actorId || 'system');
  }

  updateGame(game, patch, actorId = null) {
    const section = this.get('games', { fresh: true });
    const next = sanitizeGameConfig(game, patch || {}, section[game]);
    section[game] = next;
    this.save('games', section, actorId || 'system');
    return next;
  }

  getLogChannels() {
    return this.get('moderation', { fresh: true }).logChannels;
  }

  getModules() {
    return this.get('bot').modules;
  }
}

/**
 * Przykładowe wpisy do sprawdzenia zgodności ID kanałów/ról z serwerem.
 * Zwraca listę błędów opisujących nieistniejące ID.
 */
export function validateGuildReferences({ channels = [], roles = [] }, ids = {}) {
  const errors = [];
  const channelSet = new Set(channels.map((c) => c.id));
  const roleSet = new Set(roles.map((r) => r.id));
  for (const [field, value] of Object.entries(ids.channels || {})) {
    if (value && !channelSet.has(String(value))) errors.push(`Kanał dla pola „${field}” nie istnieje na serwerze.`);
  }
  for (const [field, value] of Object.entries(ids.roles || {})) {
    const list = Array.isArray(value) ? value : value ? [value] : [];
    for (const id of list) {
      if (id && !roleSet.has(String(id))) errors.push(`Rola dla pola „${field}” nie istnieje na serwerze.`);
    }
  }
  return errors;
}

export { sanitizeGameConfig, sanitizeWelcome, sanitizeLeveling, sanitizeModeration, sanitizeBot, sanitizeSuggestions };
