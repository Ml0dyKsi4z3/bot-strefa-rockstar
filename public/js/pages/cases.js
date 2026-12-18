import { ui } from '../ui.js';
import { openCaseModal } from '../caseModal.js';

const TYPE_OPTIONS = [
  { value: 'warn', label: 'Ostrzeżenie' },
  { value: 'timeout', label: 'Timeout' },
  { value: 'kick', label: 'Kick' },
  { value: 'ban', label: 'Ban' },
  { value: 'roles_add', label: 'Nadanie ról' },
  { value: 'roles_remove', label: 'Odebranie ról' },
];
const STATUS_OPTIONS = [
  { value: 'active', label: 'Aktywna' },
  { value: 'completed', label: 'Zakończona' },
  { value: 'expired', label: 'Wygasła' },
  { value: 'revoked', label: 'Uchylona' },
];

export async function render(view, ctx) {
  const { html } = ui;
  const state = {
    page: 1,
    search: ctx.query.search || '',
    type: ctx.query.type || '',
    status: ctx.query.status || '',
    from: ctx.query.from || '',
    to: ctx.query.to || '',
  };

  view.innerHTML = html`
    ${ui.pageHead('Sprawy moderacyjne', 'Pełna lista spraw z numerami ID, historią, notatkami i statusem. Kliknij wiersz, aby otworzyć szczegóły.', html`<a class="btn btn-primary" href="#/action">${ui.icon('plus', 16)} Nowa akcja</a>`)}
    <div class="card mb-16">
      <form id="cases-filter" class="filter-bar">
        <div class="filter-field wide"><label for="cf-search">Szukaj</label><input id="cf-search" name="search" type="text" placeholder="Numer sprawy, gracz, powód, moderator…" value="${state.search}" /></div>
        <div class="filter-field"><label for="cf-type">Rodzaj kary</label><select id="cf-type" name="type">${ui.selectOptions(TYPE_OPTIONS, state.type, { placeholder: 'Wszystkie' })}</select></div>
        <div class="filter-field"><label for="cf-status">Status</label><select id="cf-status" name="status">${ui.selectOptions(STATUS_OPTIONS, state.status, { placeholder: 'Wszystkie' })}</select></div>
        <div class="filter-field"><label for="cf-from">Od</label><input id="cf-from" name="from" type="date" value="${state.from}" /></div>
        <div class="filter-field"><label for="cf-to">Do</label><input id="cf-to" name="to" type="date" value="${state.to}" /></div>
        <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button><button type="button" class="btn btn-secondary" id="cf-reset">Wyczyść</button></div>
      </form>
    </div>
    <div class="card">
      <div id="cases-table">${ui.loadingBlock()}</div>
      <div id="cases-pagination"></div>
    </div>`.toString();

  const form = view.querySelector('#cases-filter');
  const tableEl = view.querySelector('#cases-table');
  const pagEl = view.querySelector('#cases-pagination');

  const openCase = (id) => openCaseModal(ctx, id, { onChange: () => load() });

  async function load(page = state.page) {
    state.page = page;
    tableEl.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/cases', {
        page: state.page,
        limit: 25,
        search: state.search,
        type: state.type,
        status: state.status,
        from: state.from,
        to: state.to,
      });
    } catch (error) {
      tableEl.innerHTML = ui.errorBlock(error.message).toString();
      pagEl.innerHTML = '';
      return;
    }
    if (!data.items.length) {
      tableEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak spraw spełniających filtry.</div></div>`.toString();
    } else {
      tableEl.innerHTML = html`
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Sprawa</th><th>Użytkownik</th><th>Kara</th><th>Powód</th><th>Moderator</th><th>Data</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${data.items.map((c) => html`
                <tr class="clickable" data-case="${c.id}">
                  <td><span class="mono strong">${c.case_number || `#${c.id}`}</span><span class="cell-sub">${{ discord: 'Discord', panel: 'Panel', system: 'System' }[c.source] || c.source}</span></td>
                  <td>${ui.userCell({ id: c.user_id, displayName: c.user_display_name || c.user_tag || c.user_id, username: c.user_username || c.user_tag || c.user_id, avatarUrl: c.user_avatar ? `https://cdn.discordapp.com/avatars/${c.user_id}/${c.user_avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(c.user_id) >> 22n) % 6n)}.png` }, { sub: c.user_id })}</td>
                  <td>${ui.caseTypeBadge(c.type)}</td>
                  <td style="max-width:280px"><span class="cell-main" style="font-weight:500;color:var(--text-soft)">${c.reason || '—'}</span></td>
                  <td><span class="strong">${c.moderator_tag || c.moderator_id}</span></td>
                  <td class="nowrap">${ui.fmtDateTime(c.created_at)}</td>
                  <td>${ui.caseStatusBadge(c.status, c.expires_at)}</td>
                  <td><div class="table-actions"><button type="button" class="btn btn-sm btn-secondary" data-open="${c.id}">${ui.icon('eye', 14)} Szczegóły</button></div></td>
                </tr>`)}
            </tbody>
          </table>
        </div>`.toString();
    }
    pagEl.innerHTML = ui.pagination(data.page, data.totalPages, data.total, 'spraw').toString();

    tableEl.querySelectorAll('[data-case]').forEach((row) => {
      row.addEventListener('click', (event) => {
        if (event.target.closest('button, a')) return;
        openCase(Number(row.dataset.case));
      });
    });
    tableEl.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', (event) => {
      event.stopPropagation();
      openCase(Number(btn.dataset.open));
    }));
    pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => load(Number(btn.dataset.page))));
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    state.search = String(fd.get('search') || '').trim();
    state.type = String(fd.get('type') || '');
    state.status = String(fd.get('status') || '');
    state.from = String(fd.get('from') || '');
    state.to = String(fd.get('to') || '');
    load(1);
  });
  view.querySelector('#cf-reset').addEventListener('click', () => {
    form.reset();
    Object.assign(state, { search: '', type: '', status: '', from: '', to: '' });
    load(1);
  });

  await load(1);
}
