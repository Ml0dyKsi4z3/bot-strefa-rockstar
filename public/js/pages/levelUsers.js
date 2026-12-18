import { ui } from '../ui.js';

function fmtVoice(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} godz. ${m} min` : `${m} min ${s % 60} s`;
}

function openManageModal(ctx, user, onDone) {
  const { html } = ui;
  const body = html`
    <div class="card card-flat mb-16">
      <div class="level-hero">
        <div class="level-ring"><strong>${user.level}</strong><span>poziom</span></div>
        <div><strong>${user.display_name || user.username}</strong><div class="hint">${ui.fmtNumber(user.xp)} XP • ${user.rankName || ''} • ID ${user.user_id}</div></div>
      </div>
    </div>
    <form id="mng-xp" class="form-section" novalidate>
      <div class="form-section-title">Zmień XP</div>
      <div class="form-grid">
        <div class="field"><label>Operacja</label><select name="mode"><option value="add">Dodaj XP</option><option value="subtract">Odejmij XP</option><option value="set">Ustaw dokładną wartość XP</option></select></div>
        <div class="field"><label>Ilość XP</label><input name="amount" type="number" min="0" step="1" required /></div>
        <div class="field span-2"><label>Powód</label><input name="reason" type="text" maxlength="200" placeholder="Np. nagroda za event" /></div>
      </div>
      <div class="modal-actions"><button type="submit" class="btn btn-primary">${ui.icon('save', 15)} Zapisz XP</button></div>
    </form>
    <form id="mng-level" class="form-section" novalidate>
      <div class="form-section-title">Ustaw poziom</div>
      <div class="form-section-desc">Poziom zostanie ustawiony przez przypisanie minimalnego XP dla wybranego poziomu.</div>
      <div class="form-grid">
        <div class="field"><label>Nowy poziom (1–30)</label><input name="level" type="number" min="1" max="30" step="1" required /></div>
        <div class="field"><label>Powód</label><input name="reason" type="text" maxlength="200" /></div>
      </div>
      <div class="modal-actions"><button type="submit" class="btn btn-secondary">${ui.icon('star', 15)} Ustaw poziom</button></div>
    </form>
    <div class="form-section">
      <div class="form-section-title">Reset statystyk</div>
      <div class="form-section-desc">Usuwa XP, poziom, wiadomości, czas VC i historię sesji tego gracza. Tej operacji nie można cofnąć.</div>
      <button type="button" class="btn btn-danger" id="mng-reset">${ui.icon('trash', 15)} Resetuj statystyki gracza</button>
    </div>`;
  ui.openModal({
    title: `Zarządzaj: ${user.display_name || user.username}`,
    wide: true,
    body,
    onMount(el, close) {
      el.querySelector('#mng-xp').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        ui.clearFieldError(form);
        const fd = new FormData(form);
        const amount = Number(fd.get('amount'));
        if (!Number.isFinite(amount) || amount < 0) { ui.showFieldError(form, 'Podaj poprawną liczbę XP.'); return; }
        try {
          const res = await ctx.api.post(`/leveling/users/${user.user_id}/xp`, { mode: fd.get('mode'), amount, reason: String(fd.get('reason') || '') });
          ui.toast(`XP: ${ui.fmtNumber(res.before.xp)} → ${ui.fmtNumber(res.xp)} (poziom ${res.level}).`, 'success');
          if (res.warning) ui.toast(res.warning, 'warning', 6000);
          close();
          await onDone();
        } catch (error) { ui.showFieldError(form, error.message); }
      });
      el.querySelector('#mng-level').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        ui.clearFieldError(form);
        const fd = new FormData(form);
        try {
          const res = await ctx.api.post(`/leveling/users/${user.user_id}/level`, { level: Number(fd.get('level')), reason: String(fd.get('reason') || '') });
          ui.toast(`Ustawiono poziom ${res.level}.`, 'success');
          close();
          await onDone();
        } catch (error) { ui.showFieldError(form, error.message); }
      });
      el.querySelector('#mng-reset').addEventListener('click', async () => {
        const ok = await ui.confirmDialog({ title: 'Reset statystyk gracza', message: `Zresetować wszystkie statystyki gracza „${user.display_name || user.username}”? XP, poziom, wiadomości i czas VC zostaną wyzerowane.`, confirmText: 'Resetuj', danger: true });
        if (!ok) return;
        try {
          const res = await ctx.api.post(`/leveling/users/${user.user_id}/reset`, { confirm: true });
          ui.toast(res.message || 'Statystyki zresetowane.', 'success');
          close();
          await onDone();
        } catch (error) { ui.toast(error.message, 'error'); }
      });
    },
  });
}

export async function render(view, ctx) {
  const { html } = ui;
  const state = { search: ctx.query.search || '', page: 1 };

  async function load() {
    view.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/leveling/users', { search: state.search, page: state.page, limit: 25 });
    } catch (error) {
      view.innerHTML = ui.errorBlock(error.message).toString();
      return;
    }
    view.innerHTML = html`
      ${ui.pageHead('Użytkownicy Discord', 'Wyszukaj gracza, sprawdź jego poziom, XP, statystyki aktywności i historię. Ręczne zmiany XP trafiają do logów administracyjnych.', html`<a class="btn btn-secondary" href="#/level-ranking">${ui.icon('crown', 15)} Ranking</a>`)}
      <div class="card mb-16">
        <form id="lu-filter" class="filter-bar">
          <div class="filter-field wide"><label for="lu-search">Szukaj użytkownika</label><input id="lu-search" type="text" placeholder="Nick, nazwa Discord lub ID…" value="${state.search}" /></div>
          <div class="filter-actions"><button class="btn btn-primary" type="submit">${ui.icon('search', 15)} Szukaj</button><button class="btn btn-secondary" type="button" id="lu-reset">Wyczyść</button></div>
        </form>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Gracze w systemie XP</div><div class="card-subtitle">Znaleziono ${ui.fmtNumber(data.total)} użytkowników.</div></div></div>
        ${data.items.length
          ? html`<div class="table-wrap"><table class="table">
              <thead><tr><th>#</th><th>Gracz</th><th>Poziom / ranga</th><th>XP</th><th>Postęp</th><th>Wiadomości</th><th>VC</th><th>Akcje</th></tr></thead>
              <tbody>${data.items.map((u) => html`<tr>
                <td>${u.rank || '—'}</td>
                <td>${ui.userCell(u, { sub: `${u.username ? `@${u.username} • ` : ''}${u.user_id}` })}</td>
                <td><span class="level-pill">${u.level}</span> <span class="badge badge-muted" style="color:${u.rankColor || '#fff'}">${u.rankIcon || ''} ${u.rankName || '—'}</span></td>
                <td><strong>${ui.fmtNumber(u.xp)} XP</strong><span class="cell-sub">czat ${ui.fmtNumber(u.message_xp)} • VC ${ui.fmtNumber(u.voice_xp)}</span></td>
                <td style="min-width:150px"><div class="progress teal"><span style="width:${u.progress.percent}%"></span></div><div class="progress-row"><span>${u.progress.maxLevel ? 'MAX' : `${u.progress.percent}%`}</span><span>${u.progress.maxLevel ? '' : `do poz. ${u.level + 1}`}</span></div></td>
                <td>${ui.fmtNumber(u.message_count)}</td>
                <td>${fmtVoice(u.voice_seconds)}</td>
                <td><div class="table-actions">
                  <button class="btn btn-sm btn-secondary" data-card="${u.user_id}" title="Podgląd karty poziomu">${ui.icon('eye', 14)} Karta</button>
                  ${ctx.can('levels.manage') ? html`<button class="btn btn-sm btn-primary" data-manage="${u.user_id}">${ui.icon('star', 14)} Zarządzaj</button>` : ''}
                </div></td>
              </tr>`)}</tbody>
            </table></div>`
          : ui.emptyState('Nie znaleziono użytkowników.', { iconName: 'users' })}
        ${ui.pagination(data.page, data.totalPages, data.total, 'graczy')}
      </div>`.toString();

    const form = view.querySelector('#lu-filter');
    form.addEventListener('submit', (e) => { e.preventDefault(); state.search = String(new FormData(form).get('search') || '').trim(); load(); });
    view.querySelector('#lu-reset').addEventListener('click', () => { state.search = ''; state.page = 1; load(); });
    view.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
    view.querySelectorAll('[data-manage]').forEach((b) => b.addEventListener('click', () => {
      const user = data.items.find((u) => u.user_id === b.dataset.manage);
      if (user) openManageModal(ctx, user, load);
    }));
    view.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
      const user = data.items.find((u) => u.user_id === b.dataset.card);
      if (!user) return;
      ui.openModal({
        title: `Karta poziomu: ${user.display_name || user.username}`,
        wide: true,
        body: html`<img src="/api/leveling/users/${user.user_id}/card.png?t=${Date.now()}" alt="Karta poziomu" style="width:100%;border-radius:14px;border:1px solid var(--border)" /><div class="hint mt-12">Podgląd dokładnie takiej karty, jaką generuje komenda /rank.</div>`,
      });
    }));
  }
  await load();
}
