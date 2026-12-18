import { ui } from './ui.js';

export function openXpModal(ctx, user, { onChange = null } = {}) {
  const { html } = ui;
  const userId = user.user_id || user.id;
  const name = user.display_name || user.displayName || user.username || userId;
  const body = html`
    <div class="card card-flat mb-16">
      <div class="level-hero">
        <div class="level-ring"><strong>${user.level ?? 0}</strong><span>poziom</span></div>
        <div><div style="font-weight:700;font-size:15px">${name}</div><div class="muted" style="font-size:12.5px;margin-top:3px">${ui.fmtNumber(user.xp ?? 0)} XP • ID ${userId}</div></div>
      </div>
    </div>
    <form id="xp-form" class="form-section" novalidate>
      <div class="form-section-title">Dodaj, odejmij lub ustaw XP</div>
      <div class="form-section-desc">Operacja od razu przelicza poziom i zapisuje wpis w historii XP. Jeśli bot jest online, rangi Discord zostaną zaktualizowane.</div>
      <div class="form-grid">
        <div class="field"><label for="xpm-mode">Operacja</label><select id="xpm-mode" name="mode"><option value="add">Dodaj XP</option><option value="subtract">Odejmij XP</option><option value="set">Ustaw dokładne XP</option></select></div>
        <div class="field"><label for="xpm-amount">Ilość XP <span class="req">*</span></label><input id="xpm-amount" name="amount" type="number" min="0" step="1" placeholder="np. 250" required /></div>
        <div class="field span-2"><label for="xpm-reason">Powód (opcjonalnie)</label><input id="xpm-reason" name="reason" type="text" maxlength="200" placeholder="Np. nagroda za wydarzenie" /></div>
      </div>
      <div class="modal-actions"><button type="submit" class="btn btn-primary">${ui.icon('save', 15)} Zapisz XP</button></div>
    </form>
    <form id="level-form" class="form-section" novalidate>
      <div class="form-section-title">Ustaw poziom użytkownika</div>
      <div class="form-section-desc">Poziom zostanie ustawiony przez przypisanie minimalnego XP dla wybranego poziomu (zgodnie z aktualnymi progami).</div>
      <div class="form-grid">
        <div class="field"><label for="lv-level">Nowy poziom <span class="req">*</span></label><input id="lv-level" name="level" type="number" min="0" max="10000" step="1" placeholder="np. 10" required /></div>
        <div class="field"><label for="lv-reason">Powód (opcjonalnie)</label><input id="lv-reason" name="reason" type="text" maxlength="200" placeholder="Np. korekta po migracji" /></div>
      </div>
      <div class="modal-actions"><button type="submit" class="btn btn-secondary">${ui.icon('star', 15)} Ustaw poziom</button></div>
    </form>`;

  ui.openModal({
    title: `Zarządzaj XP — ${name}`,
    body,
    wide: true,
    onMount(bodyEl, close) {
      const xpForm = bodyEl.querySelector('#xp-form');
      xpForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.clearFieldError(xpForm);
        const fd = new FormData(xpForm);
        const amountRaw = String(fd.get('amount') ?? '').trim();
        if (amountRaw === '' || !Number.isFinite(Number(amountRaw)) || Number(amountRaw) < 0) {
          ui.showFieldError(xpForm, 'Podaj poprawną liczbę XP (0 lub więcej).');
          return;
        }
        const btn = xpForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const result = await ctx.api.post(`/levels/users/${userId}/xp`, {
            mode: String(fd.get('mode') || 'add'),
            amount: Number(amountRaw),
            reason: String(fd.get('reason') || '').trim(),
          });
          ui.toast(`XP zaktualizowane: ${ui.fmtNumber(result.before.xp)} → ${ui.fmtNumber(result.xp)} XP (poziom ${result.level}).`, 'success');
          if (result.warning) ui.toast(result.warning, 'warning', 6000);
          if (onChange) await onChange();
          close();
        } catch (error) {
          ui.showFieldError(xpForm, error.message);
          btn.disabled = false;
        }
      });

      const levelForm = bodyEl.querySelector('#level-form');
      levelForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.clearFieldError(levelForm);
        const fd = new FormData(levelForm);
        const levelRaw = String(fd.get('level') ?? '').trim();
        if (levelRaw === '' || !Number.isFinite(Number(levelRaw)) || Number(levelRaw) < 0) {
          ui.showFieldError(levelForm, 'Podaj poprawny poziom (0 lub więcej).');
          return;
        }
        const btn = levelForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const result = await ctx.api.post(`/levels/users/${userId}/level`, {
            level: Number(levelRaw),
            reason: String(fd.get('reason') || '').trim(),
          });
          ui.toast(`Ustawiono poziom ${result.level} (${ui.fmtNumber(result.xp)} XP).`, 'success');
          if (result.warning) ui.toast(result.warning, 'warning', 6000);
          if (onChange) await onChange();
          close();
        } catch (error) {
          ui.showFieldError(levelForm, error.message);
          btn.disabled = false;
        }
      });
    },
  });
}
