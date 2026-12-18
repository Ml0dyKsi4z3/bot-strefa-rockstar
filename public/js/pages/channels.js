import { ui } from '../ui.js';

const LOG_CATS = [
  { key: 'moderation', name: 'Moderacja', desc: 'Kary, uchylenia, wygaśnięcia, akcje z panelu moderacyjnego.' },
  { key: 'messages', name: 'Wiadomości', desc: 'Usunięte i edytowane wiadomości.' },
  { key: 'members', name: 'Członkowie', desc: 'Dołączenia, opuszczenia, zmiany nicków, powitania.' },
  { key: 'roles', name: 'Role', desc: 'Nadawanie i odbieranie ról.' },
  { key: 'invites', name: 'Zaproszenia', desc: 'Tworzenie i usuwanie zaproszeń, dołączenia przez zaproszenia.' },
  { key: 'games', name: 'Gry', desc: 'Start, reset i zakończenie rund gier.' },
  { key: 'server', name: 'Serwer i panel', desc: 'Zmiany kanałów, ról, ustawień serwera, działania panelu i status bota.' },
];

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get('/channels');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const channels = data.channels || [];
  const sendable = channels.filter((c) => c.sendable);
  const usage = data.usage || {};
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const options = sendable.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` }));
  const sugg = data.suggestions || { enabled: true, channelId: null, deleteOriginal: true, color: '#F5B642' };

  view.innerHTML = html`
    ${ui.pageHead('Ustawienia kanałów', 'Przypisz kanały Discord do logów serwerowych oraz sprawdź, które kanały są używane przez moduły bota. Powitania, ogłoszenia poziomów i kanały gier ustawiasz na ich stronach.', html`<a class="btn btn-secondary" href="#/welcome">${ui.icon('userPlus', 15)} Powitania</a><a class="btn btn-secondary" href="#/games">${ui.icon('gamepad', 15)} Gry</a>`)}
    <div class="grid grid-main-side">
      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <div class="card">
          <div class="card-header"><div><div class="card-title">Kanał propozycji</div><div class="card-subtitle">Każda wiadomość napisana na wybranym kanale bot zamienia na embed z autorem i treścią, a potem automatycznie dodaje reakcje ✅ (tak) i ❌ (nie).</div></div></div>
          <form id="suggestions-form" novalidate>
            <div class="toggle-row">
              <div class="toggle-text"><strong>Włącz kanał propozycji</strong><span>Gdy wyłączone, bot nie reaguje na wiadomości na tym kanale.</span></div>
              <label class="switch"><input type="checkbox" name="enabled" ${sugg.enabled ? ui.raw('checked') : ''} /><span></span></label>
            </div>
            <div class="form-grid mt-12">
              <div class="field span-2">
                <label for="sugg-channel">Kanał propozycji</label>
                <select id="sugg-channel" name="channelId">${ui.selectOptions(options, sugg.channelId || '', { placeholder: 'Nie wybrano — propozycje wyłączone' })}</select>
                <span class="hint">Wybierz kanał, na którym członkowie mają pisać propozycje.</span>
              </div>
              <div class="field">
                <label for="sugg-color">Kolor embeda</label>
                <div class="color-field"><input id="sugg-color" name="color" type="color" value="${sugg.color || '#F5B642'}" /><input id="sugg-color-hex" name="color_hex" type="text" maxlength="7" value="${(sugg.color || '#F5B642').toUpperCase()}" /></div>
              </div>
            </div>
            <label class="check-item mt-12 ${sugg.deleteOriginal ? 'checked' : ''}"><input type="checkbox" name="deleteOriginal" ${sugg.deleteOriginal ? ui.raw('checked') : ''} /><span>Usuwaj oryginalną wiadomość autora (zostaje sam embed z reakcjami)</span></label>
            <div class="hint mt-8">Bot potrzebuje na tym kanale uprawnień: Wyświetlanie kanałów, Wysyłanie wiadomości, Osadzanie linków, Dodawanie reakcji oraz Zarządzanie wiadomościami (dla usuwania oryginału).</div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz kanał propozycji</button>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Kanały logów Discord</div><div class="card-subtitle">Każdy typ zdarzenia trafia do wybranego kanału oraz zawsze do panelu (zakładka Logi serwerowe). Puste pole = log tylko w panelu.</div></div></div>
          <form id="log-channels-form" novalidate>
            <div class="form-grid">
              ${LOG_CATS.map((cat) => html`
                <div class="field">
                  <label for="lc-${cat.key}">${cat.name}</label>
                  <select id="lc-${cat.key}" name="${cat.key}">${ui.selectOptions(options, data.logChannels?.[cat.key] || '', { placeholder: 'Wyłączone — tylko panel' })}</select>
                  <span class="hint">${cat.desc}</span>
                </div>`)}
            </div>
            <div class="form-actions">
              <a class="btn btn-secondary" href="#/logs">${ui.icon('file', 15)} Otwórz logi</a>
              <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz kanały logów</button>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Wykorzystanie kanałów</div><div class="card-subtitle">Kanały tekstowe i miejsca, w których bot publikuje treści lub logi.</div></div></div>
          <div class="filter-bar mb-12"><div class="filter-field wide"><label for="chan-search">Szukaj kanału</label><input id="chan-search" type="text" placeholder="Nazwa, kategoria lub zastosowanie…" /></div></div>
          <div class="table-wrap">
            <table class="table" id="channels-table">
              <thead><tr><th>Kanał</th><th>Kategoria</th><th>Wykorzystanie</th></tr></thead>
              <tbody>
                ${sendable.length ? sendable.map((c) => html`
                  <tr data-search="${`#${c.name} ${c.category || ''} ${(usage[c.id] || []).join(' ')}`.toLowerCase()}">
                    <td><span class="strong">#${c.name}</span><span class="cell-sub mono">${c.id}</span></td>
                    <td>${c.category || html`<span class="muted">—</span>`}</td>
                    <td>${(usage[c.id] || []).length ? html`<div class="usage-chips">${usage[c.id].map((u) => html`<span class="usage-chip">${u}</span>`)}</div>` : html`<span class="muted">—</span>`}</td>
                  </tr>`) : html`<tr><td colspan="3" class="table-empty">Brak kanałów do wyświetlenia. Bot jest offline, a panel nie ma zapisanej listy kanałów.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card card-flat">
          <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Gdzie ustawić pozostałe kanały?</div></div></div>
          <div class="detail-list">
            <div class="timeline-item"><span class="timeline-icon">${ui.icon('userPlus', 15)}</span><div class="timeline-body"><div class="timeline-title">Powitania i pożegnania</div><div class="timeline-meta"><a class="btn-link" href="#/welcome">Powitania i role ${ui.icon('chevronRight', 12)}</a></div></div></div>
            <div class="timeline-item"><span class="timeline-icon">${ui.icon('star', 15)}</span><div class="timeline-body"><div class="timeline-title">Ogłoszenia poziomów</div><div class="timeline-meta"><a class="btn-link" href="#/level-settings">Ustawienia leveli ${ui.icon('chevronRight', 12)}</a></div></div></div>
            <div class="timeline-item"><span class="timeline-icon">${ui.icon('gamepad', 15)}</span><div class="timeline-body"><div class="timeline-title">Kanały gier</div><div class="timeline-meta"><a class="btn-link" href="#/games">Gry ${ui.icon('chevronRight', 12)}</a></div></div></div>
            <div class="timeline-item"><span class="timeline-icon">${ui.icon('layout', 15)}</span><div class="timeline-body"><div class="timeline-title">Wysyłanie embedów</div><div class="timeline-meta"><a class="btn-link" href="#/embed">Embed Builder ${ui.icon('chevronRight', 12)}</a></div></div></div>
          </div>
        </div>
        <div class="card card-flat">
          <div class="card-header"><div><div class="card-title">${ui.icon('lock', 15)} Uprawnienia bota</div></div></div>
          <ul class="callout-list">
            <li>Bot musi widzieć kanał i móc wysyłać na nim wiadomości oraz osadzać linki (dla logów i embedów).</li>
            <li>Dla logów usuwania i edycji wiadomości bot potrzebuje uprawnień do odczytu historii oraz zdarzeń wiadomości.</li>
            <li>Po zmianie kanału na nieistniejący lub bez dostępu bot pominie wysyłkę na Discord, ale wpis w panelu zostanie zapisany.</li>
          </ul>
        </div>
        <div class="card card-flat">
          <div class="card-header"><div><div class="card-title">${ui.icon('refresh', 15)} Lista kanałów</div></div></div>
          <div class="hint">Lista pochodzi z bota i jest zapisywana w bazie jako kopia. ${data.fetchedAt ? `Ostatnie pobranie: ${ui.fmtDateTime(data.fetchedAt)}.` : 'Bot nie był jeszcze połączony — lista może być pusta.'}</div>
        </div>
      </div>
    </div>`.toString();

  const suggForm = view.querySelector('#suggestions-form');
  const suggColor = suggForm.querySelector('#sugg-color');
  const suggHex = suggForm.querySelector('#sugg-color-hex');
  suggColor.addEventListener('input', () => { suggHex.value = suggColor.value.toUpperCase(); });
  suggHex.addEventListener('input', () => { if (/^#[0-9a-fA-F]{6}$/.test(suggHex.value.trim())) suggColor.value = suggHex.value.trim(); });
  suggForm.querySelectorAll('.check-item input').forEach((cb) => cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)));
  suggForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(suggForm);
    const color = suggHex.value.trim().toUpperCase();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      ui.showFieldError(suggForm, 'Kolor musi mieć format #RRGGBB (np. #F5B642).');
      return;
    }
    const payload = {
      enabled: suggForm.querySelector('[name="enabled"]').checked,
      channelId: String(suggForm.querySelector('[name="channelId"]').value || '') || null,
      deleteOriginal: suggForm.querySelector('[name="deleteOriginal"]').checked,
      color,
    };
    const btn = suggForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.patch('/settings/suggestions', payload);
      ui.toast('Ustawienia kanału propozycji zostały zapisane.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(suggForm, error.message);
      btn.disabled = false;
    }
  });

  const form = view.querySelector('#log-channels-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const fd = new FormData(form);
    const logChannels = {};
    for (const cat of LOG_CATS) logChannels[cat.key] = String(fd.get(cat.key) || '') || null;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.patch('/settings/channels', { logChannels });
      ui.toast('Kanały logów zostały zapisane.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });

  const search = view.querySelector('#chan-search');
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    view.querySelectorAll('#channels-table tbody tr[data-search]').forEach((row) => {
      row.style.display = !q || row.dataset.search.includes(q) ? '' : 'none';
    });
  });
  void channelName;
}
