import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let settings;
  try {
    settings = (await ctx.api.get('/settings/moderation')).settings;
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const roles = ctx.meta?.roles || [];
  const channels = (ctx.meta?.channels || []).filter((c) => c.sendable);

  const roleChecks = (name, selected) => {
    const set = new Set(selected || []);
    if (!roles.length) return html`<div class="hint">Brak listy ról — bot jest offline i panel nie ma zapisanych danych serwera. Odśwież po połączeniu bota.</div>`;
    return html`<div class="checkbox-grid">${roles.map((r) => html`
      <label class="check-item ${set.has(r.id) ? 'checked' : ''}">
        <input type="checkbox" name="${name}" value="${r.id}" ${set.has(r.id) ? ui.raw('checked') : ''} />
        <span class="dot" style="background:${r.color || '#8B8E99'}"></span>
        <span>${r.name}</span>
      </label>`)}</div>`;
  };

  view.innerHTML = html`
    ${ui.pageHead('Ustawienia moderacji', 'Role moderatorów i administratorów, domyślne czasy kar, automatyczne wiadomości i kanał logów moderacji. Uprawnienia są zawsze sprawdzane po stronie bota.')}
    <form id="mod-settings-form" novalidate>
      <div class="grid grid-main-side">
        <div class="card">
          <div class="form-section">
            <div class="form-section-title">Role moderatorów</div>
            <div class="form-section-desc">Osoby z tymi rolami mogą używać komend moderacyjnych bota (warn, timeout, kick, ban, purge, role, notatki). Nie dostają dostępu do panelu WWW tylko z tego tytułu.</div>
            ${roleChecks('modRoles', settings.modRoles)}
          </div>
          <div class="form-section">
            <div class="form-section-title">Role administracyjne</div>
            <div class="form-section-desc">Osoby z tymi rolami mają dostęp do tego panelu WWW oraz pełne uprawnienia moderacyjne w bocie. Właściciel serwera i osoby z uprawnieniem „Zarządzanie serwerem” też mają dostęp.</div>
            ${roleChecks('adminRoles', settings.adminRoles)}
          </div>
          <div class="form-section">
            <div class="form-section-title">Domyślne czasy kar</div>
            <div class="form-section-grid form-grid">
              <div class="field"><label for="ms-timeout">Domyślny timeout (minuty)</label><input id="ms-timeout" name="defaultTimeoutMinutes" type="number" min="1" max="40320" value="${settings.defaultTimeoutMinutes}" /><span class="hint">Podpowiedź w formularzu i komendzie. Maks. 40320 min = 28 dni.</span></div>
              <div class="field"><label for="ms-warn">Wygasanie ostrzeżeń (dni)</label><input id="ms-warn" name="warnExpiryDays" type="number" min="0" max="3650" value="${settings.warnExpiryDays}" /><span class="hint">0 = ostrzeżenia nie wygasają same. Bot zmienia status na „wygasła” po terminie.</span></div>
              <div class="field"><label for="ms-ban-delete">Domyślne usuwanie wiadomości przy banie</label><select id="ms-ban-delete" name="defaultBanDeleteDays">${ui.selectOptions([0, 1, 3, 7].map((d) => ({ value: d, label: d === 0 ? 'Nie usuwaj' : `${d} ${d === 1 ? 'dzień' : 'dni'}` })), settings.defaultBanDeleteDays)}</select></div>
            </div>
          </div>
          <div class="form-section">
            <div class="form-section-title">Automatyczne wiadomości i zapis działań</div>
            <div class="toggle-row">
              <div class="toggle-text"><strong>Wysyłaj DM o karze</strong><span>Bot próbuje wysłać użytkownikowi prywatną wiadomość z rodzajem kary, powodem i czasem. Jeśli DM są zablokowane, akcja nadal się wykonuje, a wynik jest zapisywany w sprawie.</span></div>
              <label class="switch"><input type="checkbox" name="dmOnPunishment" ${settings.dmOnPunishment ? ui.raw('checked') : ''} /><span></span></label>
            </div>
            <div class="toggle-row">
              <div class="toggle-text"><strong>Automatycznie zapisuj wszystkie działania</strong><span>Każda sprawa, kara, uchylenie, zmiana roli i akcja administratora panelu trafia do bazy oraz dziennika administratorów. Tej opcji nie można wyłączyć.</span></div>
              <label class="switch"><input type="checkbox" checked disabled /><span></span></label>
            </div>
          </div>
          <div class="form-section">
            <div class="form-section-title">Kanał logów moderacji</div>
            <div class="form-section-desc">Tutaj trafiają kary, uchylenia i wygaśnięcia. Kanały dla pozostałych kategorii (wiadomości, członkowie, role, zaproszenia, gry, serwer) ustawisz w „Ustawieniach kanałów”.</div>
            <div class="field"><label for="ms-modlog">Kanał Discord</label><select id="ms-modlog" name="modLogChannel">${ui.selectOptions(channels.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` })), settings.logChannels?.moderation || '', { placeholder: 'Wyłączone — logi tylko w panelu' })}</select></div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" id="ms-reload">Przywróć zapisane</button>
            <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz ustawienia</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('shield', 15)} Jak działa hierarchia?</div></div></div>
            <ul class="callout-list">
              <li>Moderator nie może ukarać osoby z równą lub wyższą najwyższą rolą — chyba że jest właścicielem serwera.</li>
              <li>Nikt nie może ukarać właściciela serwera ani samego siebie.</li>
              <li>Bot musi mieć rolę wyżej niż użytkownik i wymagane uprawnienie (np. Ban Members).</li>
              <li>Administrator panelu bez roli w hierarchii nadal nie może ukarać osoby wyżej od siebie.</li>
              <li>Uprawnienia komend są sprawdzane w bocie przy każdym wywołaniu, niezależnie od panelu.</li>
            </ul>
          </div>
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('crown', 15)} Superadministratorzy</div></div></div>
            <div class="hint">Panel loguje się własnym kontem administratora (login i hasło z <code>.env</code>). Konto z listy <code>SUPERADMIN_IDS</code> w <code>.env</code> ma stały dostęp do akcji bota na Discordzie, nawet bez roli na serwerze. Lista jest celowo poza panelem — zmienia się ją tylko na serwerze.</div>
            ${ctx.me.isSuperadmin ? html`<div class="alert alert-info mt-12">${ui.icon('info', 16)}<div>Twoje konto jest superadministratorem.</div></div>` : ''}
          </div>
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('file', 15)} Dziennik administratorów</div></div></div>
            <div class="hint">Każda zmiana w panelu zapisuje się w tabeli audytu (kto, co, kiedy, IP) oraz jako wpis „Działanie administratora panelu” w logach serwerowych.</div>
            <a class="btn btn-sm btn-secondary mt-12" href="#/logs?type=panel_action">${ui.icon('eye', 14)} Zobacz działania panelu</a>
          </div>
        </div>
      </div>
    </form>`.toString();

  const form = view.querySelector('#mod-settings-form');
  form.querySelectorAll('.check-item input').forEach((cb) => cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)));
  view.querySelector('#ms-reload').addEventListener('click', () => render(view, ctx));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const fd = new FormData(form);
    const patch = {
      modRoles: fd.getAll('modRoles').map(String),
      adminRoles: fd.getAll('adminRoles').map(String),
      defaultTimeoutMinutes: Number(fd.get('defaultTimeoutMinutes')),
      warnExpiryDays: Number(fd.get('warnExpiryDays')),
      defaultBanDeleteDays: Number(fd.get('defaultBanDeleteDays')),
      dmOnPunishment: form.querySelector('[name="dmOnPunishment"]').checked,
      logChannels: { moderation: String(fd.get('modLogChannel') || '') || null },
    };
    if (!Number.isFinite(patch.defaultTimeoutMinutes) || patch.defaultTimeoutMinutes < 1 || patch.defaultTimeoutMinutes > 40320) {
      ui.showFieldError(form, 'Domyślny timeout musi wynosić od 1 do 40320 minut.');
      return;
    }
    if (!Number.isFinite(patch.warnExpiryDays) || patch.warnExpiryDays < 0 || patch.warnExpiryDays > 3650) {
      ui.showFieldError(form, 'Wygasanie ostrzeżeń musi wynosić od 0 do 3650 dni.');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.patch('/settings/moderation', patch);
      ui.toast('Ustawienia moderacji zostały zapisane.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });
}
