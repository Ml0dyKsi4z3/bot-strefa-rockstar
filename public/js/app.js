import { api, setCsrfToken, logout } from './api.js';
import { ui } from './ui.js';

const NAV = [
  {
    section: 'Panel',
    items: [
      { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', perms: ['dashboard.view'] },
      { key: 'server-stats', label: 'Statystyki serwera', icon: 'activity', perms: ['dashboard.view'] },
    ],
  },
  {
    section: 'Leveling / XP',
    items: [
      { key: 'leveling', label: 'Leveling / XP', icon: 'star', perms: ['levels.view'] },
      { key: 'level-ranks', label: 'Poziomy i rangi', icon: 'award', perms: ['levels.view'] },
      { key: 'level-ranking', label: 'Ranking', icon: 'crown', perms: ['levels.view'] },
      { key: 'level-users', label: 'Użytkownicy Discord', icon: 'users', perms: ['levels.view', 'players.view'] },
      { key: 'level-events', label: 'Eventy XP', icon: 'activity', perms: ['levels.view'] },
      { key: 'level-stats', label: 'Statystyki', icon: 'activity', perms: ['levels.view'] },
      { key: 'level-config', label: 'Ustawienia XP', icon: 'sliders', perms: ['levels.manage'] },
    ],
  },
  {
    section: 'Moderacja',
    items: [
      { key: 'cases', label: 'Sprawy', icon: 'folder', perms: ['moderation.view'] },
      { key: 'users', label: 'Gracze', icon: 'users', perms: ['players.view'] },
      { key: 'punishments', label: 'Aktywne kary', icon: 'shield', perms: ['moderation.view'] },
      { key: 'action', label: 'Nowa akcja', icon: 'plus', perms: ['moderation.warn', 'moderation.timeout', 'moderation.kick', 'moderation.ban', 'players.manage'] },
      { key: 'mod-settings', label: 'Ustawienia moderacji', icon: 'settings', perms: ['bot.settings'] },
    ],
  },
  {
    section: 'Społeczność',
    items: [
      { key: 'logs', label: 'Logi administracyjne', icon: 'file', perms: ['logs.view'] },
      { key: 'activity', label: 'Aktywność administratorów', icon: 'activity', perms: ['logs.view', 'accounts.view'] },
      { key: 'invites', label: 'Zaproszenia', icon: 'link', perms: ['invites.view'] },
      { key: 'welcome', label: 'Powitania i role', icon: 'userPlus', perms: ['bot.settings'] },
      { key: 'embed', label: 'Embed Builder', icon: 'layout', perms: ['embeds.view'] },
      { key: 'games', label: 'Gry', icon: 'gamepad', perms: ['games.view'] },
      { key: 'roles', label: 'Rangi i presety', icon: 'award', perms: ['levels.manage'] },
      { key: 'discord-roles', label: 'Role Discord', icon: 'shield', perms: ['discord.roles'] },
      { key: 'channels', label: 'Ustawienia kanałów', icon: 'hash', perms: ['bot.settings'] },
      { key: 'bot', label: 'Ustawienia', icon: 'bot', perms: ['bot.settings'] },
    ],
  },
  {
    section: 'Zarządzanie',
    items: [
      { key: 'accounts', label: 'Konta panelu', icon: 'users', perms: ['accounts.view'] },
      { key: 'account-roles', label: 'Role i uprawnienia', icon: 'shield', perms: ['accounts.permissions'] },
    ],
  },
];

const ROUTES = {
  dashboard: { title: 'Przegląd', section: 'Panel', nav: 'dashboard', perms: ['dashboard.view'], loader: () => import('./pages/dashboard.js') },
  'server-stats': { title: 'Statystyki serwera', section: 'Panel', nav: 'server-stats', perms: ['dashboard.view'], loader: () => import('./pages/serverStats.js') },
  leveling: { title: 'Leveling / XP', section: 'Leveling / XP', nav: 'leveling', perms: ['levels.view'], loader: () => import('./pages/leveling.js') },
  'level-ranks': { title: 'Poziomy i rangi', section: 'Leveling / XP', nav: 'level-ranks', perms: ['levels.view'], loader: () => import('./pages/levelRanks.js') },
  'level-ranking': { title: 'Ranking', section: 'Leveling / XP', nav: 'level-ranking', perms: ['levels.view'], loader: () => import('./pages/levelRanking.js') },
  'level-users': { title: 'Użytkownicy Discord', section: 'Leveling / XP', nav: 'level-users', perms: ['levels.view', 'players.view'], loader: () => import('./pages/levelUsers.js') },
  'level-events': { title: 'Eventy XP', section: 'Leveling / XP', nav: 'level-events', perms: ['levels.view'], loader: () => import('./pages/levelEvents.js') },
  'level-stats': { title: 'Statystyki', section: 'Leveling / XP', nav: 'level-stats', perms: ['levels.view'], loader: () => import('./pages/levelStats.js') },
  'level-config': { title: 'Ustawienia XP', section: 'Leveling / XP', nav: 'level-config', perms: ['levels.manage'], loader: () => import('./pages/levelConfig.js') },
  cases: { title: 'Sprawy', section: 'Moderacja', nav: 'cases', perms: ['moderation.view'], loader: () => import('./pages/cases.js') },
  users: { title: 'Gracze', section: 'Moderacja', nav: 'users', perms: ['players.view'], loader: () => import('./pages/users.js') },
  'user-detail': { title: 'Karta użytkownika', section: 'Moderacja • Gracze', nav: 'users', perms: ['players.view'], loader: () => import('./pages/user.js') },
  punishments: { title: 'Aktywne kary', section: 'Moderacja', nav: 'punishments', perms: ['moderation.view'], loader: () => import('./pages/punishments.js') },
  action: { title: 'Nowa akcja', section: 'Moderacja', nav: 'action', perms: ['moderation.warn', 'moderation.timeout', 'moderation.kick', 'moderation.ban', 'players.manage'], loader: () => import('./pages/action.js') },
  'mod-settings': { title: 'Ustawienia moderacji', section: 'Moderacja', nav: 'mod-settings', perms: ['bot.settings'], loader: () => import('./pages/modSettings.js') },
  levels: { title: 'Poziomy', section: 'Społeczność', nav: 'leveling', perms: ['levels.view'], loader: () => import('./pages/levels.js') },
  xp: { title: 'Gracze i XP', section: 'Społeczność', nav: 'xp', perms: ['levels.view'], loader: () => import('./pages/xp.js') },
  'level-settings': { title: 'Ustawienia leveli', section: 'Społeczność', nav: 'level-settings', perms: ['levels.manage'], loader: () => import('./pages/levelSettings.js') },
  logs: { title: 'Logi serwerowe', section: 'Społeczność', nav: 'logs', perms: ['logs.view'], loader: () => import('./pages/logs.js') },
  welcome: { title: 'Powitania i role', section: 'Społeczność', nav: 'welcome', perms: ['bot.settings'], loader: () => import('./pages/welcome.js') },
  invites: { title: 'Zaproszenia', section: 'Zarządzanie', nav: 'invites', perms: ['invites.view'], loader: () => import('./pages/invites.js') },
  embed: { title: 'Embed Builder', section: 'Zarządzanie', nav: 'embed', perms: ['embeds.view'], loader: () => import('./pages/embed.js') },
  games: { title: 'Gry', section: 'Zarządzanie', nav: 'games', perms: ['games.view'], loader: () => import('./pages/games.js') },
  channels: { title: 'Ustawienia kanałów', section: 'Zarządzanie', nav: 'channels', perms: ['bot.settings'], loader: () => import('./pages/channels.js') },
  roles: { title: 'Zarządzanie rolami', section: 'Zarządzanie', nav: 'roles', perms: ['levels.manage'], loader: () => import('./pages/roles.js') },
  'discord-roles': { title: 'Role Discord', section: 'Zarządzanie', nav: 'discord-roles', perms: ['discord.roles'], loader: () => import('./pages/discordRoles.js') },
  bot: { title: 'Konfiguracja bota', section: 'Zarządzanie', nav: 'bot', perms: ['bot.settings'], loader: () => import('./pages/bot.js') },
  accounts: { title: 'Użytkownicy panelu', section: 'Zarządzanie', nav: 'accounts', perms: ['accounts.view'], loader: () => import('./pages/accounts.js') },
  'account-roles': { title: 'Role i uprawnienia', section: 'Zarządzanie', nav: 'account-roles', perms: ['accounts.permissions'], loader: () => import('./pages/accountRoles.js') },
  activity: { title: 'Aktywność administratorów', section: 'Zarządzanie', nav: 'activity', perms: ['logs.view', 'accounts.view'], loader: () => import('./pages/activity.js') },
  profile: { title: 'Mój profil', section: 'Konto', nav: null, perms: [], loader: () => import('./pages/profile.js') },
  notfound: { title: 'Nie znaleziono', section: 'Panel', nav: null, perms: [], loader: () => import('./pages/notfound.js') },
};

const state = { me: null, meta: null };
let routeSeq = 0;

function can(permission) {
  if (!state.me) return false;
  if (state.me.isOwner) return true;
  return Array.isArray(state.me.permissions) && state.me.permissions.includes(permission);
}

function canAny(permissions) {
  if (!permissions || permissions.length === 0) return true;
  return permissions.some((p) => can(p));
}

function parseHash() {
  const rawHash = window.location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = rawHash.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const query = {};
  for (const [key, value] of new URLSearchParams(queryPart)) query[key] = value;
  return { parts, query };
}

function resolveRoute(parsed) {
  const first = parsed.parts[0] || 'dashboard';
  if (first === 'users' && parsed.parts[1]) {
    return { meta: ROUTES['user-detail'], params: { id: decodeURIComponent(parsed.parts[1]) }, query: parsed.query };
  }
  const meta = ROUTES[first];
  if (!meta) return { meta: ROUTES.notfound, params: {}, query: parsed.query };
  return { meta, params: {}, query: parsed.query };
}

function updateBotPill() {
  const pill = document.getElementById('bot-pill');
  if (!pill) return;
  const bot = state.meta?.bot;
  const ready = Boolean(bot?.ready && !bot?.offline);
  pill.classList.toggle('offline', !ready);
  const text = ready ? `Bot online${Number.isFinite(bot.ping) ? ` • ${bot.ping} ms` : ''}` : 'Bot offline';
  pill.innerHTML = ui.html`<span class="dot"></span><span class="bot-pill-text">${text}</span>`.toString();
  pill.title = ready ? 'Bot jest połączony z Discordem.' : 'Bot nie jest połączony. Akcje wymagające Discorda są niedostępne.';
}

async function refreshMeta({ silent = true } = {}) {
  try {
    state.meta = await api.get('/meta');
  } catch (error) {
    if (!silent) ui.toast(error.message, 'error');
    if (!state.meta) {
      state.meta = { channels: [], roles: [], guild: state.me?.guild || {}, bot: { ready: false, offline: true }, modules: state.me?.modules || {}, flags: state.me?.flags || {} };
    }
  }
  updateBotPill();
  return state.meta;
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-overlay')?.classList.remove('show');
}

function buildShell() {
  const me = state.me;
  const navHtml = NAV.map((group) => {
    const items = group.items.filter((item) => canAny(item.perms));
    if (!items.length) return '';
    return ui.html`
      <div class="nav-section">
        <div class="nav-section-label">${group.section.toUpperCase()}</div>
        ${items.map((item) => ui.html`<a class="nav-link" href="#/${item.key}" data-nav="${item.key}">${ui.icon(item.icon, 17)}<span>${item.label}</span></a>`)}
      </div>`;
  }).filter(Boolean);

  document.getElementById('app').innerHTML = ui.html`
    <div class="app-shell">
      <aside class="sidebar" id="sidebar" aria-label="Nawigacja panelu">
        <div class="sidebar-brand">
          <span class="brand-mark">CR</span>
          <div class="sidebar-brand-text"><span class="sidebar-brand-name">CALIFORNIA RECORDS</span><span class="sidebar-brand-sub">Panel zarządzania</span></div>
        </div>
        <nav class="sidebar-nav">${navHtml}</nav>
        <div class="sidebar-foot">
          <a class="sidebar-user sidebar-user-link" href="#/profile" title="Otwórz swój profil">
            ${ui.avatar({ avatarUrl: me.avatarUrl, displayName: me.displayName || me.username }, 36)}
            <div class="sidebar-user-text"><div class="sidebar-user-name">${me.displayName || me.username}</div><div class="sidebar-user-role">${me.role?.name || 'Konto panelu'} • @${me.username}</div></div>
          </a>
          <button type="button" class="btn btn-secondary btn-sm btn-logout" id="logout-btn">${ui.icon('logout', 15)} Wyloguj się</button>
        </div>
      </aside>
      <div class="sidebar-overlay" id="sidebar-overlay"></div>
      <div class="main-wrap">
        <header class="topbar">
          <button type="button" class="btn btn-icon btn-ghost menu-toggle" id="menu-toggle" aria-label="Otwórz menu">${ui.icon('menu', 20)}</button>
          <div class="topbar-title"><span class="topbar-crumb" id="top-crumb"></span><span class="topbar-page" id="top-page"></span></div>
          <div class="topbar-spacer"></div>
          <div class="topbar-actions">
            <button type="button" class="btn btn-icon btn-ghost" id="top-refresh" title="Odśwież dane" aria-label="Odśwież dane">${ui.icon('refresh', 17)}</button>
            <div class="bot-pill offline" id="bot-pill"><span class="dot"></span><span class="bot-pill-text">Sprawdzanie…</span></div>
          </div>
        </header>
        <main class="content" id="content"></main>
      </div>
    </div>`.toString();

  document.getElementById('logout-btn').addEventListener('click', logout);
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  document.getElementById('menu-toggle').addEventListener('click', () => {
    sidebar.classList.toggle('open');
    overlay.classList.toggle('show');
  });
  overlay.addEventListener('click', closeSidebar);
  sidebar.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', closeSidebar));
  document.getElementById('top-refresh').addEventListener('click', async () => {
    await refreshMeta({ silent: false });
    await renderRoute();
    ui.toast('Dane zostały odświeżone.', 'success', 1800);
  });
  updateBotPill();
}

const ctx = {
  api,
  ui,
  can,
  canAny,
  get me() {
    return state.me;
  },
  get meta() {
    return state.meta;
  },
  navigate(path) {
    const target = `#/${String(path).replace(/^#?\/?/, '')}`;
    if (window.location.hash === target) renderRoute();
    else window.location.hash = target;
  },
  reload() {
    return renderRoute();
  },
  async refreshMeta(options) {
    const meta = await refreshMeta(options);
    return meta;
  },
  logout,
};

async function renderRoute() {
  const seq = ++routeSeq;
  const parsed = parseHash();
  const resolved = resolveRoute(parsed);
  const { meta, params, query } = resolved;
  document.querySelectorAll('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.nav === meta.nav));
  const crumb = document.getElementById('top-crumb');
  const page = document.getElementById('top-page');
  if (crumb) crumb.textContent = meta.section;
  if (page) page.textContent = resolved.meta === ROUTES['user-detail'] ? `Karta użytkownika • ${params.id}` : meta.title;
  document.title = `${meta.title} • California Records`;
  closeSidebar();
  const content = document.getElementById('content');
  content.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  if (state.me?.mustChangePassword && meta.nav !== null && parsed.parts[0] !== 'profile') {
    window.location.hash = '#/profile';
    return;
  }
  if (meta.perms?.length && !canAny(meta.perms)) {
    content.innerHTML = `<div class="view">${ui.pageHead(meta.title, 'Brak dostępu')}<div class="card">${ui.emptyState('Twoje konto nie ma uprawnień do tej sekcji. Poproś właściciela panelu o nadanie odpowiedniego uprawnienia.', { iconName: 'lock' })}</div></div>`;
    return;
  }
  try {
    const mod = await meta.loader();
    if (seq !== routeSeq) return;
    const view = document.createElement('div');
    view.className = 'view';
    content.innerHTML = '';
    content.appendChild(view);
    await mod.render(view, { ...ctx, params, query });
  } catch (error) {
    if (seq !== routeSeq) return;
    content.innerHTML = `<div class="view">${ui.errorBlock(error?.message || 'Nieznany błąd.')}<div class="mt-12"><button type="button" class="btn btn-secondary" id="route-retry">Odśwież stronę</button></div></div>`.toString();
    content.querySelector('#route-retry')?.addEventListener('click', () => window.location.reload());
  }
}

async function boot() {
  try {
    const meRes = await api.get('/me');
    state.me = {
      ...(meRes.user || {}),
      csrfToken: meRes.csrfToken,
      guild: meRes.guild,
      modules: meRes.modules,
      flags: meRes.flags,
      permissions: meRes.user?.permissions || [],
      mustChangePassword: Boolean(meRes.user?.mustChangePassword),
    };
    setCsrfToken(meRes.csrfToken);
  } catch (error) {
    if (error.status === 401) return;
    document.getElementById('app').innerHTML = ui.html`
      <main class="auth-message">
        <div class="brand-mark">CR</div>
        <h1>Nie można otworzyć panelu</h1>
        <p>${error.message || 'Wystąpił błąd połączenia.'}</p>
        <a class="btn btn-primary" href="/login.html">Przejdź do logowania</a>
      </main>`.toString();
    return;
  }
  await refreshMeta();
  buildShell();
  await renderRoute();
}

window.addEventListener('hashchange', () => {
  renderRoute();
});

boot();
