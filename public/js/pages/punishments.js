import { ui } from '../ui.js';
import { openCaseModal } from '../caseModal.js';

const TYPE_OPTIONS = [
  { value: 'warn', label: 'Ostrzeżenia' },
  { value: 'timeout', label: 'Timeouty' },
  { value: 'ban', label: 'Bany' },
];

export async function render(view, ctx) {
  const { html } = ui;
  const state = { page: 1, type: '', search: '' };
  view.innerHTML = html`
    ${ui.pageHead('Aktywne kary', 'Aktualne timeouty, bany i ostrzeżenia. Możesz przejrzeć szczegóły sprawy lub uchylić karę.', html`<a class="btn btn-primary" href="#/action">${ui.icon('plus', 16)} Nowa akcja</a>`)}
    <div class="stat-grid" id="punish-stats"></div>
    <div class="card mb-16">
      <form id="punish-filter" class="filter-bar">
        <div class="filter-field wide"><label for="pf-search">Szukaj</label><input id="pf-search" name="search" type="text" placeholder="Gracz, powód, moderator, numer sprawy…" value="${state.search}" /></div>
        <div class="filter-field"><label for="pf-type">Rodzaj kary</label><select id="pf-type" name="type">${ui.selectOptions(TYPE_OPTIONS, state.type, { placeholder: 'Wszystkie kary' })}</select></div>
        <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button><button type="button" class="btn btn-secondary" id="pf-reset">Wyczyść</button></div>
      </form>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Lista aktywnych kar</div><div class="card-subtitle">Kary czasowe wygasają automatycznie — bot zdejmuje bana lub timeout i aktualizuje status sprawy.</div></div></div>
      <div id="punish-table">${ui.loadingBlock()}</div>
      <div id="punish-pagination"></div>
    </div>`.toString();

  const form = view.querySelector('#punish-filter');
  const tableEl = view.querySelector('#punish-table');
  const pagEl = view.querySelector('#punish-pagination');
  const statsEl = view.querySelector('#punish-stats');

  async function loadStats() {
    try {
      const [warn, timeout, ban] = await Promise.all([
        ctx.api.get('/cases', { status: 'active', type: 'warn', limit: 1, page: 1 }),
        ctx.api.get('/cases', { status: 'active', type: 'timeout', limit: 1, page: 1 }),
        ctx.api.get('/cases', { status: 'active', type: 'ban', limit: 1, page: 1 }),
      ]);
      statsEl.innerHTML = html`
        ${ui.statCard({ label: 'Aktywne ostrzeżenia', value: ui.fmtNumber(warn.total), meta: 'Pozostają w historii do uchylenia lub wygaśnięcia', iconName: 'alert', color: '#F5B642' })}
        ${ui.statCard({ label: 'Aktywne timeouty', value: ui.fmtNumber(timeout.total), meta: 'Wyciszenia czasowe nałożone przez bota lub panel', iconName: 'clock', color: '#FB923C' })}
        ${ui.statCard({ label: 'Aktywne bany', value: ui.fmtNumber(ban.total), meta: 'Permanentne i czasowe — czasowe bot zdejmie automatycznie', iconName: 'ban', color: '#F0506E' })}`.toString();
    } catch (error) {
      statsEl.innerHTML = ui.errorBlock(error.message).toString();
    }
  }

  async function load(page = 1) {
    state.page = page;
    tableEl.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/cases', {
        status: 'active',
        type: state.type || 'warn,timeout,ban',
        search: state.search,
        page,
        limit: 20,
      });
    } catch (error) {
      tableEl.innerHTML = ui.errorBlock(error.message).toString();
      pagEl.innerHTML = '';
      return;
    }
    if (!data.items.length) {
      tableEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak aktywnych kar spełniających filtry. Spokojna noc na serwerze.</div></div>`.toString();
    } else {
      tableEl.innerHTML = html`
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Gracz</th><th>Kara</th><th>Powód</th><th>Nałożono</th><th>Zakończenie</th><th>Nałożył</th><th></th></tr></thead>
            <tbody>
              ${data.items.map((c) => html`
                <tr>
                  <td>${ui.userCell({ id: c.user_id, displayName: c.user_display_name || c.user_tag || c.user_id, username: c.user_username || c.user_tag || c.user_id, avatarUrl: c.user_avatar ? `https://cdn.discordapp.com/avatars/${c.user_id}/${c.user_avatar}.png?size=64` : '' }, { href: `#/users/${c.user_id}`, sub: c.user_id })}</td>
                  <td>${ui.caseTypeBadge(c.type)}</td>
                  <td style="max-width:260px">${c.reason || '—'}</td>
                  <td class="nowrap">${ui.fmtDateTime(c.created_at)}</td>
                  <td class="nowrap">${c.expires_at ? html`${ui.fmtDateTime(c.expires_at)}<span class="cell-sub">${ui.fmtRelative(c.expires_at)}</span>` : html`<span class="muted">bez terminu</span>`}</td>
                  <td><span class="strong">${c.moderator_tag || c.moderator_id}</span></td>
                  <td><div class="table-actions"><button type="button" class="btn btn-sm btn-secondary" data-open="${c.id}">${ui.icon('eye', 14)} Szczegóły</button><button type="button" class="btn btn-sm btn-danger" data-revoke="${c.id}">${ui.icon('unlock', 14)} Uchyl</button></div></td>
                </tr>`)}
            </tbody>
          </table>
        </div>`.toString();
    }
    pagEl.innerHTML = ui.pagination(data.page, data.totalPages, data.total, 'aktywnych kar').toString();

    tableEl.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', () => openCaseModal(ctx, Number(btn.dataset.open), { onChange: reload })));
    tableEl.querySelectorAll('[data-revoke]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.revoke);
      const reason = await ui.promptDialog({ title: 'Uchylenie kary', label: 'Powód uchylenia', placeholder: 'Np. kara nałożona omyłkowo', confirmText: 'Uchyl karę', danger: true, required: true });
      if (reason === null) return;
      btn.disabled = true;
      try {
        const result = await ctx.api.post(`/cases/${id}/revoke`, { reason });
        ui.toast(result.message || 'Kara została uchylona.', 'success');
        await reload();
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    }));
    pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => load(Number(btn.dataset.page))));
  }

  async function reload() {
    await load(state.page);
    await loadStats();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    state.search = String(fd.get('search') || '').trim();
    state.type = String(fd.get('type') || '');
    load(1);
  });
  view.querySelector('#pf-reset').addEventListener('click', () => {
    form.reset();
    state.search = '';
    state.type = '';
    load(1);
  });

  await Promise.all([loadStats(), load(1)]);
}
