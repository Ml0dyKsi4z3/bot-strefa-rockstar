import { describe, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/lib/defaults.js';
import { sanitizeBot, sanitizeLeveling, sanitizeModeration, sanitizeWelcome } from '../src/services/settings.js';

describe('Ustawienia moderacji', () => {
  test('zapis wszystkich działań jest zawsze włączony', () => {
    const out = sanitizeModeration({ saveAllActions: false, defaultTimeoutMinutes: 999999 }, DEFAULT_SETTINGS.moderation);
    expect(out.saveAllActions).toBe(true);
    expect(out.defaultTimeoutMinutes).toBe(40320);
  });

  test('waliduje ID ról i kanałów', () => {
    expect(() => sanitizeModeration({ modRoles: ['zły'] }, DEFAULT_SETTINGS.moderation)).toThrow();
    expect(() => sanitizeModeration({ logChannels: { moderation: 'zły' } }, DEFAULT_SETTINGS.moderation)).toThrow();
    const ok = sanitizeModeration({ modRoles: ['123456789012345678'], logChannels: { moderation: '123456789012345678' } }, DEFAULT_SETTINGS.moderation);
    expect(ok.modRoles).toEqual(['123456789012345678']);
    expect(ok.logChannels.moderation).toBe('123456789012345678');
    expect(ok.logChannels.messages).toBeNull();
  });
});

describe('Ustawienia leveli', () => {
  test('zamienia xpMin/xpMax gdy są odwrotnie', () => {
    const out = sanitizeLeveling({ xpMin: 50, xpMax: 10 }, DEFAULT_SETTINGS.leveling);
    expect(out.xpMin).toBe(10);
    expect(out.xpMax).toBe(50);
  });

  test('waliduje rosnące progi XP (poziom 1 = 0, co najmniej 30 poziomów)', () => {
    expect(() => sanitizeLeveling({ thresholds: [100, 100] }, DEFAULT_SETTINGS.leveling)).toThrow();
    expect(() => sanitizeLeveling({ thresholds: [100, 50] }, DEFAULT_SETTINGS.leveling)).toThrow();
    const good = Array.from({ length: 30 }, (_, i) => i * 100);
    const out = sanitizeLeveling({ thresholds: good }, DEFAULT_SETTINGS.leveling);
    expect(out.thresholds).toEqual(good);
    expect(() => sanitizeLeveling({ thresholds: good.map((v, i) => (i === 1 ? 0 : v)) }, DEFAULT_SETTINGS.leveling)).toThrow();
    expect(() => sanitizeLeveling({ thresholds: good.slice(0, 10) }, DEFAULT_SETTINGS.leveling)).toThrow();
  });

  test('waliduje nowe opcje XP za wiadomości i VC', () => {
    const out = sanitizeLeveling({ xpEnabled: false, voiceEnabled: true, voiceXp: 25, voiceIntervalSeconds: 120, voiceMinUsers: 3, voiceIgnoreMuted: true }, DEFAULT_SETTINGS.leveling);
    expect(out.xpEnabled).toBe(false);
    expect(out.voiceXp).toBe(25);
    expect(out.voiceIntervalSeconds).toBe(120);
    expect(out.voiceMinUsers).toBe(3);
    expect(out.voiceIgnoreMuted).toBe(true);
  });
});

describe('Ustawienia powitań', () => {
  test('normalizuje kolory i role', () => {
    const out = sanitizeWelcome({ embed: { color: '#f5b642', title: 'Cześć' }, autoRoles: ['123456789012345678'] }, DEFAULT_SETTINGS.welcome);
    expect(out.embed.color).toBe('#F5B642');
    expect(out.embed.title).toBe('Cześć');
    expect(out.autoRoles).toEqual(['123456789012345678']);
    expect(() => sanitizeWelcome({ embed: { color: 'czerwony' } }, DEFAULT_SETTINGS.welcome)).toThrow();
  });
});

describe('Ustawienia bota', () => {
  test('waliduje status i aktywności', () => {
    expect(() => sanitizeBot({ status: 'invisible' }, DEFAULT_SETTINGS.bot)).toThrow();
    expect(() => sanitizeBot({ activities: [] }, DEFAULT_SETTINGS.bot)).toThrow();
    const out = sanitizeBot({ status: 'idle', activities: [{ type: 'Watching', text: 'California Records' }], modules: { games: false } }, DEFAULT_SETTINGS.bot);
    expect(out.status).toBe('idle');
    expect(out.activities[0]).toEqual({ type: 'Watching', text: 'California Records' });
    expect(out.modules.games).toBe(false);
    expect(out.modules.moderation).toBe(true);
  });
});
