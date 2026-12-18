import { describe, expect, test } from 'bun:test';
import { levelForXp, maxLevel, xpForLevel, xpProgress } from '../src/services/levels.js';
import { LEVEL_THRESHOLDS } from '../src/lib/leveling.js';
import { DEFAULT_SETTINGS } from '../src/lib/defaults.js';

const leveling = DEFAULT_SETTINGS.leveling;

describe('Poziomy i XP — STREFA ROCKSTAR', () => {
  test('domyślne progi 30 poziomów są dokładne', () => {
    expect(LEVEL_THRESHOLDS.length).toBe(30);
    expect(LEVEL_THRESHOLDS[0]).toBe(0);
    expect(LEVEL_THRESHOLDS[1]).toBe(83);
    expect(LEVEL_THRESHOLDS[4]).toBe(548);
    expect(LEVEL_THRESHOLDS[19]).toBe(11854);
    expect(LEVEL_THRESHOLDS[29]).toBe(38172);
    expect(xpForLevel(1, leveling)).toBe(0);
    expect(xpForLevel(2, leveling)).toBe(83);
    expect(xpForLevel(30, leveling)).toBe(38172);
    expect(maxLevel(leveling)).toBe(30);
  });

  test('własne progi mają pierwszeństwo (pierwszy poziom = 0)', () => {
    const custom = { ...leveling, thresholds: [0, 50, 120, 300] };
    expect(xpForLevel(1, custom)).toBe(0);
    expect(xpForLevel(2, custom)).toBe(50);
    expect(xpForLevel(3, custom)).toBe(120);
    expect(xpForLevel(4, custom)).toBe(300);
  });

  test('levelForXp zwraca poziom od 1 i nie przekracza maksymalnego', () => {
    expect(levelForXp(0, leveling)).toBe(1);
    expect(levelForXp(82, leveling)).toBe(1);
    expect(levelForXp(83, leveling)).toBe(2);
    expect(levelForXp(196, leveling)).toBe(2);
    expect(levelForXp(197, leveling)).toBe(3);
    expect(levelForXp(38171, leveling)).toBe(29);
    expect(levelForXp(38172, leveling)).toBe(30);
    expect(levelForXp(9_999_999, leveling)).toBe(30);
  });

  test('postęp do następnego poziomu', () => {
    const p = xpProgress(100, 2, leveling);
    expect(p.currentLevelXp).toBe(83);
    expect(p.nextLevelXp).toBe(197);
    expect(p.intoLevel).toBe(17);
    expect(p.needed).toBe(97);
    expect(p.percent).toBe(15);
    expect(p.maxLevel).toBe(false);
  });

  test('maksymalny poziom ma 100% postępu', () => {
    const p = xpProgress(50000, 30, leveling);
    expect(p.maxLevel).toBe(true);
    expect(p.percent).toBe(100);
    expect(p.needed).toBe(0);
  });
});
