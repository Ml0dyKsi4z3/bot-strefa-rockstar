import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  const state = {
    page: 1,
    type: ctx.query.type || '',
    category: ctx.query.category || '',
    userId: ctx.query.userId || '',
    moderatorId: ctx.query.moderatorId || '',
    from: ctx.query.from || '',
    to: ctx.query.to || '',
    search: ctx.query.search || '',
  };
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let first;
  try {
    first = await ctx.api.get('/logs', { ...state, page: 1, limit: 30 });
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const typeOptions = Object.entries(first.types || {}).map(([value, meta]) => ({ value, label: meta.name }));
  const categoryOptions = (first.categories || []).map((c) => ({ value: c.key, label: c.name }));
  const channelNames = new Map((ctx.meta?.channels || []).map((c) => [c.id, c.name]));

  view.innerHTML = html`
    ${ui.pageHead('Logi serwerowe', 'Dołączenia, role, nicki, wiadomości, moderacja, zaproszenia, gry i działania panelu. Filtruj po dacie, użytkowniku, moderatorze i rodzaju zdarzenia.', html`<a class="btn btn-secondary" href="#/channels">${ui.icon('hash', 15)} Kanały logów</a>`)}
    <div class="card mb-16">
      <form id="logs-filter" class="filter-bar">
        <div class="filter-field wide"><label for="lf-search">Szukaj w treści</label><input id="lf-search" name="search" type="text" placeholder="Fragment podsumowania, nick, powód…" value="${state.search}" /></div>
        <div class="filter-field"><label for="lf-type">Rodzaj zdarzenia</label><select id="lf-type" name="type">${ui.selectOptions(typeOptions, state.type, { placeholder: 'Wszystkie typy' })}</select></div>
        <div class="filter-field"><label for="lf-category">Kategoria</label><select id="lf-category" name="category">${ui.selectOptions(categoryOptions, state.category, { placeholder: 'Wszystkie kategorie' })}</select></div>
        <div class="filter-field"><label for="lf-from">Od</label><input id="lf-from" name="from" type="date" value="${state.from}" /></div>
        <div class="filter-field"><label for="lf-to">Do</label><input id="lf-to" name="to" type="date" value="${state.to}" /></div>
        <div class="filter-field"><label for="lf-user">Użytkownik (ID celu)</label><input id="lf-user" name="userId" type="text" inputmode="numeric" placeholder="Discord User ID" value="${state.userId}" /></div>
        <div class="filter-field"><label for="lf-mod">Moderator / wykonawca (ID)</label><input id="lf-mod" name="moderatorId" type="text" inputmode="numeric" placeholder="Discord User ID" value="${state.moderatorId}" /></div>
        <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button><button type="button" class="btn btn-secondary" id="lf-reset">Wyczyść</button></div>
      </form>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Wpisy w logach</div><div class="card-subtitle" id="logs-summary">Wczytywanie…</div></div></div>
      <div id="logs-table">${ui.loadingBlock()}</div>
      <div id="logs-pagination"></div>
    </div>`.toString();

  const form = view.querySelector('#logs-filter');
  const tableEl = view.querySelector('#logs-table');
  const pagEl = view.querySelector('#logs-pagination');
  const summaryEl = view.querySelector('#logs-summary');

  function renderRows(data) {
    summaryEl.textContent = `Znaleziono ${ui.fmtNumber(data.total)} wpisów.`;
    if (!data.items.length) {
      tableEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak logów spełniających wybrane filtry.</div></div>`.toString();
      return;
    }
    tableEl.innerHTML = html`
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Data</th><th>Typ</th><th>Podsumowanie</th><th>Wykonawca</th><th>Cel</th><th>Kanał</th></tr></thead>
          <tbody>
            ${data.items.map((l) => {
              const meta = data.types?.[l.type] || { name: l.type, color: '#94A3B8' };
              const details = Object.entries(l.details || {}).filter(([, v]) => v !== null && v !== undefined && v !== '');
              return html`
                <tr>
                  <td class="nowrap"><span class="strong">${ui.fmtDateTime(l.created_at)}</span><span class="cell-sub">${ui.fmtRelative(l.created_at)}</span></td>
                  <td><span class="badge badge-muted"><span class="dot" style="background:${meta.color || '#94A3B8'}"></span>${meta.name}</span></td>
                  <td>
                    <div class="log-summary">
                      <div class="log-summary-text">${l.summary}</div>
                      ${details.length ? html`<details class="details-json"><summary>Szczegóły (${details.length})</summary><ul>${details.map(([k, v]) => html`<li><strong>${k}:</strong> ${typeof v === 'object' ? JSON.stringify(v) : String(v)}</li>`)}</ul></details>` : ''}
                    </div>
                  </td>
                  <td>${l.actor_tag ? html`<span class="strong">${l.actor_tag}</span>${l.actor_id ? html`<span class="cell-sub mono">${l.actor_id}</span>` : ''}` : html`<span class="muted">—</span>`}</td>
                  <td>${l.target_tag || l.target_id ? html`<span class="strong">${l.target_tag || l.target_id}</span>${l.target_id ? html`<span class="cell-sub mono">${l.target_id}</span>` : ''}` : html`<span class="muted">—</span>`}</td>
                  <td>${l.channel_id ? html`<span class="chip">#${channelNames.get(l.channel_id) || l.channel_id}</span>` : html`<span class="muted">—</span>`}</td>
                </tr>`;
            })}
          </tbody>
        </table>
      </div>`.toString();
  }

  function renderPagination(data) {
    pagEl.innerHTML = ui.pagination(data.page, data.totalPages, data.total, 'wpisów').toString();
    pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => load(Number(btn.dataset.page))));
  }

  async function load(page = 1) {
    state.page = page;
    tableEl.innerHTML = ui.loadingBlock().toString();
    try {
      const data = await ctx.api.get('/logs', { ...state, page, limit: 30 });
      renderRows(data);
      renderPagination(data);
    } catch (error) {
      tableEl.innerHTML = ui.errorBlock(error.message).toString();
      pagEl.innerHTML = '';
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    for (const key of ['type', 'category', 'userId', 'moderatorId', 'from', 'to', 'search']) state[key] = String(fd.get(key) || '').trim();
    load(1);
  });
  view.querySelector('#lf-reset').addEventListener('click', () => {
    form.reset();
    Object.assign(state, { type: '', category: '', userId: '', moderatorId: '', from: '', to: '', search: '' });
    load(1);
  });

  renderRows(first);
  renderPagination(first);
}
