import { ui } from '../ui.js';

const GAME_ORDER = ['jamnik', 'skojarzenia', 'liczenie', 'dokoncz'];

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get('/games');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const channels = (data.channels || ctx.meta?.channels || []).filter((c) => c.sendable);
  const channelOptions = channels.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` }));
  let active = ctx.query.game && GAME_ORDER.includes(ctx.query.game) ? ctx.query.game : 'jamnik';
  const historyState = { page: 1, correct: '', action: '' };

  view.innerHTML = html`
    ${ui.pageHead('Gry na serwerze', 'Jamnik, Skojarzenia, Liczenie i Dokończ tekst. Każda gra działa na wybranym kanale, ma własne komunikaty błędów, wyjątek dla moderatorów i historię. Stan gier jest zapisany w bazie i przetrwa restart bota.', html`<a class="btn btn-secondary" href="#/channels">${ui.icon('hash', 15)} Ustawienia kanałów</a>`)}
    <div class="game-tabs" id="game-tabs">
      ${GAME_ORDER.map((key) => {
        const g = data.games.find((x) => x.game === key);
        if (!g) return '';
        return html`<button type="button" class="game-tab ${key === active ? 'active' : ''}" data-game-tab="${key}">
          <span class="game-tab-icon">${g.meta.icon}</span>
          <span class="game-tab-text"><strong>${g.meta.name}</strong><span>${g.config.channelId ? `#${channels.find((c) => c.id === g.config.channelId)?.name || 'kanał'}` : 'brak kanału'} • ${g.config.enabled ? 'włączona' : 'wyłączona'}</span></span>
        </button>`;
      })}
    </div>
    <div id="game-panel"></div>`.toString();

  const panel = view.querySelector('#game-panel');

  function gameViewOf(game) {
    return data.games.find((g) => g.game === game);
  }

  function toggleRow(name, label, desc, checked) {
    return html`<div class="toggle-row"><div class="toggle-text"><strong>${label}</strong><span>${desc}</span></div><label class="switch"><input type="checkbox" name="${name}" ${checked ? ui.raw('checked') : ''} /><span></span></label></div>`;
  }

  function configFields(g) {
    const c = g.config;
    const common = html`
      <div class="form-grid">
        <div class="field span-2"><label for="g-channel">Kanał gry</label><select id="g-channel" name="channelId">${ui.selectOptions(channelOptions, c.channelId || '', { placeholder: 'Wybierz kanał…' })}</select><span class="hint">Jedna gra może działać tylko na jednym kanale. Kanał musi być tekstowy i widoczny dla bota.</span></div>
        <div class="field span-2"><label for="g-error">Komunikat błędu</label><textarea id="g-error" name="errorMessage" rows="2" maxlength="500">${c.errorMessage || ''}</textarea><span class="hint">Zmienne: <code>{user}</code>, <code>{letter}</code>, <code>{lastWord}</code>, <code>{expected}</code>. Błędne wiadomości są usuwane po ustawionym czasie.</span></div>
        <div class="field"><label for="g-delete">Usuwanie błędów po (sekundy)</label><input id="g-delete" name="errorDeleteSeconds" type="number" min="2" max="120" value="${c.errorDeleteSeconds}" /></div>
      </div>`;
    let specific = '';
    if (g.game === 'jamnik') {
      specific = html`<div class="form-grid">
        <div class="field"><label for="g-minlen">Minimalna długość słowa</label><input id="g-minlen" name="minLength" type="number" min="2" max="10" value="${c.minLength}" /></div>
      </div>
      ${toggleRow('allowRepeatedWords', 'Zezwalaj na powtarzanie słów', 'Domyślnie to samo słowo nie może paść drugi raz w rundzie.', c.allowRepeatedWords)}`;
    } else if (g.game === 'skojarzenia') {
      specific = html`
        <div class="form-grid">
          <div class="field"><label for="g-mode">Tryb oceny skojarzeń</label><select id="g-mode" name="mode">${ui.selectOptions([{ value: 'manual', label: 'Ręczny — każde nowe słowo akceptowane' }, { value: 'ai', label: 'AI — ocena powiązania z poprzednim słowem' }], c.mode)}</select><span class="hint">Tryb ręczny nie wymaga żadnego zewnętrznego API. Tryb AI odrzuca tylko odpowiedzi o wysokiej pewności niepasowania (≥ 0,9); przy błędzie API odpowiedź jest akceptowana.</span></div>
          <div class="field span-2"><label for="g-unrelated">Komunikat niepasującego skojarzenia (tryb AI)</label><textarea id="g-unrelated" name="unrelatedMessage" rows="2" maxlength="500">${c.unrelatedMessage || ''}</textarea></div>
        </div>
        ${c.mode === 'ai' && !data.ai.configured ? html`<div class="alert alert-warning mt-12">${ui.icon('alert', 16)}<div><strong>AI nie jest skonfigurowane.</strong> Brak zmiennych <code>AI_API_KEY</code> / <code>AI_API_URL</code> w pliku <code>.env</code>. Gra działa w trybie ręcznym (akceptuje każde nowe słowo) — nie usuwa odpowiedzi na podstawie niepewnej oceny.</div></div>` : ''}
        ${c.mode === 'ai' && data.ai.configured ? html`<div class="alert alert-info mt-12">${ui.icon('info', 16)}<div>${data.ai.note}</div></div>` : ''}`;
    } else if (g.game === 'liczenie') {
      specific = html`<div class="form-grid">
        <div class="field span-2"><label for="g-milestones">Progi (kamienie milowe) — liczby oddzielone przecinkami</label><input id="g-milestones" name="milestones" type="text" value="${(c.milestones || []).join(', ')}" placeholder="10, 25, 50, 100" /><span class="hint">Przy tych liczbach bot wysyła gratulacje. Maks. 50 progów.</span></div>
      </div>
      ${toggleRow('preventSameUserTwice', 'Zakaz dwóch liczb pod rząd', 'Ta sama osoba nie może podać dwóch kolejnych liczb. Domyślnie włączone.', c.preventSameUserTwice)}`;
    } else if (g.game === 'dokoncz') {
      specific = html`<div class="form-grid">
        <div class="field"><label for="g-time">Czas na odpowiedź (sekundy)</label><input id="g-time" name="responseTimeSeconds" type="number" min="15" max="3600" value="${c.responseTimeSeconds}" /></div>
        <div class="field"><label for="g-delay">Przerwa między rundami (sekundy)</label><input id="g-delay" name="autoNextDelaySeconds" type="number" min="2" max="300" value="${c.autoNextDelaySeconds}" /></div>
        <div class="field span-2"><label for="g-success">Komunikat sukcesu</label><textarea id="g-success" name="successMessage" rows="2" maxlength="500">${c.successMessage || ''}</textarea><span class="hint">Zmienne: <code>{user}</code>, <code>{prompt}</code>, <code>{answer}</code>.</span></div>
        <div class="field span-2"><label for="g-timeout">Komunikat po czasie</label><textarea id="g-timeout" name="timeoutMessage" rows="2" maxlength="500">${c.timeoutMessage || ''}</textarea></div>
      </div>
      ${toggleRow('autoNext', 'Automatycznie zaczynaj kolejną rundę', 'Po zakończeniu rundy bot po przerwie losuje następny tekst z aktywnych promptów.', c.autoNext)}`;
    }
    return html`
      ${toggleRow('enabled', 'Gra włączona', 'Wyłączenie zatrzymuje obsługę wiadomości na kanale gry. Stan zostaje zapisany.', c.enabled)}
      <div class="divider"></div>
      ${common}
      <div class="divider"></div>
      ${specific}
      ${toggleRow('moderatorBypass', 'Wyjątek dla moderatorów', 'Wiadomości osób z rolą moderatora lub uprawnieniami moderacyjnymi nie są oceniane jako błędy i nie usuwają ruchu w grze.', c.moderatorBypass)}`;
  }

  function stateSummary(g) {
    const s = g.state;
    const rows = [];
    if (g.game === 'jamnik') {
      rows.push(['Ostatnie słowo', s.lastWord || '—'], ['Wymagana litera', g.extra.expectedLetter || '—'], ['Ruchy', ui.fmtNumber(s.moves || 0)]);
    } else if (g.game === 'skojarzenia') {
      rows.push(['Ostatnie słowo', s.lastWord || '—'], ['Ruchy', ui.fmtNumber(s.moves || 0)], ['Użyte słowa', ui.fmtNumber((s.usedWords || []).length)], ['Tryb', g.config.mode === 'ai' ? (g.extra.aiConfigured ? 'AI' : 'AI (brak konfiguracji → ręczny)') : 'Ręczny']);
    } else if (g.game === 'liczenie') {
      rows.push(['Ostatnia liczba', ui.fmtNumber(s.current || 0)], ['Następna liczba', ui.fmtNumber(g.extra.nextExpected || 1)], ['Ruchy', ui.fmtNumber(s.moves || 0)]);
    } else if (g.game === 'dokoncz') {
      const statusLabel = { waiting: 'Oczekiwanie', active: 'Runda aktywna', finished: 'Runda zakończona' }[s.status] || s.status;
      rows.push(['Status', statusLabel], ['Prompt', s.prompt || '—'], ['Zebrane odpowiedzi', ui.fmtNumber((s.collected || []).length)]);
      if (s.status === 'active') rows.push(['Pozostały czas', `${g.extra.remainingSeconds} s`]);
      if (s.status === 'finished') {
        rows.push(['Wynik', s.completedText ? `Zaliczono: ${s.completedText}` : 'Brak poprawnej odpowiedzi']);
        if (g.extra.nextRoundInSeconds) rows.push(['Następna runda za', `${g.extra.nextRoundInSeconds} s`]);
      }
    }
    return html`<div class="kv">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</div>`;
  }

  function renderPanel() {
    const g = gameViewOf(active);
    if (!g) return;
    const isDokoncz = g.game === 'dokoncz';
    panel.innerHTML = html`
      <div class="grid grid-main-side mb-16">
        <div class="card">
          <div class="card-header"><div><div class="card-title">${g.meta.icon} ${g.meta.name} — konfiguracja</div><div class="card-subtitle">${g.meta.description}</div></div></div>
          <form id="game-form" novalidate>
            ${configFields(g)}
            <div class="form-actions">
              <button type="button" class="btn btn-secondary" id="game-reset">${ui.icon('refresh', 15)} Reset stanu gry</button>
              <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz ustawienia gry</button>
            </div>
          </form>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('activity', 15)} Bieżący stan gry</div></div><span class="badge ${g.config.enabled && g.config.channelId ? 'badge-success' : 'badge-muted'}">${g.config.enabled ? (g.config.channelId ? 'Aktywna' : 'Brak kanału') : 'Wyłączona'}</span></div>
            ${stateSummary(g)}
            <div class="hint mt-12">Ostatnia zmiana stanu: ${g.updatedAt ? ui.fmtDateTime(g.updatedAt) : '—'}. Stan jest zapisany w bazie SQLite i wraca po restarcie bota.</div>
          </div>
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Zasady i moderacja</div></div></div>
            <ul class="callout-list">
              <li>Bot ignoruje własne wiadomości i wiadomości innych botów.</li>
              <li>Błędne wpisy są usuwane po ${g.config.errorDeleteSeconds} s, a poprawne zostają w historii kanału.</li>
              <li>Moderatorzy z wyjątkiem (${g.config.moderatorBypass ? 'włączony' : 'wyłączony'}) nie psują gry swoimi wiadomościami.</li>
              <li>Każdy ruch i błąd trafia do historii gry widocznej poniżej.</li>
            </ul>
          </div>
        </div>
      </div>

      ${isDokoncz ? html`
        <div class="card mb-16">
          <div class="card-header"><div><div class="card-title">Baza tekstów „Dokończ tekst”</div><div class="card-subtitle">Prompty administratora. Aktywne teksty są losowane do rund (z pominięciem poprzedniego). Możesz też uruchomić rundę z wybranym tekstem.</div></div><button type="button" class="btn btn-sm btn-primary" id="prompt-add">${ui.icon('plus', 14)} Dodaj tekst</button></div>
          <div id="prompts-list"></div>
        </div>` : ''}

      <div class="card">
        <div class="card-header"><div><div class="card-title">Historia gry — ${g.meta.name}</div><div class="card-subtitle" id="game-history-summary">Wczytywanie…</div></div></div>
        <form id="game-history-filter" class="filter-bar mb-12">
          <div class="filter-field"><label for="gh-correct">Wynik</label><select id="gh-correct" name="correct">${ui.selectOptions([{ value: '1', label: 'Poprawne' }, { value: '0', label: 'Błędne / odrzucone' }], historyState.correct, { placeholder: 'Wszystkie' })}</select></div>
          <div class="filter-field"><label for="gh-action">Akcja</label><input id="gh-action" name="action" type="text" placeholder="np. move, error, round_start" value="${historyState.action}" /></div>
          <div class="filter-actions"><button type="submit" class="btn btn-primary">${ui.icon('filter', 15)} Filtruj</button><button type="button" class="btn btn-secondary" id="gh-reset">Wyczyść</button></div>
        </form>
        <div id="game-history">${ui.loadingBlock()}</div>
        <div id="game-history-pagination"></div>
      </div>`.toString();

    const form = panel.querySelector('#game-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.clearFieldError(form);
      const fd = new FormData(form);
      const payload = {
        enabled: form.querySelector('[name="enabled"]').checked,
        channelId: String(fd.get('channelId') || '') || null,
        errorMessage: String(fd.get('errorMessage') || ''),
        errorDeleteSeconds: Number(fd.get('errorDeleteSeconds')),
        moderatorBypass: form.querySelector('[name="moderatorBypass"]').checked,
      };
      if (g.game === 'jamnik') {
        payload.minLength = Number(fd.get('minLength'));
        payload.allowRepeatedWords = form.querySelector('[name="allowRepeatedWords"]').checked;
      } else if (g.game === 'skojarzenia') {
        payload.mode = String(fd.get('mode') || 'manual');
        payload.unrelatedMessage = String(fd.get('unrelatedMessage') || '');
      } else if (g.game === 'liczenie') {
        payload.preventSameUserTwice = form.querySelector('[name="preventSameUserTwice"]').checked;
        payload.milestones = String(fd.get('milestones') || '').split(/[\s,;]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n > 0);
      } else if (g.game === 'dokoncz') {
        payload.responseTimeSeconds = Number(fd.get('responseTimeSeconds'));
        payload.autoNextDelaySeconds = Number(fd.get('autoNextDelaySeconds'));
        payload.autoNext = form.querySelector('[name="autoNext"]').checked;
        payload.successMessage = String(fd.get('successMessage') || '');
        payload.timeoutMessage = String(fd.get('timeoutMessage') || '');
      }
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const res = await ctx.api.patch(`/games/${g.game}`, payload);
        data = { games: res.games, ai: res.ai, channels: res.channels };
        ui.toast(`Zapisano ustawienia gry ${g.meta.name}.`, 'success');
        if (res.warning) ui.toast(res.warning, 'warning');
        renderTabs();
        renderPanel();
      } catch (error) {
        ui.showFieldError(form, error.message);
        btn.disabled = false;
      }
    });

    panel.querySelector('#game-reset').addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      const msg = g.game === 'dokoncz'
        ? 'Zresetować stan gry i rozpocząć nową rundę?'
        : 'Zresetować stan gry? Licznik i ostatnie słowo zostaną wyczyszczone.';
      if (!window.confirm(msg)) return;
      btn.disabled = true;
      try {
        const res = await ctx.api.post(`/games/${g.game}/reset`, {});
        data = { games: res.games, ai: res.ai, channels: res.channels };
        ui.toast(res.message || 'Stan gry został zresetowany.', 'success');
        renderTabs();
        renderPanel();
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    });

    if (isDokoncz) {
      renderPrompts(g);
      panel.querySelector('#prompt-add').addEventListener('click', () => openPromptModal(null));
    }
    bindHistory(g);
  }

  function renderTabs() {
    view.querySelectorAll('[data-game-tab]').forEach((btn) => {
      const key = btn.dataset.gameTab;
      const g = gameViewOf(key);
      btn.classList.toggle('active', key === active);
      if (g) {
        const sub = btn.querySelector('.game-tab-text span');
        if (sub) sub.textContent = `${g.config.channelId ? `#${channels.find((c) => c.id === g.config.channelId)?.name || 'kanał'}` : 'brak kanału'} • ${g.config.enabled ? 'włączona' : 'wyłączona'}`;
      }
    });
  }

  function renderPrompts(g) {
    const listEl = panel.querySelector('#prompts-list');
    const prompts = g.prompts || [];
    if (!prompts.length) {
      listEl.innerHTML = html`<div class="hint">Brak tekstów. Dodaj pierwszy prompt, aby gra „Dokończ tekst” mogła losować rundy.</div>`.toString();
      return;
    }
    listEl.innerHTML = html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Początek tekstu</th><th>Akceptowane dokończenia</th><th>Status</th><th></th></tr></thead><tbody>
      ${prompts.map((p) => html`<tr>
        <td><strong>${p.prompt}</strong></td>
        <td>${(p.expected || []).length ? html`<div class="usage-chips">${p.expected.map((e) => html`<span class="usage-chip">${e}</span>`)}</div>` : html`<span class="muted">dowolne poprawne (ocena AI/ręczna)</span>`}</td>
        <td>${p.active ? ui.badge('Aktywny', 'badge-success') : ui.badge('Wyłączony', 'badge-muted')}</td>
        <td><div class="table-actions">
          <button type="button" class="btn btn-sm btn-secondary" data-prompt-start="${p.id}" ${p.active ? '' : ui.raw('disabled')} title="Rozpocznij rundę z tym tekstem">${ui.icon('play', 13)} Uruchom</button>
          <button type="button" class="btn btn-sm btn-secondary" data-prompt-edit="${p.id}">${ui.icon('edit', 13)}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-prompt-del="${p.id}" title="Usuń">${ui.icon('trash', 13)}</button>
        </div></td>
      </tr>`)}
    </tbody></table></div>`.toString();
    listEl.querySelectorAll('[data-prompt-edit]').forEach((btn) => btn.addEventListener('click', () => {
      const p = prompts.find((x) => x.id === Number(btn.dataset.promptEdit));
      if (p) openPromptModal(p);
    }));
    listEl.querySelectorAll('[data-prompt-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const p = prompts.find((x) => x.id === Number(btn.dataset.promptDel));
      if (!p) return;
      if (!window.confirm(`Usunąć tekst „${p.prompt.slice(0, 60)}…”?`)) return;
      btn.disabled = true;
      try {
        await ctx.api.del(`/games/dokoncz/prompts/${p.id}`);
        ui.toast('Tekst został usunięty.', 'success');
        await reloadGames();
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    }));
    listEl.querySelectorAll('[data-prompt-start]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!window.confirm('Rozpocząć nową rundę z tym tekstem? Obecna runda zostanie zastąpiona.')) return;
      btn.disabled = true;
      try {
        const res = await ctx.api.post('/games/dokoncz/reset', { promptId: Number(btn.dataset.promptStart) });
        data = { games: res.games, ai: res.ai, channels: res.channels };
        ui.toast(res.message || 'Rozpoczęto rundę.', 'success');
        renderTabs();
        renderPanel();
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    }));
  }

  function openPromptModal(prompt) {
    const modal = ui.modal({
      title: prompt ? 'Edytuj tekst „Dokończ tekst”' : 'Nowy tekst „Dokończ tekst”',
      body: html`<form id="prompt-form" novalidate>
        <div class="field"><label for="pf-prompt">Początek tekstu</label><textarea id="pf-prompt" name="prompt" rows="3" maxlength="500" placeholder="Np. Gdy w Milanówku pada deszcz, …">${prompt?.prompt || ''}</textarea><span class="hint">Tekst widoczny dla graczy. Od 3 do 500 znaków.</span></div>
        <div class="field mt-12"><label for="pf-expected">Akceptowane dokończenia (opcjonalnie)</label><textarea id="pf-expected" name="expected" rows="3" placeholder="Jedno dokończenie na linię">${(prompt?.expected || []).join('\n')}</textarea><span class="hint">Maks. 10 wariantów. Jeśli puste, bot ocenia odpowiedź elastycznie (AI lub ręcznie).</span></div>
        <label class="check-item mt-12"><input type="checkbox" id="pf-active" ${!prompt || prompt.active ? ui.raw('checked') : ''} /><span>Aktywny — może być losowany do rund</span></label>
      </form>`,
      footer: html`<button type="button" class="btn btn-secondary" data-close>Anuluj</button><button type="submit" form="prompt-form" class="btn btn-primary">${ui.icon('save', 15)} Zapisz tekst</button>`,
    });
    const form = modal.el.querySelector('#prompt-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.clearFieldError(form);
      const payload = {
        prompt: form.querySelector('#pf-prompt').value.trim(),
        expected: form.querySelector('#pf-expected').value.split(/\n|\|/).map((v) => v.trim()).filter(Boolean),
        active: form.querySelector('#pf-active').checked,
      };
      if (payload.prompt.length < 3) return ui.showFieldError(form, 'Początek tekstu musi mieć co najmniej 3 znaki.');
      const btn = modal.el.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        if (prompt) await ctx.api.patch(`/games/dokoncz/prompts/${prompt.id}`, payload);
        else await ctx.api.post('/games/dokoncz/prompts', payload);
        modal.close();
        ui.toast(prompt ? 'Tekst został zaktualizowany.' : 'Tekst został dodany.', 'success');
        await reloadGames();
      } catch (error) {
        ui.showFieldError(form, error.message);
        btn.disabled = false;
      }
    });
  }

  async function reloadGames() {
    data = await ctx.api.get('/games');
    renderTabs();
    renderPanel();
  }

  function bindHistory(g) {
    const historyEl = panel.querySelector('#game-history');
    const pagEl = panel.querySelector('#game-history-pagination');
    const summaryEl = panel.querySelector('#game-history-summary');
    const filterForm = panel.querySelector('#game-history-filter');

    async function loadHistory(page = 1) {
      historyState.page = page;
      historyEl.innerHTML = ui.loadingBlock().toString();
      let res;
      try {
        res = await ctx.api.get(`/games/${g.game}/history`, { page, limit: 15, correct: historyState.correct, action: historyState.action });
      } catch (error) {
        historyEl.innerHTML = ui.errorBlock(error.message).toString();
        pagEl.innerHTML = '';
        return;
      }
      summaryEl.textContent = `Znaleziono ${ui.fmtNumber(res.total)} wpisów.`;
      if (!res.items.length) {
        historyEl.innerHTML = html`<div class="table-wrap"><div class="table-empty">Brak historii dla tej gry i filtrów.</div></div>`.toString();
      } else {
        historyEl.innerHTML = html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Data</th><th>Gracz</th><th>Akcja</th><th>Wpis</th><th>Wynik</th><th>Szczegóły</th></tr></thead><tbody>
          ${res.items.map((h) => {
            const details = Object.entries(h.details || {}).filter(([, v]) => v !== null && v !== undefined && v !== '');
            return html`<tr>
              <td class="nowrap"><span class="strong">${ui.fmtDateTime(h.created_at)}</span><span class="cell-sub">${ui.fmtRelative(h.created_at)}</span></td>
              <td>${h.user_id ? html`<a class="user-name" href="#/users/${h.user_id}">${h.user_display_name || h.user_username || h.user_id}</a>` : html`<span class="muted">system</span>`}</td>
              <td><span class="chip">${h.action}</span></td>
              <td>${h.input ? html`<span class="mono">${h.input}</span>` : html`<span class="muted">—</span>`}</td>
              <td>${h.correct ? ui.badge('Poprawne', 'badge-success') : ui.badge('Błędne', 'badge-danger')}</td>
              <td>${details.length ? html`<details class="details-json"><summary>${details.length} pól</summary><ul>${details.map(([k, v]) => html`<li><strong>${k}:</strong> ${typeof v === 'object' ? JSON.stringify(v) : String(v)}</li>`)}</ul></details>` : html`<span class="muted">—</span>`}</td>
            </tr>`;
          })}
        </tbody></table></div>`.toString();
      }
      pagEl.innerHTML = ui.pagination(res.page, res.totalPages, res.total, 'wpisów').toString();
      pagEl.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => loadHistory(Number(btn.dataset.page))));
    }

    filterForm.addEventListener('submit', (event) => {
      event.preventDefault();
      historyState.correct = panel.querySelector('#gh-correct').value;
      historyState.action = panel.querySelector('#gh-action').value.trim();
      loadHistory(1);
    });
    panel.querySelector('#gh-reset').addEventListener('click', () => {
      filterForm.reset();
      historyState.correct = '';
      historyState.action = '';
      loadHistory(1);
    });
    loadHistory(1);
  }

  view.querySelectorAll('[data-game-tab]').forEach((btn) => btn.addEventListener('click', () => {
    active = btn.dataset.gameTab;
    historyState.page = 1;
    historyState.correct = '';
    historyState.action = '';
    renderTabs();
    renderPanel();
  }));

  renderPanel();
}
