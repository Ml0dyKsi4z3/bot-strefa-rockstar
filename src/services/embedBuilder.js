import {
  cleanMultiline,
  cleanText,
  isHttpUrl,
  isSnowflake,
  isValidHexColor,
  truncate,
} from '../lib/util.js';

export const ROLE_BUTTON_STYLES = ['Primary', 'Secondary', 'Success', 'Danger'];

/**
 * Waliduje i normalizuje dane embeda oraz przycisków.
 * Te same limity obowiązują w podglądzie i przy wysyłce na Discord.
 */
export function sanitizeEmbedTemplateData(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const embedIn = raw.embed && typeof raw.embed === 'object' ? raw.embed : raw;
  const embed = {};

  const title = cleanText(embedIn.title, 256);
  if (title) embed.title = title;
  const description = cleanMultiline(embedIn.description, 4096);
  if (description) embed.description = description;

  let color = '#F5B642';
  if (embedIn.color !== undefined && embedIn.color !== null && embedIn.color !== '') {
    if (!isValidHexColor(String(embedIn.color))) throw new Error('Kolor embeda musi mieć format #RRGGBB.');
    color = String(embedIn.color).toUpperCase();
  }
  embed.color = color;

  if (embedIn.author && typeof embedIn.author === 'object') {
    const name = cleanText(embedIn.author.name, 256);
    if (name) {
      embed.author = { name };
      const url = cleanText(embedIn.author.url, 1000);
      if (url) {
        if (!isHttpUrl(url)) throw new Error('URL autora musi być poprawnym adresem http(s).');
        embed.author.url = url;
      }
      const icon = cleanText(embedIn.author.icon_url, 1000);
      if (icon) {
        if (!isHttpUrl(icon)) throw new Error('Ikona autora musi być poprawnym adresem http(s).');
        embed.author.icon_url = icon;
      }
    }
  }

  const image = cleanText(embedIn.image, 1000);
  if (image) {
    if (!isHttpUrl(image)) throw new Error('Obraz główny musi być poprawnym adresem http(s).');
    embed.image = image;
  }
  const thumbnail = cleanText(embedIn.thumbnail, 1000);
  if (thumbnail) {
    if (!isHttpUrl(thumbnail)) throw new Error('Miniaturka musi być poprawnym adresem http(s).');
    embed.thumbnail = thumbnail;
  }

  if (embedIn.footer && typeof embedIn.footer === 'object') {
    const text = cleanText(embedIn.footer.text, 2048);
    if (text) {
      embed.footer = { text };
      const icon = cleanText(embedIn.footer.icon_url, 1000);
      if (icon) {
        if (!isHttpUrl(icon)) throw new Error('Ikona stopki musi być poprawnym adresem http(s).');
        embed.footer.icon_url = icon;
      }
    }
  }

  let timestamp = null;
  if (embedIn.timestamp) {
    const date = new Date(embedIn.timestamp);
    if (Number.isNaN(date.getTime())) throw new Error('Data embeda jest nieprawidłowa.');
    timestamp = date.toISOString();
    embed.timestamp = timestamp;
  }

  const fieldsIn = Array.isArray(embedIn.fields) ? embedIn.fields : [];
  if (fieldsIn.length > 25) throw new Error('Embed może mieć maksymalnie 25 pól.');
  const fields = [];
  fieldsIn.forEach((field, index) => {
    const name = cleanText(field?.name, 256);
    const value = cleanMultiline(field?.value, 1024);
    if (!name && !value) return;
    if (!name || !value) throw new Error(`Pole nr ${index + 1} musi mieć nazwę i treść.`);
    fields.push({ name, value, inline: Boolean(field?.inline) });
  });
  if (fields.length) embed.fields = fields;

  const total =
    (embed.title?.length || 0) +
    (embed.description?.length || 0) +
    (embed.footer?.text?.length || 0) +
    (embed.author?.name?.length || 0) +
    fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0);
  if (total > 6000) throw new Error(`Łączna długość tekstów embeda przekracza 6000 znaków (jest ${total}).`);

  if (!embed.title && !embed.description && !fields.length && !embed.image && !embed.thumbnail && !embed.author) {
    throw new Error('Embed musi mieć przynajmniej tytuł, opis, pole, autora lub grafikę.');
  }

  const buttonsIn = Array.isArray(raw.buttons) ? raw.buttons : [];
  if (buttonsIn.length > 25) throw new Error('Wiadomość może mieć maksymalnie 25 przycisków (5 rzędów po 5).');
  const buttons = [];
  const seenRoleButtons = new Set();
  for (const [index, btn] of buttonsIn.entries()) {
    const type = btn?.type === 'role' ? 'role' : 'link';
    const label = cleanText(btn?.label, 80);
    if (!label) throw new Error(`Przycisk nr ${index + 1} musi mieć etykietę.`);
    if (type === 'link') {
      const url = cleanText(btn?.url, 1000);
      if (!isHttpUrl(url)) throw new Error(`Przycisk-link nr ${index + 1} musi mieć poprawny adres http(s).`);
      buttons.push({ type: 'link', label, url });
    } else {
      const roleId = cleanText(btn?.roleId, 30);
      if (!isSnowflake(roleId)) throw new Error(`Przycisk roli nr ${index + 1} musi mieć poprawną rolę.`);
      if (seenRoleButtons.has(roleId)) continue;
      seenRoleButtons.add(roleId);
      const style = ROLE_BUTTON_STYLES.includes(btn?.style) ? btn.style : 'Secondary';
      buttons.push({ type: 'role', label, roleId, style });
    }
  }

  return { embed, buttons };
}

export function totalEmbedChars(embed) {
  return (
    (embed?.title?.length || 0) +
    (embed?.description?.length || 0) +
    (embed?.footer?.text?.length || 0) +
    (embed?.author?.name?.length || 0) +
    (embed?.fields || []).reduce((sum, f) => sum + (f.name?.length || 0) + (f.value?.length || 0), 0)
  );
}

export { truncate };
