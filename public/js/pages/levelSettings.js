import { ui } from '../ui.js';

function xpForLevel(level, base, exponent, thresholds) {
  const n = Math.max(0, Math.floor(Number(level) || 0));
  if (n <= 0) return 0;
  if (Array.isArray(thresholds) && thresholds.length >= n) return Math.max(0, Math.round(Number(thresholds[n - 1]) || 0));
  return Math.round(Math.max(1, Number(base) || 100) * n ** Math.max(1, Number(exponent) || 1.5));
}

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let settings;
  try {
    settings = (await ctx.api.get('/settings/leveling')).settings;
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const roles = ctx.meta?.roles || [];
  const channels = (ctx.meta?.channels || []).filter((c) => c.sendable);

  const checkGrid = (name, items, selected, renderLabel) => {
    const set = new Set(selected || []);
    if (!items.length) return html`<div class="hint">Brak danych z serwera — odśwież po połączeniu bota.</div>`;
    return html`<div class="checkbox-grid">${items.map((item) => html`
      <label class="check-item ${set.has(item.id) ? 'checked' : ''}">
        <input type="checkbox" name="${name}" value="${item.id}" ${set.has(item.id) ? ui.raw('checked') : ''} />
        ${renderLabel(item)}
        <span>${item.name}</span>
      </label>`)}</div>`;
  };

  view.innerHTML = html`
    ${ui.pageHead('Ustawienia leveli', 'XP za wiadomości, cooldown, progi poziomów, wykluczenia, ogłaszanie awansów i automatyczne role za poziomy.', html`<a class="btn btn-secondary" href="#/roles">${ui.icon('award', 15)} Rangi i nagrody</a><a class="btn btn-secondary" href="#/bot">${ui.icon('bot', 15)} Moduły bota</a>`)}
    <form id="level-settings-form" novalidate>
      <div class="grid grid-main-side">
        <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
          <div class="card">
            <div class="form-section">
              <div class="form-section-title">Zdobywanie XP za wiadomości</div>
              <div class="form-section-desc">Bot przyznaje losową liczbę XP z zakresu min–max, nie częściej niż raz na ustawiony cooldown. Cooldown jest liczony osobno dla każdego użytkownika.</div>
              <div class="form-grid">
                <div class="field"><label for="ls-min">Minimalne XP za wiadomość</label><input id="ls-min" name="xpMin" type="number" min="1" max="1000" value="${settings.xpMin}" /></div>
                <div class="field"><label for="ls-max">Maksymalne XP za wiadomość</label><input id="ls-max" name="xpMax" type="number" min="1" max="1000" value="${settings.xpMax}" /></div>
                <div class="field"><label for="ls-cooldown">Cooldown (sekundy)</label><input id="ls-cooldown" name="cooldownSeconds" type="number" min="0" max="3600" value="${settings.cooldownSeconds}" /><span class="hint">0 = brak cooldownu. Domyślnie 60 s chroni przed spamem XP.</span></div>
              </div>
            </div>
            <div class="form-section">
              <div class="form-section-title">Progi poziomów</div>
              <div class="form-section-desc">Domyślnie próg poziomu to <code>base × poziom^exponent</code>. Możesz podać własne progi (skumulowane XP wymagane na poziom 1, 2, 3…), po jednym w linii. Własne progi mają pierwszeństwo; dla poziomów spoza listy działa formuła.</div>
              <div class="form-grid">
                <div class="field"><label for="ls-base">Bazowe XP (base)</label><input id="ls-base" name="base" type="number" min="10" max="10000" value="${settings.base}" /></div>
                <div class="field"><label for="ls-exp">Wykładnik (exponent)</label><input id="ls-exp" name="exponent" type="number" min="1" max="3" step="0.05" value="${settings.exponent}" /></div>
                <div class="field span-2"><label for="ls-thresholds">Własne progi XP (opcjonalnie)</label><textarea id="ls-thresholds" name="thresholds" rows="4" placeholder="np. 100&#10;300&#10;600&#10;1000">${(settings.thresholds || []).join('\n')}</textarea><span class="hint">Liczby muszą być coraz większe. Maksymalnie 200 progów. Puste pole = formuła base/exponent.</span></div>
              </div>
              <div class="mt-12">
                <div class="field-label mb-8">Podgląd progów</div>
                <div class="table-wrap"><table class="table table-sm"><thead><tr><th>Poziom</th><th>XP wymagane łącznie</th><th>Różnica od poprzedniego</th></tr></thead><tbody id="threshold-preview"></tbody></table></div>
              </div>
            </div>
            <div class="form-section">
              <div class="form-section-title">Ogłaszanie nowego poziomu</div>
              <div class="toggle-row">
                <div class="toggle-text"><strong>Wysyłaj wiadomość o awansie</strong><span>Bot publikuje gratulacje na kanale ogłoszeń lub na kanale, na którym użytkownik napisał wiadomość.</span></div>
                <label class="switch"><input type="checkbox" id="ls-announce" name="announce" ${settings.announce ? ui.raw('checked') : ''} /><span></span></label>
              </div>
              <div class="form-grid mt-12">
                <div class="field"><label for="ls-announce-channel">Kanał ogłoszeń</label><select id="ls-announce-channel" name="announceChannelId">${ui.selectOptions(channels.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` })), settings.announceChannelId || '', { placeholder: 'Bieżący kanał wiadomości' })}</select></div>
                <div class="field span-2"><label for="ls-template">Szablon wiadomości o awansie</label><textarea id="ls-template" name="announceTemplate" rows="3" maxlength="800">${settings.announceTemplate}</textarea><span class="hint">Zmienne: <code>{mention}</code>, <code>{username}</code>, <code>{level}</code>, <code>{xp}</code>, <code>{nextXp}</code>, <code>{server}</code>.</span></div>
              </div>
            </div>
            <div class="form-section">
              <div class="form-section-title">Automatyczne role za poziomy</div>
              <div class="toggle-row">
                <div class="toggle-text"><strong>Nakładaj rangi (stack)</strong><span>Włączone: gracz dostaje role wszystkich osiągniętych rang. Wyłączone: bot zostawia tylko rolę najwyższej osiągniętej rangi i zdejmuje poprzednie. Same rangi, progi i role ustawiasz w „Zarządzaniu rolami”.</span></div>
                <label class="switch"><input type="checkbox" name="stackRewards" ${settings.stackRewards ? ui.raw('checked') : ''} /><span></span></label>
              </div>
              <div class="mt-12"><a class="btn btn-secondary btn-sm" href="#/roles">${ui.icon('award', 14)} Przejdź do rang i presetów</a></div>
            </div>
          </div>
          <div class="card">
            <div class="form-section">
              <div class="form-section-title">Kanały wykluczone z naliczania XP</div>
              <div class="form-section-desc">Wiadomości w tych kanałach nie dają XP. Nadal mogą być liczone w statystykach aktywności.</div>
              ${checkGrid('excludedChannels', channels, settings.excludedChannels, () => ui.html`${ui.icon('hash', 14)}`)}
            </div>
            <div class="form-section">
              <div class="form-section-title">Role wykluczone z naliczania XP</div>
              <div class="form-section-desc">Osoby z którąkolwiek z tych ról nie dostają XP za wiadomości (np. boty pomocnicze, testerzy, administracja).</div>
              ${checkGrid('excludedRoles', roles, settings.excludedRoles, (r) => ui.html`<span class="dot" style="background:${r.color || '#8B8E99'}"></span>`)}
            </div>
            <div class="form-actions">
              <button type="button" class="btn btn-secondary" id="ls-reload">Przywróć zapisane</button>
              <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz ustawienia leveli</button>
            </div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('star', 15)} Jak liczy się poziom?</div></div></div>
            <div class="hint">Poziom wynika z całkowitego XP. Przykładowo przy base 100 i wykładniku 1,5 poziom 1 wymaga 100 XP, poziom 2 — 283 XP, a poziom 5 — 1118 XP. Każda zmiana XP (także ręczna w panelu) od razu przelicza poziom.</div>
            <div class="divider"></div>
            <div class="hint">Gracz może dostać XP tylko wtedy, gdy moduł „Poziomy i XP” jest włączony w konfiguracji bota. Moduł „Statystyki aktywności” odpowiada za liczenie wiadomości i wykresy.</div>
            <div class="mt-12"><a class="btn btn-sm btn-secondary" href="#/bot">${ui.icon('bot', 14)} Moduły bota</a></div>
          </div>
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Limity i zachowanie</div></div></div>
            <ul class="callout-list">
              <li>XP nie jest naliczane za wiadomości botów ani w wiadomościach prywatnych.</li>
              <li>Cooldown działa w pamięci bota — restart może go wyzerować pojedynczym graczom.</li>
              <li>Ręczne dodanie/usunięcie XP zapisuje wpis w historii XP z nazwą administratora.</li>
              <li>Role za poziomy bot nada tylko wtedy, gdy ma rolę wyżej niż rola rangi.</li>
            </ul>
          </div>
        </div>
      </div>
    </form>`.toString();

  const form = view.querySelector('#level-settings-form');
  const previewEl = view.querySelector('#threshold-preview');
  const parseThresholds = () => String(form.querySelector('#ls-thresholds').value || '').split(/[\s,;]+/).map((v) => Number(v)).filter((n) => Number.isFinite(n));

  function updatePreview() {
    const base = Number(form.querySelector('#ls-base').value) || 100;
    const exponent = Number(form.querySelector('#ls-exp').value) || 1.5;
    const thresholds = parseThresholds();
    const rows = [];
    let prev = 0;
    for (let level = 1; level <= 10; level += 1) {
      const xp = xpForLevel(level, base, exponent, thresholds);
      const source = thresholds.length >= level ? 'własny próg' : 'formuła';
      rows.push(html`<tr><td><strong>${level}</strong></td><td><strong>${ui.fmtNumber(xp)} XP</strong> <span class="muted" style="font-size:11px">(${source})</span></td><td>+${ui.fmtNumber(Math.max(0, xp - prev))} XP</td></tr>`);
      prev = xp;
    }
    previewEl.innerHTML = rows.join('');
  }
  ['#ls-base', '#ls-exp', '#ls-thresholds'].forEach((sel) => form.querySelector(sel).addEventListener('input', updatePreview));
  updatePreview();

  form.querySelectorAll('.check-item input').forEach((cb) => cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)));
  view.querySelector('#ls-reload').addEventListener('click', () => render(view, ctx));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const fd = new FormData(form);
    const rawThresholds = String(fd.get('thresholds') || '').trim();
    const thresholds = rawThresholds ? rawThresholds.split(/[\s,;]+/).filter(Boolean).map(Number) : [];
    if (thresholds.some((n) => !Number.isFinite(n) || n < 0)) {
      ui.showFieldError(form, 'Progi XP muszą być liczbami nieujemnymi.');
      return;
    }
    for (let i = 1; i < thresholds.length; i += 1) {
      if (thresholds[i] <= thresholds[i - 1]) {
        ui.showFieldError(form, 'Progi XP muszą być coraz większe (każdy kolejny większy od poprzedniego).');
        return;
      }
    }
    const patch = {
      xpMin: Number(fd.get('xpMin')),
      xpMax: Number(fd.get('xpMax')),
      cooldownSeconds: Number(fd.get('cooldownSeconds')),
      base: Number(fd.get('base')),
      exponent: Number(fd.get('exponent')),
      thresholds,
      announce: form.querySelector('#ls-announce').checked,
      announceChannelId: String(fd.get('announceChannelId') || '') || null,
      announceTemplate: String(fd.get('announceTemplate') || ''),
      stackRewards: form.querySelector('[name="stackRewards"]').checked,
      excludedChannels: fd.getAll('excludedChannels').map(String),
      excludedRoles: fd.getAll('excludedRoles').map(String),
    };
    if (!Number.isFinite(patch.exponent) || patch.exponent < 1 || patch.exponent > 3) {
      ui.showFieldError(form, 'Wykładnik musi wynosić od 1 do 3.');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.patch('/settings/leveling', patch);
      ui.toast('Ustawienia leveli zostały zapisane.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });
}
