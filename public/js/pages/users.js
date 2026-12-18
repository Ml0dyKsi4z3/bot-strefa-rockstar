import { ui } from '../ui.js';

const MOD_STATUS = [
  { value: 'clean', label: 'Czysty — brak aktywnych kar' },
  { value: 'warned', label: 'Aktywne ostrzeżenie' },
  { value: 'timed_out', label: 'Aktywny timeout' },
  { value: 'banned', label: 'Aktywny ban' },
  { value: 'noted', label: 'Ma notatki administracyjne' },
  { value: 'punished', label: 'Kiedykolwiek ukarany' },
];

const SORTS = [
  { value: 'rank', label: 'Ranking XP' },
  { value: 'recent', label: 'Ostatnio aktywni' },
  { value: 'messages', label: 'Najwięcej wiadomości' },
  { value: 'name', label: 'Nazwa A–Z' },
];

export async function render(view, ctx) {
  const { html } = ui;
  const roles = ctx.meta?.roles || [];
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const state = { page: 1, search: ctx.query.search || '', roleId: ctx.query.roleId || '', modStatus: ctx.query.modStatus || '', minLevel: '', maxLevel: '', sort: 'rank', inGuild: '' };

  view.innerHTML = html`
    ${ui.pageHead('Gracze', 'Wszyscy członkowie i użytkownicy w bazie. Szukaj po nicku, nazwie Discord lub ID, filtruj po poziomie, rolach i statusie moderacyjnym.')}
    <div class="card mb-16">
      <form id="users-filter" class="filter-bar">
        <div class="filter-field wide"><label for="uf-search">Szukaj</label><input id="uf-search" name="search" type="text" placeholder="Nick, nazwa Discord lub ID…" value="${state.search}" /></div>
        <div class="filter-field"><label for="uf-role">Rola</label><select id="uf-role" name="roleId">${ui.selectOptions(roles.map((r) => ({ value: r.id, label: r.name })), state.roleId, { placeholder: 'Wszystkie role' })}</select></div>
        <div class="filter-field"><label for="uf-mod">Status moderacyjny</label><select id="uf-mod" name="modStatus">${ui.selectOptions(MOD_STATUS, state.modStatus, { placeholder: 'Wszystkie statusy' })}</select></div>
        <div class="filter-field" style="max-width:115px"><label for="uf-min">Poziom od</label><input id="uf-min" name="minLevel" type="number" min="0" placeholder="0" value="${state.minLevel}" /></div>
        <div class="filter-field" style="max-width:115px"><label for="uf-max">Poziom do</label><input id="uf-max" name="maxLevel" type="number" min="0" placeholder="∞" value="${state.maxLevel}" /></div>
        <div class="filter-field"><label for="uf-sort">Sortowanie</label><select id="uf-sort" name="sort">${ui.selectOptions(SORTS, state.sort)}</select></div>
        <div class="filter-field"><label for="uf-guild">Obecność</label><select id="uf-guild" name="inGuild">${ui.selectOptions([{ value: '1', label: 'Na serwerze' }, { value: '0', label: 'Poza serwerem' }], state.inGuild, { placeholder: 'Wszyscy' })}</select></div>
        <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button><button type="button" class="btn btn-secondary" id="uf-reset">Wyczyść</button></div>
      </form>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Lista graczy</div><div class="card-subtitle" id="uf-summary">Wczytywanie…</div></div></div>
      <div id="users-table">${ui.loadingBlock()}</div>
      <div id="users-pagination"></div>
    </div>`.toString();

  const form = view.querySelector('#users-filter');
  const tableEl = view.querySelector('#users-table');
  const pagEl = view.querySelector('#users-pagination');
  const summaryEl = view.querySelector('#uf-summary');

  async function load(page = 1) {
    state.page = page;
    tableEl.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/users', {
        page,
        limit: 25,
        search: state.search,
        roleId: state.roleId,
        modStatus: state.modStatus,
        minLevel: state.minLevel,
        maxLevel: state.maxLevel,
        sort: state.sort,
        inGuild: state.inGuild,
      });
    } catch (error) {
      tableEl.innerHTML = ui.errorBlock(error.message).toString();
      pagEl.innerHTML = '';
      return;
    }
    summaryEl.textContent = `Znaleziono ${ui.fmtNumber(data.total)} użytkowników.`;
    if (!data.items.length) {
      tableEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak graczy spełniających wybrane filtry.${ctx.meta?.bot?.offline ? ' Bot jest offline — lista może być niepełna do synchronizacji.' : ''}</div></div>`.toString();
    } else {
      tableEl.innerHTML = html`
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>#</th><th>Gracz</th><th>Poziom</th><th>XP</th><th>Wiadomości</th><th>Role</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${data.items.map((u, index) => {
                const userRoles = (u.roles || []).map((id) => roleMap.get(id)).filter(Boolean).sort((a, b) => b.position - a.position);
                const warn = Number(u.active_warns) > 0;
                const timeout = Number(u.active_timeouts) > 0;
                const ban = Number(u.active_bans) > 0;
                return html`
                  <tr class="clickable" data-user="${u.user_id}">
                    <td><span class="rank-num ${index < 3 && state.page === 1 && state.sort === 'rank' ? `top${index + 1}` : ''}">${u.rank || index + 1}</span></td>
                    <td>${ui.userCell({ id: u.user_id, displayName: u.display_name || u.username, username: u.username, avatarUrl: u.avatarUrl }, { href: `#/users/${u.user_id}`, sub: `${u.username ? `@${u.username} • ` : ''}${u.user_id}` })}</td>
                    <td><span class="level-pill">${u.level}</span></td>
                    <td class="nowrap"><span class="strong">${ui.fmtNumber(u.xp)}</span></td>
                    <td class="nowrap">${ui.fmtNumber(u.message_count)}</td>
                    <td><div class="chip-list">${userRoles.slice(0, 2).map((r) => html`<span class="chip" title="${r.name}"><span class="dot" style="background:${r.color}"></span>${r.name}</span>`)}${userRoles.length > 2 ? html`<span class="chip">+${userRoles.length - 2}</span>` : ''}${userRoles.length === 0 ? html`<span class="muted">—</span>` : ''}</div></td>
                    <td><div class="chip-list">${ban ? ui.badge('Ban', 'badge-danger') : ''}${timeout ? ui.badge('Timeout', 'badge-orange') : ''}${warn ? ui.badge('Ostrzeżenie', 'badge-gold') : ''}${!ban && !timeout && !warn ? ui.badge('Czysty', 'badge-success') : ''}${u.in_guild ? '' : ui.badge('Poza serwerem', 'badge-muted')}</div></td>
                    <td><div class="table-actions"><a class="btn btn-sm btn-secondary" href="#/users/${u.user_id}">${ui.icon('eye', 14)} Karta</a></div></td>
                  </tr>`;
              })}
            </tbody>
          </table>
        </div>`.toString();
    }
    pagEl.innerHTML = ui.pagination(data.page, data.totalPages, data.total, 'graczy').toString();
    tableEl.querySelectorAll('[data-user]').forEach((row) => row.addEventListener('click', (event) => {
      if (event.target.closest('a, button')) return;
      ctx.navigate(`/users/${row.dataset.user}`);
    }));
    pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => load(Number(btn.dataset.page))));
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    state.search = String(fd.get('search') || '').trim();
    state.roleId = String(fd.get('roleId') || '');
    state.modStatus = String(fd.get('modStatus') || '');
    state.minLevel = String(fd.get('minLevel') || '');
    state.maxLevel = String(fd.get('maxLevel') || '');
    state.sort = String(fd.get('sort') || 'rank');
    state.inGuild = String(fd.get('inGuild') || '');
    load(1);
  });
  view.querySelector('#uf-reset').addEventListener('click', () => {
    form.reset();
    Object.assign(state, { search: '', roleId: '', modStatus: '', minLevel: '', maxLevel: '', sort: 'rank', inGuild: '' });
    load(1);
  });

  await load(1);
}
