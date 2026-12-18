import { ui } from '../ui.js';
import { openCaseModal } from '../caseModal.js';

const ACTIONS = [
  { key: 'warn', label: 'Warn', desc: 'Ostrzeżenie', icon: 'alert' },
  { key: 'timeout', label: 'Timeout', desc: 'Wyciszenie', icon: 'clock' },
  { key: 'kick', label: 'Kick', desc: 'Wyrzucenie', icon: 'logout' },
  { key: 'ban', label: 'Ban', desc: 'Blokada konta', icon: 'ban' },
  { key: 'unban', label: 'Unban', desc: 'Zdjęcie bana', icon: 'unlock' },
  { key: 'purge', label: 'Czyszczenie', desc: 'Usuń wiadomości', icon: 'trash' },
  { key: 'roles', label: 'Role', desc: 'Nadaj / odbierz', icon: 'award' },
  { key: 'note', label: 'Notatka', desc: 'Notatka admina', icon: 'note' },
];

const ACTION_DESCRIPTIONS = {
  warn: 'Ostrzeżenie trafia do historii użytkownika. Jeśli w ustawieniach moderacji włączono wygasanie, kara zniknie automatycznie po ustawionym czasie.',
  timeout: 'Timeout odbiera użytkownikowi możliwość pisania i rozmów. Maksymalny czas to 28 dni (40320 minut).',
  kick: 'Kick usuwa użytkownika z serwera. Wrócić może przez nowe zaproszenie.',
  ban: 'Ban blokuje konto na serwerze. Czas 0 oznacza bana permanentnego. Bany czasowe bot zdejmuje automatycznie.',
  unban: 'Unban działa na Discord User ID. Użytkownik nie musi być obecnie na serwerze.',
  purge: 'Bot usuwa wiadomości z wybranego kanału. Wiadomości starsze niż 14 dni usuwa pojedynczo — Discord nie pozwala usuwać ich zbiorczo.',
  roles: 'Role są dodawane lub odbierane przez bota. Bot musi mieć rolę wyżej niż rola, którą zarządza.',
  note: 'Notatka administracyjna jest widoczna tylko w panelu, na karcie użytkownika i w sprawach.',
};

