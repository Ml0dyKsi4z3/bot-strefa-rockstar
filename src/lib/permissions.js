// System uprawnień panelu California Records.
// Dostęp do funkcji wynika z listy uprawnień przypisanej do konta, a nie tylko z nazwy rangi.

export const PERMISSIONS = [
  { key: 'dashboard.view', group: 'Panel', label: 'Podgląd panelu', desc: 'Dostęp do strony głównej z podsumowaniem serwera.' },
  { key: 'moderation.view', group: 'Moderacja', label: 'Podgląd moderacji', desc: 'Lista spraw, aktywnych kar i historia moderacyjna.' },
  { key: 'moderation.warn', group: 'Moderacja', label: 'Ostrzeżenia', desc: 'Nadawanie ostrzeżeń użytkownikom.' },
  { key: 'moderation.timeout', group: 'Moderacja', label: 'Timeout', desc: 'Nadawanie i zdejmowanie timeoutu.' },
  { key: 'moderation.kick', group: 'Moderacja', label: 'Kick', desc: 'Wyrzucanie użytkowników z serwera.' },
  { key: 'moderation.ban', group: 'Moderacja', label: 'Ban', desc: 'Banowanie i odbanowywanie użytkowników.' },
  { key: 'players.view', group: 'Gracze', label: 'Karty graczy', desc: 'Przeglądanie listy graczy i kart użytkowników.' },
  { key: 'players.manage', group: 'Gracze', label: 'Zarządzanie graczami', desc: 'Dodawanie notatek do graczy i spraw.' },
  { key: 'levels.view', group: 'Poziomy', label: 'Podgląd poziomów', desc: 'Podgląd rang, statystyk XP i listy graczy.' },
  { key: 'levels.manage', group: 'Poziomy', label: 'Zarządzanie poziomami', desc: 'Zmiana XP, poziomów, rang i ustawień leveli.' },
  { key: 'games.view', group: 'Gry', label: 'Podgląd gier', desc: 'Podgląd konfiguracji gier i historii.' },
  { key: 'games.manage', group: 'Gry', label: 'Zarządzanie grami', desc: 'Zmiana ustawień gier, promptów i resetowanie gier.' },
  { key: 'embeds.view', group: 'Embed Builder', label: 'Podgląd embedów', desc: 'Przeglądanie szablonów wiadomości.' },
  { key: 'embeds.manage', group: 'Embed Builder', label: 'Zarządzanie embedami', desc: 'Tworzenie, edycja, wysyłanie i usuwanie szablonów.' },
  { key: 'logs.view', group: 'Logi', label: 'Logi', desc: 'Logi serwerowe i aktywność administratorów.' },
  { key: 'invites.view', group: 'Zaproszenia', label: 'Zaproszenia', desc: 'Podgląd statystyk zaproszeń i synchronizacja.' },
  { key: 'bot.settings', group: 'Konfiguracja', label: 'Ustawienia bota', desc: 'Konfiguracja bota, powitań, kanałów, moderacji i systemu.' },
  { key: 'discord.roles', group: 'Role Discord', label: 'Zarządzanie rolami Discord', desc: 'Tworzenie nowych ról na serwerze Discord i edycja ich uprawnień.' },
  { key: 'accounts.view', group: 'Konta panelu', label: 'Podgląd kont', desc: 'Lista kont panelu, role i aktywność administratorów.' },
  { key: 'accounts.create', group: 'Konta panelu', label: 'Tworzenie kont', desc: 'Dodawanie nowych kont administratorów.' },
  { key: 'accounts.edit', group: 'Konta panelu', label: 'Edycja kont', desc: 'Zmiana danych, ról, uprawnień, blokowanie i reset haseł.' },
  { key: 'accounts.delete', group: 'Konta panelu', label: 'Usuwanie kont', desc: 'Usuwanie kont z panelu.' },
  { key: 'accounts.permissions', group: 'Konta panelu', label: 'Role i uprawnienia', desc: 'Tworzenie i edycja zestawów uprawnień (ról).' },
];

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);
const KNOWN = new Set(PERMISSION_KEYS);

export const PERMISSION_GROUPS = [...new Set(PERMISSIONS.map((p) => p.group))];

export const PERMISSION_LABELS = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.label]));

export const ROLE_PRESETS = {
  OWNER: [...PERMISSION_KEYS],
  ADMIN: [
    'dashboard.view',
    'moderation.view',
    'moderation.warn',
    'moderation.timeout',
    'moderation.kick',
    'moderation.ban',
    'players.view',
    'players.manage',
    'levels.view',
    'levels.manage',
    'games.view',
    'games.manage',
    'embeds.view',
    'embeds.manage',
    'logs.view',
    'invites.view',
    'discord.roles',
  ],
  MODERATOR: [
    'dashboard.view',
    'moderation.view',
    'moderation.warn',
    'moderation.timeout',
    'moderation.kick',
    'moderation.ban',
    'players.view',
  ],
  HELPER: ['dashboard.view', 'moderation.view', 'players.view'],
};

export const ROLE_DEFS = [
  {
    key: 'OWNER',
    name: 'Właściciel',
    description: 'Pełny dostęp do panelu, wszystkich ustawień, kont i uprawnień.',
    permissions: ROLE_PRESETS.OWNER,
  },
  {
    key: 'ADMIN',
    name: 'Administrator',
    description: 'Moderacja, gracze, poziomy, gry, embedy, logi i zaproszenia. Bez konfiguracji bota i zarządzania kontami.',
    permissions: ROLE_PRESETS.ADMIN,
  },
  {
    key: 'MODERATOR',
    name: 'Moderator',
    description: 'Moderacja, karty graczy i kary zgodnie z uprawnieniami. Bez ustawień technicznych i kont.',
    permissions: ROLE_PRESETS.MODERATOR,
  },
  {
    key: 'HELPER',
    name: 'Helper',
    description: 'Podstawowy dostęp do kart graczy i historii moderacji. Bez nakładania poważnych kar.',
    permissions: ROLE_PRESETS.HELPER,
  },
];

export const ROLE_LABELS = Object.fromEntries(ROLE_DEFS.map((r) => [r.key, r.name]));

export function normalizePermissions(input) {
  let list = [];
  if (Array.isArray(input)) list = input;
  else if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const key = String(item || '');
    if (KNOWN.has(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export function rolePermissions(role) {
  if (!role) return [];
  return normalizePermissions(role.permissions);
}

/**
 * Uprawnienia skuteczne konta.
 * OWNER zawsze ma wszystkie uprawnienia. Pozostałe konta mają własną listę,
 * a gdy jej nie ustawiono — listę przypisanej roli.
 */
export function effectivePermissions(account, role) {
  if (!account) return [];
  if (role?.key === 'OWNER') return [...PERMISSION_KEYS];
  if (account.permissions !== null && account.permissions !== undefined) {
    return normalizePermissions(account.permissions);
  }
  return rolePermissions(role);
}

export function hasPermission(account, permission) {
  if (!account) return false;
  const list = account.permissionsList || normalizePermissions(account.permissions);
  return list.includes(permission);
}

export function can(account, permission) {
  if (!account) return false;
  if (account.role_key === 'OWNER') return true;
  return Array.isArray(account.permissionsList) && account.permissionsList.includes(permission);
}
