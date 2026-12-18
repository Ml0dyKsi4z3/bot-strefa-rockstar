import {
  firstLetter,
  lastLetter,
  normalizeText,
  parseSingleWord,
  stripDiacritics,
} from '../../lib/util.js';

export function checkJamnikMove({ text, lastWord = null, minLength = 2, allowRepeatedWords = false }) {
  const word = parseSingleWord(text, { minLength, maxLength: 40 });
  if (!word) {
    return {
      ok: false,
      reason: 'not_single_word',
      expectedLetter: lastWord ? lastLetter(lastWord) : null,
    };
  }
  if (!lastWord) return { ok: true, word, previousWord: null, expectedLetter: null };
  const expected = lastLetter(lastWord);
  const actual = firstLetter(word);
  if (!expected || actual !== expected) {
    return { ok: false, word, reason: 'wrong_letter', expectedLetter: expected, actualLetter: actual };
  }
  if (!allowRepeatedWords && word === lastWord) {
    return { ok: false, word, reason: 'repeated_word', expectedLetter: expected };
  }
  return { ok: true, word, previousWord: lastWord, expectedLetter: expected };
}

export function checkSkojarzenieMove({ text, lastWord = null, usedWords = [], minLength = 2 }) {
  const word = parseSingleWord(text, { minLength, maxLength: 40 });
  if (!word) return { ok: false, reason: 'not_single_word' };
  const used = new Set((usedWords || []).map((w) => String(w).toLowerCase()));
  if (used.has(word)) return { ok: false, word, reason: 'repeat' };
  if (lastWord && word === String(lastWord).toLowerCase()) return { ok: false, word, reason: 'repeat' };
  return { ok: true, word, isStart: !lastWord, previousWord: lastWord };
}

export function checkCountingMove({ text, current = 0, lastUserId = null, userId = null, preventSameUserTwice = true }) {
  const raw = String(text ?? '').trim();
  const expected = Number(current) + 1;
  if (!/^\d{1,7}$/.test(raw)) return { ok: false, reason: 'not_number', expected };
  const value = Number.parseInt(raw, 10);
  if (preventSameUserTwice && Number(current) > 0 && lastUserId && String(lastUserId) === String(userId)) {
    return { ok: false, value, reason: 'same_user', expected };
  }
  if (value !== expected) return { ok: false, value, reason: 'wrong_number', expected };
  return { ok: true, value, previous: Number(current), next: expected + 1 };
}

export function normalizeDokoncz(text) {
  return stripDiacritics(normalizeText(text))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function checkDokonczAnswer({ text, prompt, expected = [], collected = [] }) {
  const raw = String(text ?? '').trim();
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > 600) return { ok: false, reason: 'too_long' };
  if (/https?:\/\/|discord\.gg\//i.test(raw)) return { ok: false, reason: 'link' };
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length > 15) return { ok: false, reason: 'too_many_words' };
  const norm = normalizeDokoncz(raw);
  if ((collected || []).some((item) => normalizeDokoncz(item) === norm)) {
    return { ok: false, reason: 'repeat' };
  }
  if (Array.isArray(expected) && expected.length > 0) {
    const full = normalizeDokoncz(`${prompt} ${raw}`);
    const match = expected.some((answer) => normalizeDokoncz(answer) === norm || normalizeDokoncz(`${prompt} ${answer}`) === full);
    if (!match) return { ok: false, reason: 'not_expected' };
    return { ok: true, completion: raw, completes: true };
  }
  return { ok: true, completion: raw, completes: false };
}

export function maxWords(text, limit = 15) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean).length <= limit;
}