const NEEDS_USER = new Set(['warn', 'timeout', 'kick', 'ban', 'unban', 'roles', 'note']);

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let moderationSettings;
  try {
    moderationSettings = (await ctx.api.get('/settings/moderation')).settings;
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const meta = ctx.meta;
  const channels = (meta.channels || []).filter((c) => c.sendable);
  const roles = (meta.roles || []).filter((r) => !r.managed);
  const isSnowflake = (v) => /^\d{17,20}$/.test(String(v || ''));

  const state = {
    action: ACTIONS.some((a) => a.key === ctx.query.action) ? ctx.query.action : 'warn',
    selectedUser: null,
    userId: '',
    lookupSeq: 0,
    submitting: false,
  };

  const prefillId = String(ctx.query.user || '').trim();
  if (isSnowflake(prefillId)) {
    state.userId = prefillId;
    try {
      const res = await ctx.api.get('/users/lookup', { q: prefillId });
      const found = (res.items || []).find((u) => u.id === prefillId) || res.items?.[0];
      if (found) state.selectedUser = found;
    } catch {
      // Prefill zostanie jako samo ID.
    }
  }

  view.innerHTML = html`
    ${ui.pageHead('Nowa akcja moderacyjna', 'Wykonaj warn, timeout, kick, ban, unban, czyszczenie wiadomości, zmianę ról lub dodaj notatkę bez wpisywania komend na Discordzie.', html`<a class="btn btn-secondary" href="#/cases">${ui.icon('folder', 15)} Sprawy</a>`)}
    <div class="grid grid-main-side">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Wybierz działanie</div><div class="card-subtitle">Każda akcja jest sprawdzana po stronie bota: uprawnienia, hierarchia ról i uprawnienia bota na serwerze.</div></div></div>
        <div id="action-tiles" class="action-grid" style="margin-bottom:0"></div>
        <div class="divider"></div>
        <div id="action-form-card"></div>
        <div id="action-result" class="action-result"></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card card-flat">
          <div class="card-header"><div><div class="card-title">${ui.icon('shield', 15)} Zabezpieczenia</div></div></div>
          <ul class="callout-list">
            <li>Nie możesz działać na sobie ani karać właściciela serwera.</li>
            <li>Osoba z równą lub wyższą rolą nie może zostać ukarana przez moderatora poniżej niej.</li>
            <li>Bot musi mieć rolę wyżej niż użytkownik, którego karze lub któremu zmienia role.</li>
            <li>Wymagane uprawnienia bota zależą od akcji (np. Ban Members, Moderate Members, Manage Messages).</li>
            <li>Każda akcja zapisuje sprawę i wpis w logach, a administrator panelu jest rejestrowany w dzienniku.</li>
          </ul>
        </div>
        <div class="card card-flat">
          <div class="field-label mb-8">Szybkie przejścia</div>
          <div class="btn-row">
            <a class="btn btn-sm btn-secondary" href="#/punishments">${ui.icon('clock', 14)} Aktywne kary</a>
            <a class="btn btn-sm btn-secondary" href="#/logs">${ui.icon('file', 14)} Logi</a>
          </div>
        </div>
      </div>
    </div>`.toString();

  const tilesEl = view.querySelector('#action-tiles');
  const formCard = view.querySelector('#action-form-card');
  const resultEl = view.querySelector('#action-result');

  function renderTiles() {
    tilesEl.innerHTML = ACTIONS.map((a) => html`
      <button type="button" class="action-tile ${a.key === state.action ? 'active' : ''}" data-action="${a.key}">
        <span class="at-icon">${ui.icon(a.icon, 16)}</span>
        <span><strong>${a.label}</strong><span>${a.desc}</span></span>
      </button>`).join('');
  }

  function targetFieldHtml() {
    const inputValue = state.selectedUser ? `${state.selectedUser.displayName}${state.selectedUser.username ? ` (@${state.selectedUser.username})` : ''}` : state.userId;
    return html`<div class="field span-2" id="target-field">
      <label for="user-search">Użytkownik (nick, nazwa Discord lub ID) <span class="req">*</span></label>
      <div class="picker">
        <input id="user-search" type="text" autocomplete="off" placeholder="Zacznij pisać nick lub wklej Discord User ID…" value="${inputValue}" />
        <div id="picker-list" class="picker-list" hidden></div>
      </div>
      <div id="selected-user-box"></div>
      <span class="hint">Wybierz gracza z podpowiedzi albo wpisz pełne Discord User ID (17–20 cyfr).</span>
    </div>`;
  }

  function roleOptionsHtml() {
    if (!roles.length) return html`<div class="alert alert-warning">${ui.icon('alert', 16)}<div>Brak ról do wyświetlenia. Bot jest offline, a panel nie ma zapisanej listy ról. Poczekaj na połączenie bota z Discordem.</div></div>`;
    return html`<div class="checkbox-grid">${roles.map((r) => html`
      <label class="check-item ${r.assignable ? '' : 'disabled'}" title="${r.assignable ? 'Bot może zarządzać tą rolą' : 'Rola jest wyżej lub równo z najwyższą rolą bota — bot nie może jej nadać'}">
        <input type="checkbox" name="roleIds" value="${r.id}" ${r.assignable ? '' : rawDisabled()} />
        <span class="dot" style="background:${r.color || '#8B8E99'}"></span>
        <span>${r.name}${r.assignable ? '' : ' (poza zasięgiem bota)'}</span>
      </label>`)}</div>`;
  }

  function rawDisabled() {
    return ui.raw('disabled');
  }

  function formInnerHtml() {
    const a = state.action;
    let specific = '';
    if (a === 'warn') {
      specific = html`<div class="field span-2"><label for="reason">Powód ostrzeżenia <span class="req">*</span></label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. obrażanie innych uczestników rozmowy" required /></div>`;
    } else if (a === 'timeout') {
      specific = html`
        <div class="field"><label for="durationMinutes">Czas (minuty) <span class="req">*</span></label><input id="durationMinutes" name="durationMinutes" type="number" min="1" max="40320" value="${moderationSettings.defaultTimeoutMinutes || 60}" required /><div class="quick-presets">${[5, 10, 30, 60, 180, 1440].map((m) => html`<button type="button" class="btn btn-sm btn-secondary" data-minutes="${m}">${m >= 1440 ? `${m / 1440} dzień` : `${m} min`}</button>`)}</div></div>
        <div class="field"><label for="reason">Powód timeoutu <span class="req">*</span></label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. spam na czacie" required /></div>`;
    } else if (a === 'kick') {
      specific = html`<div class="field span-2"><label for="reason">Powód wyrzucenia <span class="req">*</span></label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. nieregulaminowe zachowanie" required /></div>`;
    } else if (a === 'ban') {
      specific = html`
        <div class="field span-2"><label for="reason">Powód bana <span class="req">*</span></label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. poważne naruszenie regulaminu" required /></div>
        <div class="field"><label for="durationDays">Czas bana (dni)</label><input id="durationDays" name="durationDays" type="number" min="0" max="3650" value="0" /><span class="hint">0 = ban permanentny. Dla bana czasowego bot zdejmie go automatycznie.</span></div>
        <div class="field"><label for="deleteMessageDays">Usuń wiadomości (dni)</label><select id="deleteMessageDays" name="deleteMessageDays">${ui.selectOptions([0, 1, 3, 7].map((d) => ({ value: d, label: d === 0 ? 'Nie usuwaj wiadomości' : `${d} ${d === 1 ? 'dzień' : 'dni'}` })), moderationSettings.defaultBanDeleteDays || 0)}</select></div>`;
    } else if (a === 'unban') {
      specific = html`<div class="field span-2"><label for="reason">Powód unbanu (opcjonalnie)</label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. odwołanie rozpatrzone pozytywnie" /></div>`;
    } else if (a === 'purge') {
      specific = html`
        <div class="field"><label for="channelId">Kanał <span class="req">*</span></label><select id="channelId" name="channelId" required>${ui.selectOptions(channels.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` })), ctx.query.channel || '', { placeholder: channels.length ? 'Wybierz kanał…' : 'Brak kanałów (bot offline?)' })}</select></div>
        <div class="field"><label for="count">Liczba wiadomości do sprawdzenia <span class="req">*</span></label><input id="count" name="count" type="number" min="1" max="100" value="10" required /><span class="hint">Bot pobiera ostatnie X wiadomości z kanału i usuwa je (maks. 100).</span></div>
        <div class="field"><label for="purgeUserId">Tylko wiadomości użytkownika (opcjonalnie)</label><input id="purgeUserId" name="purgeUserId" type="text" inputmode="numeric" placeholder="Discord User ID" /><span class="hint">Pozostaw puste, aby usunąć wszystkie wiadomości z zakresu.</span></div>
        <div class="field"><label for="reason">Powód (opcjonalnie)</label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. porządki po floodzie" /></div>`;
    } else if (a === 'roles') {
      specific = html`
        <div class="field span-2"><label>Operacja <span class="req">*</span></label><div class="pill-group" style="width:fit-content"><label class="pill-btn active" style="cursor:pointer"><input type="radio" name="roleAction" value="add" checked style="margin-right:5px;accent-color:var(--accent)" />Nadaj role</label><label class="pill-btn" style="cursor:pointer"><input type="radio" name="roleAction" value="remove" style="margin-right:5px;accent-color:var(--accent)" />Odbierz role</label></div></div>
        <div class="field span-2"><label>Role <span class="req">*</span></label>${roleOptionsHtml()}<span class="hint">Zaznacz jedną lub więcej ról. Role zablokowane są poza zasięgiem hierarchii bota.</span></div>
        <div class="field span-2"><label for="reason">Powód (opcjonalnie)</label><input id="reason" name="reason" type="text" maxlength="500" placeholder="Np. nadanie roli za wydarzenie" /></div>`;
    } else if (a === 'note') {
      specific = html`<div class="field span-2"><label for="text">Treść notatki <span class="req">*</span></label><textarea id="text" name="text" rows="4" maxlength="1500" placeholder="Wpisz informację, która ma zostać na koncie użytkownika…" required></textarea></div>`;
    }
    return html`
      ${ACTION_DESCRIPTIONS[a] ? html`<div class="form-section-desc" style="margin-bottom:14px">${ui.icon('info', 14)} ${ACTION_DESCRIPTIONS[a]}</div>` : ''}
      <form id="action-form" novalidate>
        <div class="form-grid">
          ${NEEDS_USER.has(a) ? targetFieldHtml() : ''}
          ${specific}
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" id="action-clear-form">Wyczyść formularz</button>
          <button type="submit" class="btn btn-primary btn-lg" id="action-submit">${ui.icon('shield', 16)} Wykonaj: ${{ warn: 'Warn', timeout: 'Timeout', kick: 'Kick', ban: 'Ban', unban: 'Unban', purge: 'Czyszczenie', roles: 'Zmiana ról', note: 'Notatka' }[a]}</button>
        </div>
      </form>`;
  }

  function updateSelectedUserBox() {
    const box = formCard.querySelector('#selected-user-box');
    if (!box) return;
    if (state.selectedUser) {
      box.innerHTML = html`<div class="selected-user">
        ${ui.userCell(state.selectedUser, { href: null, sub: `@${state.selectedUser.username || state.selectedUser.id} • ${state.selectedUser.id}` })}
        <button type="button" class="btn btn-sm btn-ghost" id="clear-target" title="Usuń wybór">${ui.icon('x', 14)}</button>
      </div>`.toString();
    } else if (isSnowflake(state.userId)) {
      box.innerHTML = html`<div class="selected-user"><span class="selected-user-id">${ui.icon('info', 15)} Użyję ID: <span class="mono">${state.userId}</span></span><button type="button" class="btn btn-sm btn-ghost" id="clear-target">${ui.icon('x', 14)}</button></div>`.toString();
    } else {
      box.innerHTML = '';
    }
    box.querySelector('#clear-target')?.addEventListener('click', () => {
      state.selectedUser = null;
      state.userId = '';
      const input = formCard.querySelector('#user-search');
      if (input) {
        input.value = '';
        input.focus();
      }
      updateSelectedUserBox();
    });
  }

  function bindTargetPicker() {
    const input = formCard.querySelector('#user-search');
    const list = formCard.querySelector('#picker-list');
    if (!input || !list) return;

    const showList = (items, note = '') => {
      if (!items.length) {
        list.innerHTML = html`<div class="picker-empty muted" style="padding:8px;font-size:12px">${note || 'Brak wyników. Wpisz pełne ID użytkownika, jeśli znasz.'}</div>`.toString();
      } else {
        list.innerHTML = items.map((u) => html`<button type="button" class="picker-item" data-pick="${u.id}">${ui.avatar(u, 28)}<span><strong>${u.displayName}</strong><span>${u.username ? `@${u.username} • ` : ''}${u.id}</span></span></button>`).join('');
      }
      list.hidden = false;
      list.querySelectorAll('[data-pick]').forEach((btn) => {
        btn.addEventListener('mousedown', (event) => event.preventDefault());
        btn.addEventListener('click', () => {
          const picked = items.find((u) => u.id === btn.dataset.pick);
          if (!picked) return;
          state.selectedUser = picked;
          state.userId = picked.id;
          input.value = `${picked.displayName}${picked.username ? ` (@${picked.username})` : ''}`;
          list.hidden = true;
          updateSelectedUserBox();
        });
      });
    };

    const runLookup = ui.debounce(async () => {
      const q = input.value.trim();
      const seq = ++state.lookupSeq;
      try {
        const res = await ctx.api.get('/users/lookup', { q });
        if (seq !== state.lookupSeq) return;
        showList(res.items || []);
      } catch {
        if (seq === state.lookupSeq) showList([], 'Nie udało się pobrać podpowiedzi.');
      }
    }, 240);

    input.addEventListener('input', () => {
      const value = input.value.trim();
      if (state.selectedUser) {
        const label = `${state.selectedUser.displayName}${state.selectedUser.username ? ` (@${state.selectedUser.username})` : ''}`;
        if (value !== label) {
          state.selectedUser = null;
          state.userId = '';
          updateSelectedUserBox();
        }
      }
      if (value !== '') {
        state.userId = isSnowflake(value) ? value : '';
        if (isSnowflake(value)) updateSelectedUserBox();
        list.hidden = false;
        runLookup();
      } else {
        state.userId = '';
        list.hidden = true;
        updateSelectedUserBox();
      }
    });
    input.addEventListener('focus', () => {
      if (input.value.trim() !== '') runLookup();
    });
    input.addEventListener('blur', () => {
      setTimeout(() => {
        list.hidden = true;
      }, 160);
    });
  }

  function renderForm() {
    formCard.innerHTML = formInnerHtml().toString();
    resultEl.innerHTML = '';
    updateSelectedUserBox();
    bindTargetPicker();

    const form = formCard.querySelector('#action-form');
    const a = state.action;

    form.querySelectorAll('[data-minutes]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = form.querySelector('#durationMinutes');
        if (input) input.value = btn.dataset.minutes;
      });
    });
    form.querySelectorAll('input[name="roleAction"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        form.querySelectorAll('.pill-btn').forEach((label) => label.classList.toggle('active', label.querySelector('input')?.checked));
      });
    });
    form.querySelectorAll('.check-item input').forEach((cb) => {
      cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked));
    });
    formCard.querySelector('#action-clear-form')?.addEventListener('click', () => {
      state.selectedUser = null;
      state.userId = '';
      renderForm();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (state.submitting) return;
      ui.clearFieldError(form);
      const fd = new FormData(form);
      const userId = state.userId;
      const payload = {};
      let actionKey = a;
      const reason = String(fd.get('reason') || '').trim();

      if (NEEDS_USER.has(a) && !isSnowflake(userId)) {
        ui.showFieldError(form, 'Wybierz użytkownika z listy lub wpisz poprawne Discord User ID (17–20 cyfr).');
        return;
      }
      if (a === 'warn' || a === 'timeout' || a === 'kick' || a === 'ban') {
        if (!reason) {
          ui.showFieldError(form, 'Powód jest wymagany dla tej akcji.');
          return;
        }
      }
      if (a === 'warn') payload.reason = reason;
      if (a === 'timeout') {
        const minutes = Number(fd.get('durationMinutes'));
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 40320) {
          ui.showFieldError(form, 'Czas timeoutu musi wynosić od 1 do 40320 minut (28 dni).');
          return;
        }
        payload.durationMinutes = minutes;
        payload.reason = reason;
      }
      if (a === 'kick') payload.reason = reason;
      if (a === 'ban') {
        const durationDays = Number(fd.get('durationDays') || 0);
        const deleteMessageDays = Number(fd.get('deleteMessageDays') || 0);
        if (!Number.isFinite(durationDays) || durationDays < 0 || durationDays > 3650) {
          ui.showFieldError(form, 'Czas bana musi wynosić od 0 do 3650 dni.');
          return;
        }
        payload.reason = reason;
        payload.durationDays = durationDays;
        payload.deleteMessageDays = deleteMessageDays;
      }
      if (a === 'unban') payload.reason = reason || 'Unban z panelu';
      if (a === 'note') {
        const text = String(fd.get('text') || '').trim();
        if (!text) {
          ui.showFieldError(form, 'Treść notatki jest wymagana.');
          return;
        }
        payload.text = text;
      }
      if (a === 'purge') {
        const channelId = String(fd.get('channelId') || '');
        const count = Number(fd.get('count'));
        if (!channelId) {
          ui.showFieldError(form, 'Wybierz kanał do czyszczenia.');
          return;
        }
        if (!Number.isFinite(count) || count < 1 || count > 100) {
          ui.showFieldError(form, 'Liczba wiadomości musi wynosić od 1 do 100.');
          return;
        }
        const filterUserId = String(fd.get('purgeUserId') || '').trim();
        if (filterUserId && !isSnowflake(filterUserId)) {
          ui.showFieldError(form, 'Filtr użytkownika musi być poprawnym Discord User ID lub pozostać pusty.');
          return;
        }
        payload.channelId = channelId;
        payload.count = count;
        payload.userId = filterUserId || null;
        payload.reason = reason || 'Czyszczenie wiadomości';
        actionKey = 'purge';
      }
      if (a === 'roles') {
        const roleAction = String(fd.get('roleAction') || 'add');
        const roleIds = fd.getAll('roleIds').map(String).filter(Boolean);
        if (!roleIds.length) {
          ui.showFieldError(form, 'Zaznacz co najmniej jedną rolę.');
          return;
        }
        payload.roleIds = roleIds;
        payload.action = roleAction;
        payload.reason = reason || (roleAction === 'add' ? 'Nadanie roli z panelu' : 'Odebranie roli z panelu');
        actionKey = 'roles';
      }
      if (NEEDS_USER.has(a)) payload.userId = userId;

      const submitBtn = form.querySelector('#action-submit');
      state.submitting = true;
      submitBtn.disabled = true;
      const originalHtml = submitBtn.innerHTML;
      submitBtn.innerHTML = html`<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> Wykonywanie…`.toString();
      try {
        const result = await ctx.api.post('/actions', { action: actionKey, payload });
        ui.toast(result.message || 'Akcja wykonana.', 'success');
        showResult(result);
        // Wyczyść pola powtarzalne, zostaw wybranego użytkownika, aby móc wykonać kolejną akcję.
        form.querySelectorAll('input[name="reason"], input[name="text"], textarea[name="text"], input[name="purgeUserId"]').forEach((el) => { el.value = ''; });
        form.querySelectorAll('input[name="roleIds"]').forEach((el) => { el.checked = false; el.closest('.check-item')?.classList.remove('checked'); });
      } catch (error) {
        ui.showFieldError(form, error.message);
        ui.toast(error.message, 'error');
      } finally {
        state.submitting = false;
        if (submitBtn.isConnected) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalHtml;
        }
      }
    });
  }

  function showResult(result) {
    const c = result.case;
    resultEl.innerHTML = html`
      <div class="alert alert-success">
        ${ui.icon('check', 18)}
        <div style="flex:1">
          <strong>${result.message || 'Akcja została wykonana.'}</strong>
          ${result.dmSent !== undefined ? html`<p>Wiadomość prywatna do użytkownika: ${result.dmSent ? 'dostarczona' : 'nie została dostarczona (DM wyłączone lub zablokowane).'}</p>` : ''}
          ${c ? html`<p>Sprawa: <strong class="mono">${c.case_number}</strong> • ${ui.CASE_TYPE_LABELS[c.type] || c.type} • status: ${ui.CASE_STATUS_LABELS[c.status] || c.status}</p>` : ''}
          ${result.added?.length ? html`<p>Nadane role: ${result.added.join(', ')}</p>` : ''}
          ${result.removed?.length ? html`<p>Odebrane role: ${result.removed.join(', ')}</p>` : ''}
          ${result.skipped?.length ? html`<p>Pominięte: ${result.skipped.join('; ')}</p>` : ''}
          ${c ? html`<div class="mt-8"><button type="button" class="btn btn-sm btn-secondary" id="open-result-case">${ui.icon('eye', 14)} Zobacz sprawę ${c.case_number}</button></div>` : ''}
        </div>
      </div>`.toString();
    resultEl.querySelector('#open-result-case')?.addEventListener('click', () => openCaseModal(ctx, c.id, { onChange: () => {} }));
  }

  tilesEl.addEventListener('click', (event) => {
    const tile = event.target.closest('[data-action]');
    if (!tile) return;
    state.action = tile.dataset.action;
    renderTiles();
    renderForm();
  });

  renderTiles();
  renderForm();
}
