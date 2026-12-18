import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = (await ctx.api.get('/ranks'));
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const roles = data.roles || [];
  const assignableRoles = roles.filter((r) => r.assignable);
  const roleOptions = roles.map((r) => ({ value: r.id, label: `${r.name}${r.assignable ? '' : ' (poza zasięgiem bota)'}` }));

  const rankForm = (rank = null) => html`
    <div class="form-grid">
      <div class="field"><label>Nazwa rangi</label><input name="name" type="text" maxlength="80" value="${rank?.name || ''}" placeholder="Np. Californiaż" /></div>
      <div class="field"><label>Próg XP</label><input name="xp_required" type="number" min="1" max="1000000000" value="${rank?.xp_required ?? 100}" /></div>
      <div class="field"><label>Kolor</label><div class="color-field"><input name="color" type="color" value="${rank?.color || '#F5B642'}" /><input name="color_hex" type="text" maxlength="7" value="${rank?.color || '#F5B642'}" /></div></div>
      <div class="field"><label>Kolejność</label><input name="sort_order" type="number" min="0" max="9999" value="${rank?.sort_order ?? 0}" /></div>
      <div class="field span-2"><label>Rola Discord</label><select name="role_id">${ui.selectOptions(roleOptions, rank?.role_id || '', { placeholder: 'Brak — tylko ranga w systemie XP' })}</select></div>
      <div class="field span-2"><label>Opis</label><textarea name="description" rows="2" maxlength="300" placeholder="Krótki opis rangi widoczny w panelu.">${rank?.description || ''}</textarea></div>
    </div>`;

  view.innerHTML = html`
    ${ui.pageHead('Zarządzanie rolami', 'Rangi za poziomy XP, presety inspirowane sceną California Records i White’a 2115 oraz synchronizacja ról z Discordem. Presety są edytowalne — możesz też tworzyć własne rangi.', html`
      <button type="button" class="btn btn-secondary" id="rk-sync">${ui.icon('refresh', 15)} Synchronizuj role z Discordem</button>
      <button type="button" class="btn btn-primary" id="rk-add">${ui.icon('plus', 16)} Dodaj rangę</button>`)}
    <div class="grid grid-main-side mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Rangi w systemie XP</div><div class="card-subtitle">${data.ranks.length} rang • tryb nagród: <strong>${data.stackRewards ? 'wszystkie osiągnięte rangi (stack)' : 'tylko najwyższa ranga'}</strong>. Zmień w <a class="btn-link" href="#/level-settings">ustawieniach leveli</a>.</div></div></div>
        ${data.ranks.length
          ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Ranga</th><th>Próg XP</th><th>Poziom</th><th>Rola Discord</th><th>Kolejność</th><th></th></tr></thead><tbody>
              ${data.ranks.map((r) => html`
                <tr>
                  <td><div class="rank-cell"><span class="dot" style="background:${r.color}"></span><div><strong>${r.name}</strong>${r.description ? html`<span class="cell-sub">${r.description}</span>` : ''}</div></div></td>
                  <td class="nowrap"><strong>${ui.fmtNumber(r.xp_required)} XP</strong></td>
                  <td><span class="level-pill">${r.xpLevel}</span></td>
                  <td>${r.role ? html`<span class="chip"><span class="dot" style="background:${r.role.color || '#8B8E99'}"></span>${r.role.name}</span>` : html`<span class="badge badge-muted">brak roli</span>`}</td>
                  <td>${r.sort_order}</td>
                  <td><div class="table-actions"><button type="button" class="btn btn-sm btn-secondary" data-edit-rank="${r.id}">${ui.icon('edit', 14)} Edytuj</button><button type="button" class="btn btn-sm btn-ghost" data-del-rank="${r.id}" title="Usuń rangę">${ui.icon('trash', 14)}</button></div></td>
                </tr>`)}
            </tbody></table></div>`
          : ui.emptyState('Nie masz jeszcze żadnych rang. Zastosuj preset po prawej albo dodaj własną rangę.', { iconName: 'award' })}
      </div>
      <div class="card card-flat">
        <div class="card-header"><div><div class="card-title">${ui.icon('star', 15)} Progi poziomów</div></div></div>
        <div class="kv">
          ${(data.xpForLevel || []).map((x) => html`<dt>Poziom ${x.level}</dt><dd>${ui.fmtNumber(x.xp)} XP</dd>`)}
        </div>
        <div class="hint mt-12">Formuła: base ${data.formula.base} × poziom^${data.formula.exponent}${data.formula.thresholds?.length ? ` • własne progi: ${data.formula.thresholds.length}` : ''}. Rangi dostają role, gdy gracz osiągnie próg XP.</div>
      </div>
    </div>

    <div class="card mb-16">
      <div class="card-header"><div><div class="card-title">Presety rang</div><div class="card-subtitle">Nazwy inspirowane White 2115, California Records, Palarem, VVSimonem i społecznością. Presety opierają się na publicznie potwierdzonych faktach (album ROCKST4R, wytwórnia California Records, single „California Love”, rodzinny Milanówek). Nie oznaczają oficjalnej współpracy ani przynależności artystów do serwera.</div></div></div>
      <div class="preset-grid">
        ${data.presets.map((p) => html`
          <div class="preset-card">
            <div class="preset-head"><div><strong>${p.name}</strong><span class="badge badge-muted">${p.ranks.length} rang</span></div><span class="preset-insp">${p.inspiration || ''}</span></div>
            <p class="preset-desc">${p.description}</p>
            <div class="preset-ranks">${p.ranks.map((r) => html`<span class="rank-chip"><span class="dot" style="background:${r.color}"></span>${r.name} <em>${ui.fmtNumber(r.xp_required)} XP</em></span>`)}</div>
            <div class="preset-actions">
              <button type="button" class="btn btn-sm btn-secondary" data-apply-preset="${p.id}">Zastosuj preset</button>
            </div>
          </div>`)}
      </div>
      <div class="alert alert-warning mt-12">${ui.icon('alert', 16)}<div>Zastosowanie presetu <strong>zastępuje wszystkie obecne rangi</strong> w systemie XP. Role Discord nie są usuwane. Możesz potem edytować nazwy, progi i kolory lub dodać własne rangi.</div></div>
    </div>

    <div class="card">
      <div class="card-header"><div><div class="card-title">Role Discord na serwerze</div><div class="card-subtitle">Lista ról z bota. Rangi można powiązać tylko z rolami, które bot może nadać (poniżej jego najwyższej roli).</div></div></div>
      ${roles.length
        ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Rola</th><th>ID</th><th>Kolor</th><th>Zarządzanie przez bota</th></tr></thead><tbody>
            ${roles.map((r) => html`<tr><td><span class="dot" style="background:${r.color || '#8B8E99'}"></span> <strong>${r.name}</strong>${r.managed ? html` <span class="badge badge-muted">integracja</span>` : ''}</td><td class="mono">${r.id}</td><td><span class="mono">${r.color || '—'}</span></td><td>${r.assignable ? ui.badge('Tak', 'badge-success') : ui.badge('Nie', 'badge-muted')}</td></tr>`)}
          </tbody></table></div>`
        : html`<div class="hint">Brak listy ról — bot jest offline i panel nie ma zapisanej kopii.</div>`}
    </div>`.toString();

  function openRankModal(rank = null) {
    const modal = ui.modal({
      title: rank ? `Edytuj rangę „${rank.name}”` : 'Nowa ranga',
      body: html`<form id="rank-form" novalidate>${rankForm(rank)}</form>`,
      footer: html`<button type="button" class="btn btn-secondary" data-close>Anuluj</button><button type="submit" form="rank-form" class="btn btn-primary">${ui.icon('save', 15)} ${rank ? 'Zapisz zmiany' : 'Dodaj rangę'}</button>`,
    });
    const form = modal.el.querySelector('#rank-form');
    const color = form.querySelector('[name="color"]');
    const hex = form.querySelector('[name="color_hex"]');
    color.addEventListener('input', () => { hex.value = color.value.toUpperCase(); });
    hex.addEventListener('input', () => { if (/^#[0-9a-fA-F]{6}$/.test(hex.value.trim())) color.value = hex.value.trim(); });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.clearFieldError(form);
      const fd = new FormData(form);
      const payload = {
        name: String(fd.get('name') || '').trim(),
        xp_required: Number(fd.get('xp_required')),
        color: String(fd.get('color_hex') || '').trim(),
        sort_order: Number(fd.get('sort_order') || 0),
        role_id: String(fd.get('role_id') || '') || null,
        description: String(fd.get('description') || '').trim(),
      };
      if (!payload.name) return ui.showFieldError(form, 'Podaj nazwę rangi.');
      if (!/^#[0-9a-fA-F]{6}$/.test(payload.color)) return ui.showFieldError(form, 'Kolor musi mieć format #RRGGBB.');
      if (!Number.isFinite(payload.xp_required) || payload.xp_required < 1) return ui.showFieldError(form, 'Próg XP musi być liczbą większą od zera.');
      const btn = modal.el.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        if (rank) await ctx.api.patch(`/ranks/${rank.id}`, payload);
        else await ctx.api.post('/ranks', payload);
        modal.close();
        ui.toast(rank ? 'Ranga została zaktualizowana.' : 'Ranga została dodana.', 'success');
        await render(view, ctx);
      } catch (error) {
        ui.showFieldError(form, error.message);
        btn.disabled = false;
      }
    });
  }

  view.querySelector('#rk-add').addEventListener('click', () => openRankModal(null));
  view.querySelectorAll('[data-edit-rank]').forEach((btn) => btn.addEventListener('click', () => {
    const rank = data.ranks.find((r) => r.id === Number(btn.dataset.editRank));
    if (rank) openRankModal(rank);
  }));
  view.querySelectorAll('[data-del-rank]').forEach((btn) => btn.addEventListener('click', async () => {
    const rank = data.ranks.find((r) => r.id === Number(btn.dataset.delRank));
    if (!rank) return;
    if (!window.confirm(`Usunąć rangę „${rank.name}” z systemu XP? Rola na Discordzie pozostanie.`)) return;
    btn.disabled = true;
    try {
      await ctx.api.del(`/ranks/${rank.id}`);
      ui.toast(`Usunięto rangę „${rank.name}”.`, 'success');
      await render(view, ctx);
    } catch (error) {
      ui.toast(error.message, 'error');
      btn.disabled = false;
    }
  }));

  view.querySelectorAll('[data-apply-preset]').forEach((btn) => btn.addEventListener('click', () => {
    const preset = data.presets.find((p) => p.id === btn.dataset.applyPreset);
    if (!preset) return;
    const modal = ui.modal({
      title: `Zastosuj preset „${preset.name}”`,
      body: html`
        <p>Preset zawiera <strong>${preset.ranks.length} rang</strong> i zastąpi obecne rangi (${data.ranks.length}). Role Discord nie zostaną usunięte.</p>
        <div class="preset-ranks mb-12">${preset.ranks.map((r) => html`<span class="rank-chip"><span class="dot" style="background:${r.color}"></span>${r.name} <em>${ui.fmtNumber(r.xp_required)} XP</em></span>`)}</div>
        <label class="check-item"><input type="checkbox" id="preset-create-roles" /><span>Utwórz od razu nowe role Discord dla rang (wymaga uprawnienia „Zarządzanie rolami” bota)</span></label>
        <div class="hint mt-8">Bez tej opcji rangi zostaną zapisane bez powiązanych ról. Później możesz użyć „Synchronizuj role z Discordem”, aby je utworzyć.</div>`,
      footer: html`<button type="button" class="btn btn-secondary" data-close>Anuluj</button><button type="button" class="btn btn-primary" id="preset-confirm">${ui.icon('check', 15)} Zastosuj preset</button>`,
    });
    modal.el.querySelector('#preset-confirm').addEventListener('click', async (event) => {
      const confirmBtn = event.currentTarget;
      confirmBtn.disabled = true;
      try {
        const res = await ctx.api.post('/ranks/apply-preset', {
          presetId: preset.id,
          createDiscordRoles: modal.el.querySelector('#preset-create-roles').checked,
        });
        modal.close();
        const created = res.createdRoles?.length || 0;
        const errors = res.errors?.length || 0;
        ui.toast(`Zastosowano preset „${preset.name}” (${res.ranks?.length || preset.ranks.length} rang)${created ? `, utworzono ${created} ról Discord` : ''}${errors ? `, błędy: ${errors}` : ''}.`, errors ? 'warning' : 'success');
        await render(view, ctx);
      } catch (error) {
        ui.toast(error.message, 'error');
        confirmBtn.disabled = false;
      }
    });
  }));

  view.querySelector('#rk-sync').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.innerHTML = html`<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> Synchronizuję…`.toString();
    try {
      const res = await ctx.api.post('/ranks/sync', { createMissing: true });
      const parts = [];
      if (res.created?.length) parts.push(`utworzono: ${res.created.length}`);
      if (res.updated?.length) parts.push(`zaktualizowano: ${res.updated.length}`);
      if (res.errors?.length) parts.push(`błędy: ${res.errors.length}`);
      ui.toast(`Synchronizacja zakończona${parts.length ? ` (${parts.join(', ')})` : ' — nic do zmiany'}.`, res.errors?.length ? 'warning' : 'success');
      if (res.errors?.length) ui.toast(res.errors.slice(0, 3).join(' • '), 'error');
      await render(view, ctx);
    } catch (error) {
      ui.toast(error.message, 'error');
      btn.disabled = false;
      btn.innerHTML = old;
    }
  });
  void assignableRoles;
}
