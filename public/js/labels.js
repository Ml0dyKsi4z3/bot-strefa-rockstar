export const ACTION_LABELS = {
  'auth.login': 'Logowanie do panelu',
  'auth.logout': 'Wylogowanie z panelu',
  'auth.login_failed': 'Nieudana próba logowania',
  'auth.login_blocked': 'Próba logowania na zablokowane konto',
  'account.create': 'Utworzenie konta',
  'account.update': 'Edycja konta',
  'account.update_permissions': 'Zmiana roli lub uprawnień',
  'account.password.reset': 'Reset hasła konta',
  'account.password.change': 'Zmiana własnego hasła',
  'account.block': 'Zablokowanie konta',
  'account.unblock': 'Odblokowanie konta',
  'account.delete': 'Usunięcie konta',
  'account.sessions.revoke': 'Wylogowanie użytkownika ze wszystkich urządzeń',
  'account.sessions.revoke_others': 'Wylogowanie pozostałych sesji',
  'role.create': 'Utworzenie roli',
  'role.update': 'Edycja roli',
  'role.delete': 'Usunięcie roli',
  'action.warn': 'Ostrzeżenie (moderacja)',
  'action.timeout': 'Timeout (moderacja)',
  'action.untimeout': 'Zdjęcie timeoutu',
  'action.kick': 'Kick (moderacja)',
  'action.ban': 'Ban (moderacja)',
  'action.unban': 'Unban (moderacja)',
  'action.purge': 'Czyszczenie wiadomości',
  'action.slowmode': 'Slowmode',
  'action.lock': 'Blokada kanału',
  'action.unlock': 'Odblokowanie kanału',
  'action.roles': 'Zmiana ról',
  'action.note': 'Notatka gracza',
  'action.revoke': 'Uchylenie kary',
  'case.revoke': 'Uchylenie kary',
  'case.note.add': 'Notatka do sprawy',
  'user.note.add': 'Notatka gracza',
  'levels.xp.change': 'Zmiana XP gracza',
  'levels.level.set': 'Zmiana poziomu gracza',
  'ranks.apply_preset': 'Zastosowanie presetu rang',
  'ranks.sync': 'Synchronizacja rang',
  'settings.update': 'Zmiana konfiguracji',
  'embed.template.create': 'Utworzenie szablonu wiadomości',
  'embed.template.update': 'Edycja szablonu wiadomości',
  'embed.template.delete': 'Usunięcie szablonu wiadomości',
  'embed.template.duplicate': 'Duplikowanie szablonu wiadomości',
  'embed.send': 'Wysyłanie wiadomości',
  'game.reset': 'Reset gry',
  'game.prompt.create': 'Dodanie promptu gry',
  'game.prompt.update': 'Edycja promptu gry',
  'game.prompt.delete': 'Usunięcie promptu gry',
  'invites.resync': 'Synchronizacja zaproszeń',
  'system.backup': 'Kopia zapasowa bazy',
  'system.sync_members': 'Synchronizacja członków serwera',
};

export function actionLabel(action) {
  return ACTION_LABELS[action] || action;
}

export function detailsSummary(details) {
  if (!details || typeof details !== 'object') return '';
  if (details.summary) return String(details.summary);
  const parts = [];
  for (const [key, value] of Object.entries(details)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      if (!value.length) continue;
      parts.push(`${key}: ${value.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(', ')}`);
    } else if (typeof value === 'object') {
      parts.push(`${key}: ${JSON.stringify(value)}`);
    } else {
      parts.push(`${key}: ${value}`);
    }
    if (parts.length >= 5) break;
  }
  return parts.join(' • ');
}

export const ROLE_BADGE = {
  OWNER: 'badge-gold',
  ADMIN: 'badge-purple',
  MODERATOR: 'badge-info',
  HELPER: 'badge-teal',
};

export function roleBadgeClass(role) {
  if (!role) return 'badge-muted';
  if (role.key) return ROLE_BADGE[role.key] || 'badge-muted';
  return 'badge-orange';
}

export const ACTION_GROUPS = [
  { key: 'auth', label: 'Logowanie' },
  { key: 'account', label: 'Konta' },
  { key: 'role', label: 'Role' },
  { key: 'action', label: 'Moderacja' },
  { key: 'settings', label: 'Konfiguracja' },
];

export function actionGroup(action) {
  const prefix = String(action || '').split('.')[0];
  return ACTION_GROUPS.find((g) => g.key === prefix)?.label || 'Inne';
}
