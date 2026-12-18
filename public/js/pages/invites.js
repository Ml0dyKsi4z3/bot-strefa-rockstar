import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get('/invites/overview');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const s = data.stats;
  const channelNames = new Map((ctx.meta?.channels || []).map((c) => [c.id, c.name]));
  const history = { page: 1, status: '', search: '', inviterId: '' };

  view.innerHTML = html`
    ${ui.pageHead('System zaproszeń', 'Kto kogo zaprosił, jakim linkiem i ile osób zostało. System porównuje liczniki użyć zaproszeń i przy niepewnych przypadkach oznacza źródło jako nieznane.', html`<button type="button" class="btn btn-primary" id="inv-resync">${ui.icon('refresh', 16)} Synchronizuj zaproszenia</button>`)}
    <div class="stat-grid">
      ${ui.statCard({ label: 'Wszystkie dołączenia', value: ui.fmtNumber(s.total), meta: `Zarejestrowane przez system zaproszeń`, iconName: 'userPlus', color: '#3DD6C6' })}
      ${ui.statCard({ label: 'Aktywne zaproszenia', value: ui.fmtNumber(s.active), meta: 'Osoby, które nadal są na serwerze', iconName: 'check', color: '#34D399' })}
      ${ui.statCard({ label: 'Opuszczone', value: ui.fmtNumber(s.left), meta: 'Zaproszeni, którzy wyszli z serwera', iconName: 'logout', color: '#94A3B8' })}
      ${ui.statCard({ label: 'Nieustalone źródło', value: ui.fmtNumber(s.unknown), meta: 'Zbyt wiele zmian naraz lub brak danych — bez zgadywania', iconName: 'alert', color: '#F5B642' })}
    </div>
    <div class="grid grid-main-side mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Ranking zapraszających</div><div class="card-subtitle">${ui.fmtNumber(s.inviters)} osób z przypisanymi zaproszeniami. Kliknij „Filtruj”, aby zobaczyć historię danej osoby.</div></div></div>
        ${data.leaderboard.length
          ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>#</th><th>Zapraszający</th><th>Razem</th><th>Aktywne</th><th>Opuszczone</th><th></th></tr></thead><tbody>
              ${data.leaderboard.map((row, i) => html`<tr>
                <td><span class="rank-num ${i < 3 ? `top${i + 1}` : ''}">${i + 1}</span></td>
                <td>${ui.userCell(row.user, { href: `#/users/${row.inviter_id}`, sub: `@${row.user.username || row.inviter_id}` })}</td>
                <td><strong>${ui.fmtNumber(row.total)}</strong></td>
                <td><span class="text-success" style="font-weight:600">${ui.fmtNumber(row.active)}</span></td>
                <td>${ui.fmtNumber(row.left_count)}</td>
                <td><button type="button" class="btn btn-sm btn-secondary" data-filter-inviter="${row.inviter_id}">${ui.icon('filter', 13)} Filtruj</button></td>
              </tr>`)}
            </tbody></table></div>`
          : ui.emptyState('Brak danych o zaproszeniach. Gdy ktoś dołączy przez zaproszenie, pojawi się w rankingu.', { iconName: 'link' })}
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card card-flat">
          <div class="card-header"><div><div class="card-title">${ui.icon('activity', 15)} Stan śledzenia</div></div><span class="badge ${data.botOffline ? 'badge-danger' : 'badge-success'}">${data.botOffline ? 'Bot offline' : 'Bot online'}</span></div>
          ${data.botOffline
            ? html`<div class="alert alert-warning">${ui.icon('alert', 16)}<div>Bot jest niedostępny, więc liczniki zaproszeń nie są teraz aktualizowane. Dane historyczne w panelu pozostają dostępne.</div></div>`
            : html`<div class="kv">
                <dt>Śledzone kody</dt><dd>${ui.fmtNumber(data.tracker?.trackedCodes ?? data.links.length)}</dd>
                <dt>Oczekujące dołączenia</dt><dd>${ui.fmtNumber(data.tracker?.pending || 0)}</dd>
                <dt>Ostatnia synchronizacja</dt><dd>${data.tracker?.lastSyncAt ? ui.fmtDateTime(data.tracker.lastSyncAt) : '—'}</dd>
                <dt>Link vanity</dt><dd>${data.tracker?.vanity?.code ? `discord.gg/${data.tracker.vanity.code} (użycia: ${data.tracker.vanity.uses ?? 'brak danych'})` : 'brak'}</dd>
                <dt>Ostatni błąd</dt><dd>${data.tracker?.lastError || 'brak'}</dd>
              </div>`}
          <div class="hint mt-12">Bot potrzebuje uprawnienia „Zarządzanie serwerem”, aby odczytywać listę zaproszeń i ich liczniki użyć.</div>
        </div>
        <div class="card card-flat">
          <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Ograniczenia Discord API</div></div></div>
          <ul class="callout-list">${(data.limitations || []).map((l) => html`<li>${l}</li>`)}</ul>
        </div>
      </div>
    </div>

    <div class="card mb-16">
      <div class="card-header"><div><div class="card-title">Aktywne linki zaproszeń</div><div class="card-subtitle">Ostatnio widziane zaproszenia i ich liczniki użyć.</div></div></div>
      ${data.links.length
        ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Link</th><th>Twórca</th><th>Użycia</th><th>Kanał</th><th>Ostatnio widziany</th></tr></thead><tbody>
            ${data.links.map((l) => html`<tr>
              <td><a class="link-code" href="https://${l.link}" target="_blank" rel="noopener noreferrer">${l.link}</a></td>
              <td>${l.inviter ? ui.userCell(l.inviter, { href: `#/users/${l.inviter.id}` }) : html`<span class="muted">nieznany</span>`}</td>
              <td><strong>${ui.fmtNumber(l.uses)}</strong>${l.max_uses ? html` <span class="muted">/ ${l.max_uses}</span>` : ''}</td>
              <td>${l.channel_id ? html`<span class="chip">#${channelNames.get(l.channel_id) || l.channel_id}</span>` : html`<span class="muted">—</span>`}</td>
              <td class="nowrap">${ui.fmtDateTime(l.last_seen_at)}</td>
            </tr>`)}
          </tbody></table></div>`
        : ui.emptyState('Brak zapisanych linków zaproszeń. Bot zapisze je po synchronizacji z Discordem.', { iconName: 'link' })}
    </div>

    <div class="card" id="invite-history-card">
      <div class="card-header"><div><div class="card-title">Historia zaproszeń</div><div class="card-subtitle" id="inv-summary">Wczytywanie…</div></div></div>
      <form id="inv-filter" class="filter-bar mb-12">
        <div class="filter-field wide"><label for="inv-search">Szukaj</label><input id="inv-search" type="text" placeholder="Nick zaproszonego, zapraszającego, kod zaproszenia…" /></div>
        <div class="filter-field"><label for="inv-status">Status</label><select id="inv-status">${ui.selectOptions([{ value: 'active', label: 'Aktywne' }, { value: 'left', label: 'Opuszczone' }, { value: 'unknown', label: 'Nieustalone źródło' }], '', { placeholder: 'Wszystkie' })}</select></div>
        <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button><button type="button" class="btn btn-secondary" id="inv-reset">Wyczyść filtry</button></div>
      </form>
      <div id="inv-active-filter"></div>
      <div id="inv-table">${ui.loadingBlock()}</div>
      <div id="inv-pagination"></div>
    </div>`.toString();

  const tableEl = view.querySelector('#inv-table');
  const pagEl = view.querySelector('#inv-pagination');
  const summaryEl = view.querySelector('#inv-summary');
  const filterForm = view.querySelector('#inv-filter');
  const activeFilterEl = view.querySelector('#inv-active-filter');

  function renderActiveFilter() {
    if (!history.inviterId) {
      activeFilterEl.innerHTML = '';
      return;
    }
    const inviter = data.leaderboard.find((r) => r.inviter_id === history.inviterId)?.user;
    activeFilterEl.innerHTML = html`<div class="alert alert-info mb-12">${ui.icon('filter', 16)}<div style="flex:1">Filtr: zaproszenia wysłane przez <strong>${inviter?.displayName || history.inviterId}</strong>.</div><button type="button" class="btn btn-sm btn-secondary" id="inv-clear-inviter">Usuń filtr</button></div>`.toString();
    activeFilterEl.querySelector('#inv-clear-inviter')?.addEventListener('click', () => {
      history.inviterId = '';
      renderActiveFilter();
      loadHistory(1);
    });
  }

  async function loadHistory(page = 1) {
    history.page = page;
    tableEl.innerHTML = ui.loadingBlock().toString();
    let res;
    try {
      res = await ctx.api.get('/invites', { ...history, page, limit: 25 });
    } catch (error) {
      tableEl.innerHTML = ui.errorBlock(error.message).toString();
      pagEl.innerHTML = '';
      return;
    }
    summaryEl.textContent = `Znaleziono ${ui.fmtNumber(res.total)} dołączeń.`;
    if (!res.items.length) {
      tableEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak dołączeń spełniających filtry.</div></div>`.toString();
    } else {
      tableEl.innerHTML = html`
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Dołączenie</th><th>Użytkownik</th><th>Zaproszony przez</th><th>Link</th><th>Status</th></tr></thead>
            <tbody>
              ${res.items.map((row) => html`
                <tr>
                  <td class="nowrap"><span class="strong">${ui.fmtDateTime(row.joined_at)}</span>${row.left_at ? html`<span class="cell-sub">wyszedł ${ui.fmtDateTime(row.left_at)}</span>` : ''}</td>
                  <td>${ui.userCell(row.user, { href: `#/users/${row.user_id}`, sub: row.user_id })}</td>
                  <td>${row.inviter
                    ? ui.userCell(row.inviter, { href: `#/users/${row.inviter.id}`, sub: `@${row.inviter.username || row.inviter.id}` })
                    : html`<span class="badge ${row.source === 'vanity' ? 'badge-info' : 'badge-muted'}">${row.source === 'vanity' ? 'Link vanity' : 'Nieznany'}</span><span class="source-label">${row.source === 'vanity' ? 'bez konkretnego zapraszającego' : 'brak wiarygodnych danych'}</span>`}</td>
                  <td>${row.link ? html`<a class="link-code" href="https://${row.link}" target="_blank" rel="noopener noreferrer">${row.link}</a>` : html`<span class="muted">—</span>`}</td>
                  <td>${row.is_active ? ui.badge('Aktywny', 'badge-success') : ui.badge('Opuszczony', 'badge-muted')}</td>
                </tr>`)}
            </tbody>
          </table>
        </div>`.toString();
    }
    pagEl.innerHTML = ui.pagination(res.page, res.totalPages, res.total, 'dołączeń').toString();
    pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => loadHistory(Number(btn.dataset.page))));
  }

  filterForm.addEventListener('submit', (event) => {
    event.preventDefault();
    history.search = view.querySelector('#inv-search').value.trim();
    history.status = view.querySelector('#inv-status').value;
    loadHistory(1);
  });
  view.querySelector('#inv-reset').addEventListener('click', () => {
    filterForm.reset();
    Object.assign(history, { search: '', status: '', inviterId: '' });
    renderActiveFilter();
    loadHistory(1);
  });
  view.querySelectorAll('[data-filter-inviter]').forEach((btn) => btn.addEventListener('click', () => {
    history.inviterId = btn.dataset.filterInviter;
    history.status = '';
    filterForm.reset();
    renderActiveFilter();
    loadHistory(1);
    view.querySelector('#invite-history-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  view.querySelector('#inv-resync').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.innerHTML = html`<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> Synchronizuję…`.toString();
    try {
      const res = await ctx.api.post('/invites/resync', {});
      ui.toast(`Zsynchronizowano zaproszenia: ${res.count} aktywnych kodów.`, 'success');
      await render(view, ctx);
    } catch (error) {
      ui.toast(error.message, 'error');
      btn.disabled = false;
      btn.innerHTML = old;
    }
  });

  await loadHistory(1);
}
