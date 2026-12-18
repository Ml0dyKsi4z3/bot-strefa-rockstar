import { describe, expect, test } from 'bun:test';
import {
  checkCountingMove,
  checkDokonczAnswer,
  checkJamnikMove,
  checkSkojarzenieMove,
} from '../src/services/games/rules.js';

describe('Jamnik', () => {
  test('akceptuje pierwsze słowo i wymaga ostatniej litery', () => {
    const first = checkJamnikMove({ text: 'Rap', lastWord: null });
    expect(first.ok).toBe(true);
    expect(first.word).toBe('rap');
    const next = checkJamnikMove({ text: 'Palar', lastWord: 'rap' });
    expect(next.ok).toBe(true);
    const wrong = checkJamnikMove({ text: 'Simon', lastWord: 'rap' });
    expect(wrong.ok).toBe(false);
    expect(wrong.reason).toBe('wrong_letter');
    expect(wrong.expectedLetter).toBe('P');
  });

  test('odrzuca wiele słów, za krótkie słowa i powtórkę', () => {
    expect(checkJamnikMove({ text: 'dwa słowa', lastWord: null }).ok).toBe(false);
    expect(checkJamnikMove({ text: 'a', lastWord: null }).ok).toBe(false);
    expect(checkJamnikMove({ text: 'oko', lastWord: 'oko' }).reason).toBe('repeated_word');
    expect(checkJamnikMove({ text: 'oko', lastWord: 'oko', allowRepeatedWords: true }).ok).toBe(true);
  });

  test('obsługuje polskie znaki i wielkość liter', () => {
    const res = checkJamnikMove({ text: 'Łódź', lastWord: 'stół' });
    expect(res.ok).toBe(true);
    expect(res.word).toBe('łódź');
  });
});

describe('Skojarzenia', () => {
  test('odrzuca powtórki i wiele słów', () => {
    expect(checkSkojarzenieMove({ text: 'lato', lastWord: null, usedWords: ['lato'] }).reason).toBe('repeat');
    expect(checkSkojarzenieMove({ text: 'lato', lastWord: 'lato' }).reason).toBe('repeat');
    expect(checkSkojarzenieMove({ text: 'dwa słowa' }).ok).toBe(false);
    expect(checkSkojarzenieMove({ text: 'morze', lastWord: 'lato' }).ok).toBe(true);
  });
});

describe('Liczenie', () => {
  test('wymaga kolejnej liczby', () => {
    expect(checkCountingMove({ text: '1', current: 0 }).ok).toBe(true);
    expect(checkCountingMove({ text: '3', current: 1 }).reason).toBe('wrong_number');
    expect(checkCountingMove({ text: 'abc', current: 1 }).reason).toBe('not_number');
  });

  test('zakaz dwóch liczb pod rząd dla tej samej osoby', () => {
    const same = checkCountingMove({ text: '2', current: 1, lastUserId: 'u1', userId: 'u1', preventSameUserTwice: true });
    expect(same.ok).toBe(false);
    expect(same.reason).toBe('same_user');
    expect(checkCountingMove({ text: '2', current: 1, lastUserId: 'u1', userId: 'u2', preventSameUserTwice: true }).ok).toBe(true);
    expect(checkCountingMove({ text: '2', current: 1, lastUserId: 'u1', userId: 'u1', preventSameUserTwice: false }).ok).toBe(true);
  });
});

describe('Dokończ tekst', () => {
  test('dopasowuje akceptowane dokończenia bez względu na polskie znaki', () => {
    const res = checkDokonczAnswer({ text: 'pachnie deszczem', prompt: 'W Milanówku', expected: ['pachnie deszczem'] });
    expect(res.ok).toBe(true);
    expect(res.completes).toBe(true);
    const wrong = checkDokonczAnswer({ text: 'świeci słońce', prompt: 'W Milanówku', expected: ['pachnie deszczem'] });
    expect(wrong.ok).toBe(false);
    expect(wrong.reason).toBe('not_expected');
  });

  test('odrzuca linki, zbyt długie i powtórzone odpowiedzi', () => {
    expect(checkDokonczAnswer({ text: 'https://example.com', prompt: 'x' }).reason).toBe('link');
    expect(checkDokonczAnswer({ text: 'a'.repeat(601), prompt: 'x' }).reason).toBe('too_long');
    expect(checkDokonczAnswer({ text: 'echo', prompt: 'x', collected: ['Echo'] }).reason).toBe('repeat');
    expect(checkDokonczAnswer({ text: 'echo', prompt: 'x', expected: [] }).ok).toBe(true);
  });
});
