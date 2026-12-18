import { ui } from '../ui.js';
import { openXpModal } from '../xpModal.js';

export async function render(view, ctx) {
  const { html } = ui;
  const state = { search: ctx.query.search || '', page: 1 };

  view.innerHTML = html`
    ${ui.pageHead('Gracze i XP', 'Ranking, poziomy i ręczne zarządzanie XP. Możesz dodać lub odjąć XP, ustawić dokładną wartość albo ustawić poziom użytkownika.', html`<a class="btn btn-secondary" href="#/level-settings">${ui.icon('sliders', 15)} Ustawienia leveli</a>`)}
    <div class="card mb-16">
      <form id="xp-filter" class="filter-bar">
        <div class="filter-field wide"><label for="xf-search">Szukaj gracza</label><input id="xf-search" name="search" type="text" placeholder="Nick, nazwa Discord lub ID…" value="${state.search}" /></div>
        <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('search', 15)} Szukaj</button><button type="button" class="btn btn-secondary" id="xf-reset">Wyczyść</button></div>
      </form>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Lista graczy i XP</div><div class="card-subtitle" id="xp-summary">Wczytywanie…</div></div></div>
      <div id="xp-table">${ui.loadingBlock()}</div>
      <div id="xp-pagination"></div>
    </div>`.toString();

  const form = view.querySelector('#xp-filter');
  const tableEl = view.querySelector('#xp-table');
  const pagEl = view.querySelector('#xp-pagination');
  const summaryEl = view.querySelector('#xp-summary');

  async function load(page = state.page) {
    state.page = page;
    tableEl.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/levels/users', { page, limit: 25, search: state.search });
    } catch (error) {
      tableEl.innerHTML = ui.errorBlock(error.message).toString();
      pagEl.innerHTML = '';
      return;
    }
    summaryEl.textContent = `Znaleziono ${ui.fmtNumber(data.total)} graczy w rankingu.`;
    if (!data.items.length) {
      tableEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak graczy spełniających kryteria.</div></div>`.toString();
    } else {
      tableEl.innerHTML = html`
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>#</th><th>Gracz</th><th>Poziom</th><th>XP</th><th>Postęp do następnego poziomu</th><th>Wiadomości</th><th></th></tr></thead>
            <tbody>
              ${data.items.map((u, index) => html`
                <tr>
                  <td><span class="rank-num ${index < 3 && data.page === 1 ? `top${index + 1}` : ''}">${u.rank || index + 1}</span></td>
                  <td>${ui.userCell({ id: u.user_id, displayName: u.display_name || u.username, username: u.username, avatarUrl: u.avatarUrl }, { href: `#/users/${u.user_id}`, sub: `${u.username ? `@${u.username} • ` : ''}${u.user_id}` })}</td>
                  <td><span class="level-pill">${u.level}</span></td>
                  <td class="nowrap"><strong>${ui.fmtNumber(u.xp)} XP</strong></td>
                  <td style="min-width:170px">
                    <div class="progress teal"><span style="width:${u.progress?.percent || 0}%"></span></div>
                    <div class="progress-row"><span>${ui.fmtNumber(u.progress?.intoLevel || 0)} / ${ui.fmtNumber(Math.max(1, (u.progress?.nextLevelXp || 0) - (u.progress?.currentLevelXp || 0)))}</span><span>do poz. ${u.level + 1}: ${ui.fmtNumber(u.nextLevelXp || 0)} XP</span></div>
                  </td>
                  <td>${ui.fmtNumber(u.message_count)}</td>
                  <td><div class="table-actions"><a class="btn btn-sm btn-secondary" href="#/users/${u.user_id}">${ui.icon('eye', 14)} Profil</a><button type="button" class="btn btn-sm btn-primary" data-xp="${u.user_id}">${ui.icon('star', 14)} XP</button></div></td>
                </tr>`)}
            </tbody>
          </table>
        </div>`.toString();
    }
    pagEl.innerHTML = ui.pagination(data.page, data.totalPages, data.total, 'graczy').toString();

    tableEl.querySelectorAll('[data-xp]').forEach((btn) => btn.addEventListener('click', () => {
      const user = data.items.find((x) => x.user_id === btn.dataset.xp);
      if (!user) return;
      openXpModal(ctx, { ...user, displayName: user.display_name || user.username, user_id: user.user_id }, { onChange: () => load(state.page) });
    }));
    pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => load(Number(btn.dataset.page))));
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    state.search = String(new FormData(form).get('search') || '').trim();
    load(1);
  });
  view.querySelector('#xf-reset').addEventListener('click', () => {
    form.reset();
    state.search = '';
    load(1);
  });

  await load(1);
}
