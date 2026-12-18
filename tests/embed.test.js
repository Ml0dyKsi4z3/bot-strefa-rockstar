import { describe, expect, test } from 'bun:test';
import { sanitizeEmbedTemplateData, totalEmbedChars } from '../src/services/embedBuilder.js';

describe('Embed Builder — walidacja', () => {
  test('normalizuje poprawny embed i przyciski', () => {
    const data = sanitizeEmbedTemplateData({
      embed: {
        title: 'Ogłoszenie',
        description: 'Treść',
        color: '#f5b642',
        fields: [{ name: 'Termin', value: 'Piątek', inline: true }],
        footer: { text: 'California Records' },
      },
      buttons: [
        { type: 'link', label: 'Strona', url: 'https://californiarecords.pl' },
        { type: 'role', label: 'Ekipa', roleId: '123456789012345678', style: 'Success' },
      ],
    });
    expect(data.embed.color).toBe('#F5B642');
    expect(data.embed.fields).toHaveLength(1);
    expect(data.buttons).toHaveLength(2);
    expect(data.buttons[1].style).toBe('Success');
    expect(totalEmbedChars(data.embed)).toBeGreaterThan(0);
  });

  test('odrzuca niepoprawne dane', () => {
    expect(() => sanitizeEmbedTemplateData({ embed: {} })).toThrow();
    expect(() => sanitizeEmbedTemplateData({ embed: { title: 'x', color: 'zły' } })).toThrow();
    expect(() => sanitizeEmbedTemplateData({ embed: { title: 'x' }, buttons: [{ type: 'link', label: 'x', url: 'javascript:alert(1)' }] })).toThrow();
    expect(() => sanitizeEmbedTemplateData({ embed: { title: 'x' }, buttons: [{ type: 'role', label: 'x', roleId: 'złe' }] })).toThrow();
    expect(() => sanitizeEmbedTemplateData({ embed: { title: 'x', fields: [{ name: 'tylko nazwa' }] } })).toThrow();
  });

  test('usuwa duplikaty przycisków ról', () => {
    const data = sanitizeEmbedTemplateData({
      embed: { title: 'x' },
      buttons: [
        { type: 'role', label: 'A', roleId: '123456789012345678' },
        { type: 'role', label: 'B', roleId: '123456789012345678' },
      ],
    });
    expect(data.buttons).toHaveLength(1);
  });
});
