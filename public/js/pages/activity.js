import { ui } from '../ui.js';
import { actionLabel, detailsSummary } from '../labels.js';

export async function render(view, ctx) {
  const { html } = ui;
  const state = { page: 1, search: '', action: '', result: '', accountId: '', from: '', to: '' };
  let accounts = [];
  if (ctx.can('accounts.view')) {
    try {
      accounts = (await ctx.api.get('/accounts')).items || [];
    } catch {
      accounts = [];
    }
  }

  async function load() {
    view.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      const query = { page: state.page, limit: 30 };
      for (const key of ['search', 'action', 'result', 'accountId', 'from', 'to']) {
        if (state[key]) query[key] = state[key];
      }
      data = await ctx.api.get('/activity', query);
    } catch (error) {
      view.innerHTML = ui.errorBlock(error.message).toString();
      return;
    }
    const items = data.items || [];
    const rows = items
      .map((item) => {
        const summary = detailsSummary(item.details);
        const target = item.target_label || item.target_id || (item.target_type === 'settings' ? 'Konfiguracja' : '—');
        return html`
          <tr>
            <td style="white-space:nowrap">${ui.fmtDateTime(item.created_at)}</td>
            <td><span class="strong">${item.admin_username || item.admin_id}</span><span class="cell-sub">${item.ip || 'brak IP'}</span></td>
            <td><span class="strong">${actionLabel(item.action)}</span><span class="cell-sub"><code>${item.action}</code></span></td>
            <td>${target}${item.target_type ? html`<span class="cell-sub">${item.target_type}</span>` : ''}</td>
            <td><span class="badge ${item.result === 'failure' ? 'badge-danger' : 'badge-success'}">${item.result === 'failure' ? 'Niepowodzenie' : 'Sukces'}</span></td>
            <td class="activity-summary" title="${JSON.stringify(item.details || {})}">${summary || html`<span class="muted">—</span>`}</td>
          </tr>`;
      })
      .join('');

    const actionOptions = (data.actions || []).map((a) => ({ value: a, label: `${actionLabel(a)} (${a})` }));
    view.innerHTML = html`
      ${ui.pageHead('Aktywność administratorów', 'Pełna historia działań kont panelu: logowania, zmiany kont i uprawnień, moderacja oraz zmiany konfiguracji bota.')}
      <div class="card mb-16">
        <form id="activity-filters" class="activity-filters">
          <div class="field">
            <label for="act-search">Szukaj</label>
            <input id="act-search" name="search" type="search" placeholder="Konto, cel, szczegóły…" value="${state.search}" />
          </div>
          <div class="field">
            <label for="act-action">Działanie</label>
            <select id="act-action" name="action">
              ${ui.selectOptions(actionOptions, state.action, { placeholder: 'Wszystkie działania' })}
            </select>
          </div>
          <div class="field">
            <label for="act-result">Wynik</label>
            <select id="act-result" name="result">
              ${ui.selectOptions(
                [
                  { value: 'success', label: 'Sukces' },
                  { value: 'failure', label: 'Niepowodzenie' },
                ],
                state.result,
                { placeholder: 'Wszystkie wyniki' },
              )}
            </select>
          </div>
          ${accounts.length
            ? html`<div class="field">
                <label for="act-account">Konto</label>
                <select id="act-account" name="accountId">
                  ${ui.selectOptions(
                    accounts.map((a) => ({ value: a.id, label: `${a.displayName || a.username} (@${a.username})` })),
                    state.accountId,
                    { placeholder: 'Wszystkie konta' },
                  )}
                </select>
              </div>`
            : ''}
          <div class="field">
            <label for="act-from">Od</label>
            <input id="act-from" name="from" type="date" value="${state.from}" />
          </div>
          <div class="field">
            <label for="act-to">Do</label>
            <input id="act-to" name="to" type="date" value="${state.to}" />
          </div>
          <div class="field activity-filter-actions">
            <button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button>
            <button type="button" class="btn btn-secondary" id="act-reset">Wyczyść</button>
          </div>
        </form>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Data i godzina</th>
                <th>Kto</th>
                <th>Działanie</th>
                <th>Kogo / czego dotyczy</th>
                <th>Wynik</th>
                <th>Szczegóły</th>
              </tr>
            </thead>
            <tbody>
              ${ui.raw(rows) || html`<tr><td colspan="6"><div class="table-empty">Brak wpisów aktywności dla wybranych filtrów.</div></td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="mt-12" id="activity-pagination">${ui.pagination(data.page, data.totalPages, data.total, 'wpisów')}</div>
      </div>`.toString();

    const form = view.querySelector('#activity-filters');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const fd = new FormData(form);
      for (const key of ['search', 'action', 'result', 'accountId', 'from', 'to']) state[key] = String(fd.get(key) || '').trim();
      state.page = 1;
      load();
    });
    view.querySelector('#act-reset').addEventListener('click', () => {
      Object.assign(state, { page: 1, search: '', action: '', result: '', accountId: '', from: '', to: '' });
      load();
    });
    const pag = view.querySelector('#activity-pagination');
    pag?.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-page]');
      if (!btn || btn.disabled) return;
      state.page = Number(btn.dataset.page);
      load();
    });
  }

  await load();
}
