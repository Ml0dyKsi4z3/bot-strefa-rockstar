import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = ui.loadingBlock().toString();
  await ctx.refreshMeta({ silent: true });
  const roles = ctx.meta?.roles || [];
  let data;
  try {
    data = await ctx.api.get('/leveling/ranks');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const canManage = ctx.can('levels.manage');
  let ranks = data.ranks || [];

  function rowsHtml() {
    return ui.raw(ranks.map((r, i) => {
      const prev = i > 0 ? ranks[i - 1].xpRequired : 0;
      const delta = r.xpRequired - prev;
      return html`<tr data-level="${r.level}">
        <td><strong>${r.level}</strong></td>
        <td><input class="input-sm rk-xp" type="number" min="0" step="1" value="${r.xpRequired}" ${canManage ? '' : ui.raw('disabled')} aria-label="XP poziomu ${r.level}" /></td>
        <td class="rk-delta nowrap">${r.level === 1 ? '—' : `+${ui.fmtNumber(delta)} XP`}</td>
        <td><input class="input-sm rk-name" type="text" maxlength="60" value="${r.name}" ${canManage ? '' : ui.raw('disabled')} aria-label="Nazwa rangi ${r.level}" /></td>
        <td><input class="input-sm rk-icon" type="text" maxlength="16" value="${r.icon}" style="width:64px" ${canManage ? '' : ui.raw('disabled')} aria-label="Ikona ${r.level}" /></td>
        <td><input class="input-sm rk-color" type="color" value="${r.color}" ${canManage ? '' : ui.raw('disabled')} aria-label="Kolor ${r.level}" /><span class="rk-color-hex muted">${r.color}</span></td>
        <td><select class="input-sm rk-role" ${canManage ? '' : ui.raw('disabled')} aria-label="Rola Discord ${r.level}">${ui.selectOptions(roles.map((x) => ({ value: x.id, label: `@${x.name}${x.assignable ? '' : ' (brak uprawnień bota)'}` })), r.roleId || '', { placeholder: 'Brak roli' })}</select></td>
        <td><span class="badge" style="background:${r.color}22;color:${r.color};border-color:${r.color}55">${r.icon} ${r.name}</span></td>
      </tr>`;
    }).join(''));
  }

  view.innerHTML = html`
    ${ui.pageHead('Poziomy i rangi', 'Edytuj 30 poziomów: łączny próg XP, nazwę rangi, kolor, ikonę i opcjonalną rolę Discord. XP graczy nie jest resetowane.', html`
      <button type="button" class="btn btn-secondary" id="rk-reset" ${canManage ? '' : ui.raw('disabled')}>${ui.icon('refresh', 15)} Przywróć domyślne</button>
      <button type="button" class="btn btn-primary" id="rk-save" ${canManage ? '' : ui.raw('disabled')}>${ui.icon('save', 15)} Zapisz zmiany</button>`)}
    <div class="alert alert-warning mb-16">${ui.icon('alert', 18)}<div><strong>Zmiana progów nie usuwa XP.</strong> Po zapisie poziomy graczy zostaną przeliczone według nowej tabeli. Poziom 1 musi mieć 0 XP, każdy kolejny próg musi być większy od poprzedniego.</div></div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Tabela poziomów (1–${ranks.length})</div><div class="card-subtitle">Możesz edytować wiele wierszy naraz i zapisać całość jednym przyciskiem.</div></div></div>
      <div class="table-wrap">
        <table class="table table-sm rank-table">
          <thead><tr><th>Poziom</th><th>Łączny XP</th><th>Różnica</th><th>Nazwa rangi</th><th>Ikona</th><th>Kolor</th><th>Rola Discord</th><th>Podgląd</th></tr></thead>
          <tbody id="rk-body">${rowsHtml()}</tbody>
        </table>
      </div>
    </div>`.toString();

  const body = view.querySelector('#rk-body');
  function refreshPreview() {
    ranks.forEach((r) => {
      const tr = body.querySelector(`tr[data-level="${r.level}"]`);
      if (!tr) return;
      const color = tr.querySelector('.rk-color').value;
      const icon = tr.querySelector('.rk-icon').value || '⭐';
      const name = tr.querySelector('.rk-name').value || `Poziom ${r.level}`;
      tr.querySelector('.rk-color-hex').textContent = color.toUpperCase();
      const badge = tr.querySelector('td:last-child .badge');
      badge.textContent = `${icon} ${name}`;
      badge.style.background = `${color}22`;
      badge.style.color = color;
      badge.style.borderColor = `${color}55`;
    });
  }
  function refreshDeltas() {
    ranks.forEach((r, i) => {
      const tr = body.querySelector(`tr[data-level="${r.level}"]`);
      if (!tr) return;
      const xp = Math.round(Number(tr.querySelector('.rk-xp').value) || 0);
      const prev = i > 0 ? Math.round(Number(body.querySelector(`tr[data-level="${ranks[i - 1].level}"] .rk-xp`)?.value) || 0) : 0;
      tr.querySelector('.rk-delta').textContent = i === 0 ? '—' : `+${ui.fmtNumber(Math.max(0, xp - prev))} XP`;
    });
  }
  body.addEventListener('input', () => { refreshPreview(); refreshDeltas(); });

  view.querySelector('#rk-save')?.addEventListener('click', async () => {
    const levels = ranks.map((r) => {
      const tr = body.querySelector(`tr[data-level="${r.level}"]`);
      return {
        level: r.level,
        xpRequired: Math.round(Number(tr.querySelector('.rk-xp').value)),
        name: tr.querySelector('.rk-name').value.trim(),
        icon: tr.querySelector('.rk-icon').value.trim(),
        color: tr.querySelector('.rk-color').value,
        roleId: tr.querySelector('.rk-role').value || null,
      };
    });
    for (let i = 0; i < levels.length; i += 1) {
      if (i === 0 && levels[i].xpRequired !== 0) { ui.toast('Poziom 1 musi zaczynać się od 0 XP.', 'error'); return; }
      if (i > 0 && levels[i].xpRequired <= levels[i - 1].xpRequired) { ui.toast(`Poziom ${i + 1}: próg musi być większy od poziomu ${i}.`, 'error'); return; }
    }
    const ok = await ui.confirmDialog({ title: 'Zapisz progi i rangi', message: 'Zapisać zmiany? Poziomy graczy zostaną przeliczone według nowych progów, a ich XP pozostanie bez zmian.', confirmText: 'Zapisz', danger: false });
    if (!ok) return;
    const btn = view.querySelector('#rk-save');
    btn.disabled = true;
    try {
      await ctx.api.put('/leveling/ranks', { levels });
    } catch (error) {
      ui.toast(error.message, 'error', 7000);
      btn.disabled = false;
      return;
    }
    ui.toast('Zapisano tabelę poziomów.', 'success');
    await render(view, ctx);
  });

  view.querySelector('#rk-reset')?.addEventListener('click', async () => {
    const ok = await ui.confirmDialog({ title: 'Przywróć domyślne', message: 'Przywrócić domyślne 30 poziomów, nazwy rang, kolory i progi? Przypisane role Discord zostaną zachowane. XP graczy nie zostanie usunięte.', confirmText: 'Przywróć domyślne' });
    if (!ok) return;
    try {
      await ctx.api.post('/leveling/ranks/reset', {});
      ui.toast('Przywrócono domyślne ustawienia poziomów.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.toast(error.message, 'error');
    }
  });
}
