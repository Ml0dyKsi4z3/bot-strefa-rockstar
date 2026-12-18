import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = ui.loadingBlock().toString();
  let settings;
  try {
    settings = (await ctx.api.get('/settings/leveling')).settings;
    await ctx.refreshMeta({ silent: true });
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const channels = ctx.meta?.channels || [];
  const textChannels = channels.filter((c) => c.sendable);
  const voiceChannels = channels.filter((c) => c.type === 2 || c.type === 13);
  const roles = ctx.meta?.roles || [];
  const categories = [...new Map(channels.filter((c) => c.parentId).map((c) => [c.parentId, c.category || c.parentId])).entries()].map(([id, name]) => ({ id, name }));

  const checkGrid = (name, items, selected, renderLabel = () => ui.html`${ui.icon('hash', 14)}`) => {
    const set = new Set(selected || []);
    if (!items.length) return html`<div class="hint">Brak danych z serwera — odśwież po połączeniu bota.</div>`;
    return html`<div class="checkbox-grid">${items.map((item) => html`<label class="check-item ${set.has(item.id) ? 'checked' : ''}"><input type="checkbox" name="${name}" value="${item.id}" ${set.has(item.id) ? ui.raw('checked') : ''} />${renderLabel(item)}<span>${item.name}</span></label>`)}</div>`;
  };
  const toggle = (name, label, desc, checked) => html`
    <div class="toggle-row">
      <div class="toggle-text"><strong>${label}</strong><span>${desc}</span></div>
      <label class="switch"><input type="checkbox" name="${name}" ${checked ? ui.raw('checked') : ''} /><span></span></label>
    </div>`;

  view.innerHTML = html`
    ${ui.pageHead('Ustawienia XP', 'Konfiguracja zdobywania XP za wiadomości i kanały głosowe, wykluczeń, ogłaszania awansów, powiadomień prywatnych i rang Discord. Zmiany działają bez restartu bota.', html`<a class="btn btn-secondary" href="#/level-ranks">${ui.icon('award', 15)} Progi i nazwy rang</a><a class="btn btn-secondary" href="#/leveling">${ui.icon('dashboard', 15)} Dashboard</a>`)}
    <form id="lc-form" novalidate>
      <div class="grid grid-main-side">
        <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
          <div class="card">
            <div class="form-section">
              <div class="form-section-title">XP za wiadomości</div>
              <div class="form-section-desc">Bot losuje XP z przedziału min–max po cooldownie. Boty i webhooki są zawsze ignorowane. Edycja, usunięcie i powtórka nie dają dodatkowego XP.</div>
              ${toggle('xpEnabled', 'Naliczaj XP za wiadomości', 'Wyłączenie zatrzymuje XP z czatu, ale statystyki wiadomości nadal są liczone.', settings.xpEnabled !== false)}
              <div class="form-grid mt-12">
                <div class="field"><label>Minimalne XP</label><input name="xpMin" type="number" min="1" max="1000" value="${settings.xpMin}" /></div>
                <div class="field"><label>Maksymalne XP</label><input name="xpMax" type="number" min="1" max="1000" value="${settings.xpMax}" /></div>
                <div class="field"><label>Cooldown (sekundy)</label><input name="cooldownSeconds" type="number" min="0" max="3600" value="${settings.cooldownSeconds}" /></div>
                <div class="field"><label>Min. długość wiadomości (znaki)</label><input name="antiSpamMinLength" type="number" min="1" max="50" value="${settings.antiSpamMinLength ?? 4}" /><span class="hint">Krótsze wiadomości nie dają XP.</span></div>
                <div class="field"><label>Okno powtórek (sekundy)</label><input name="antiSpamDuplicateWindowSeconds" type="number" min="0" max="3600" value="${settings.antiSpamDuplicateWindowSeconds ?? 30}" /><span class="hint">0 = wyłączone.</span></div>
                <div class="field"><label>Dozwolone powtórki treści</label><input name="antiSpamMaxDuplicates" type="number" min="0" max="20" value="${settings.antiSpamMaxDuplicates ?? 1}" /><span class="hint">Ile razy ta sama treść może dać XP w oknie.</span></div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="form-section">
              <div class="form-section-title">XP za kanały głosowe</div>
              <div class="form-section-desc">Czas na VC jest zawsze zapisywany. XP przysługuje co interwał, gdy na kanale jest wymagana liczba prawdziwych użytkowników. Sesje są zapisane w bazie i rozliczane po restarcie.</div>
              ${toggle('voiceEnabled', 'Naliczaj XP za aktywność głosową', 'Wyłączenie zatrzymuje XP za VC, nadal licząc czas.', settings.voiceEnabled !== false)}
              <div class="form-grid mt-12">
                <div class="field"><label>XP za interwał</label><input name="voiceXp" type="number" min="1" max="1000" value="${settings.voiceXp ?? 10}" /></div>
                <div class="field"><label>Interwał (sekundy)</label><input name="voiceIntervalSeconds" type="number" min="10" max="3600" value="${settings.voiceIntervalSeconds ?? 60}" /></div>
                <div class="field"><label>Min. osób na kanale</label><input name="voiceMinUsers" type="number" min="1" max="50" value="${settings.voiceMinUsers ?? 2}" /><span class="hint">Domyślnie 2 — samotne przebywanie nie daje XP.</span></div>
                <div class="field"><label>Kanał AFK</label><span class="hint">Kanał AFK serwera jest zawsze wykluczony z XP za VC.</span></div>
              </div>
              <div class="mt-12">${toggle('voiceIgnoreMuted', 'Nie naliczaj XP przy wyciszonym mikrofonie', 'Dotyczy wyciszenia przez użytkownika lub serwer.', Boolean(settings.voiceIgnoreMuted))}</div>
              <div class="mt-12">${toggle('voiceIgnoreDeafened', 'Nie naliczaj XP przy wyciszonych słuchawkach', 'Dotyczy deaf/selfDeaf.', Boolean(settings.voiceIgnoreDeafened))}</div>
            </div>
          </div>

          <div class="card">
            <div class="form-section">
              <div class="form-section-title">Wykluczenia — wiadomości</div>
              <div class="form-section-desc">Kanały i kategorie, w których wiadomości nie dają XP.</div>
              <div class="field-label mb-8">Kanały</div>
              ${checkGrid('excludedChannels', textChannels, settings.excludedChannels)}
              <div class="field-label mt-12 mb-8">Kategorie</div>
              ${checkGrid('excludedCategories', categories, settings.excludedCategories)}
            </div>
            <div class="form-section">
              <div class="form-section-title">Wykluczenia — kanały głosowe</div>
              <div class="field-label mb-8">Kanały głosowe</div>
              ${checkGrid('voiceExcludedChannels', voiceChannels, settings.voiceExcludedChannels)}
              <div class="field-label mt-12 mb-8">Kategorie kanałów głosowych</div>
              ${checkGrid('voiceExcludedCategories', categories, settings.voiceExcludedCategories)}
            </div>
            <div class="form-section">
              <div class="form-section-title">Role wykluczone z XP</div>
              <div class="form-section-desc">Osoby z którąkolwiek z tych ról nie dostają XP za wiadomości ani VC.</div>
              ${checkGrid('excludedRoles', roles, settings.excludedRoles, (r) => ui.html`<span class="dot" style="background:${r.color || '#8B8E99'}"></span>`)}
            </div>
          </div>

          <div class="card">
            <div class="form-section">
              <div class="form-section-title">Powiadomienia o awansie</div>
              ${toggle('announce', 'Wysyłaj wiadomość o awansie na kanał', 'Jeden komunikat na awans, nawet gdy gracz zdobędzie kilka poziomów naraz.', settings.announce)}
              ${toggle('announceCard', 'Dołączaj kartę poziomu PNG', 'Ta sama stylowa karta co w komendzie /rank.', settings.announceCard !== false)}
              <div class="form-grid mt-12">
                <div class="field"><label>Kanał ogłoszeń awansów</label><select name="announceChannelId">${ui.selectOptions(textChannels.map((c) => ({ value: c.id, label: `#${c.name}` })), settings.announceChannelId || '', { placeholder: 'Kanał, na którym gracz pisze (lub kanał VC)' })}</select></div>
                <div class="field span-2"><label>Szablon wiadomości o awansie</label><textarea name="announceTemplate" rows="3" maxlength="800">${settings.announceTemplate}</textarea><span class="hint">Zmienne: {mention}, {username}, {level}, {rank}, {rankIcon}, {xp}, {nextXp}, {levelsGained}, {server}.</span></div>
              </div>
            </div>
            <div class="form-section">
              <div class="form-section-title">Powiadomienia prywatne (DM)</div>
              ${toggle('dmEnabled', 'Wysyłaj prywatną wiadomość o awansie', 'Gdy gracz ma wyłączone DM, bot pomija wysyłkę.', settings.dmEnabled)}
              <div class="form-grid mt-12">
                <div class="field span-2"><label>Szablon wiadomości prywatnej</label><textarea name="dmTemplate" rows="2" maxlength="800">${settings.dmTemplate}</textarea></div>
              </div>
            </div>
            <div class="form-section">
              <div class="form-section-title">Role Discord za poziomy</div>
              ${toggle('autoAssignRoles', 'Automatycznie nadawaj role Discord za poziomy', 'Role przypisujesz do poziomów w „Poziomy i rangi”.', settings.autoAssignRoles !== false)}
              <div class="mt-12">${toggle('stackRewards', 'Kumuluj rangi (wszystkie osiągnięte)', 'Wyłączone: bot zostawia tylko rolę najwyższego osiągniętego poziomu.', settings.stackRewards !== false)}</div>
            </div>
            <div class="form-section">
              <div class="form-section-title">Eventy XP — ogłoszenia</div>
              ${toggle('eventEndAnnounce', 'Wysyłaj wiadomość po automatycznym zakończeniu eventu', 'Dotyczy eventów z włączoną opcją ogłoszenia końca.', settings.eventEndAnnounce !== false)}
              <div class="form-grid mt-12">
                <div class="field"><label>Domyślny kanał ogłoszeń eventów</label><select name="eventAnnounceChannelId">${ui.selectOptions(textChannels.map((c) => ({ value: c.id, label: `#${c.name}` })), settings.eventAnnounceChannelId || '', { placeholder: 'Brak (użyj kanału eventu / ogłoszeń awansów)' })}</select></div>
              </div>
            </div>
            <div class="form-actions">
              <button type="button" class="btn btn-secondary" id="lc-reload">Przywróć zapisane</button>
              <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz ustawienia XP</button>
            </div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('star', 15)} Jak to działa?</div></div></div>
            <ul class="callout-list">
              <li>XP za wiadomości: losowo min–max, z cooldownem na gracza i ochroną przed spamem.</li>
              <li>XP za VC: co interwał, tylko przy wymaganej liczbie osób i po spełnieniu warunków mute/deaf.</li>
              <li>Event XP mnoży zdobywane XP (jeden aktywny event naraz).</li>
              <li>Progi i nazwy rang edytujesz w zakładce „Poziomy i rangi”.</li>
              <li>Ręczne zmiany XP i reset statystyk trafiają do dziennika aktywności administratorów.</li>
            </ul>
          </div>
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Limity</div></div></div>
            <div class="hint">Maksymalny poziom domyślnie wynosi 30. Możesz rozszerzyć tabelę do 100 poziomów w edytorze progów. XP graczy nigdy nie jest usuwane przy zmianie progów.</div>
            <div class="mt-12"><a class="btn btn-sm btn-secondary" href="#/level-ranks">${ui.icon('award', 14)} Edytuj progi i rangi</a></div>
          </div>
        </div>
      </div>
    </form>`.toString();

  const form = view.querySelector('#lc-form');
  form.querySelectorAll('.check-item input').forEach((cb) => cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)));
  view.querySelector('#lc-reload').addEventListener('click', () => render(view, ctx));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const fd = new FormData(form);
    const num = (name) => Number(fd.get(name));
    const str = (name) => String(fd.get(name) || '').trim();
    const patch = {
      xpEnabled: form.querySelector('[name="xpEnabled"]').checked,
      xpMin: num('xpMin'), xpMax: num('xpMax'), cooldownSeconds: num('cooldownSeconds'),
      antiSpamMinLength: num('antiSpamMinLength'), antiSpamDuplicateWindowSeconds: num('antiSpamDuplicateWindowSeconds'), antiSpamMaxDuplicates: num('antiSpamMaxDuplicates'),
      voiceEnabled: form.querySelector('[name="voiceEnabled"]').checked,
      voiceXp: num('voiceXp'), voiceIntervalSeconds: num('voiceIntervalSeconds'), voiceMinUsers: num('voiceMinUsers'),
      voiceIgnoreMuted: form.querySelector('[name="voiceIgnoreMuted"]').checked,
      voiceIgnoreDeafened: form.querySelector('[name="voiceIgnoreDeafened"]').checked,
      excludedChannels: fd.getAll('excludedChannels').map(String),
      excludedCategories: fd.getAll('excludedCategories').map(String),
      voiceExcludedChannels: fd.getAll('voiceExcludedChannels').map(String),
      voiceExcludedCategories: fd.getAll('voiceExcludedCategories').map(String),
      excludedRoles: fd.getAll('excludedRoles').map(String),
      announce: form.querySelector('[name="announce"]').checked,
      announceCard: form.querySelector('[name="announceCard"]').checked,
      announceChannelId: str('announceChannelId') || null,
      announceTemplate: str('announceTemplate'),
      dmEnabled: form.querySelector('[name="dmEnabled"]').checked,
      dmTemplate: str('dmTemplate'),
      autoAssignRoles: form.querySelector('[name="autoAssignRoles"]').checked,
      stackRewards: form.querySelector('[name="stackRewards"]').checked,
      eventEndAnnounce: form.querySelector('[name="eventEndAnnounce"]').checked,
      eventAnnounceChannelId: str('eventAnnounceChannelId') || null,
    };
    if (!Number.isFinite(patch.xpMin) || !Number.isFinite(patch.xpMax) || patch.xpMin < 1 || patch.xpMax < patch.xpMin) { ui.showFieldError(form, 'Zakres XP za wiadomość musi być poprawny (min ≥ 1, max ≥ min).'); return; }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.patch('/settings/leveling', patch);
      ui.toast('Ustawienia XP zostały zapisane.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });
}
