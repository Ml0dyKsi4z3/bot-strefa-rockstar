import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let settings;
  let presets;
  try {
    const res = await ctx.api.get('/settings/welcome');
    settings = res.settings;
    presets = res.presets || [];
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const channels = (ctx.meta?.channels || []).filter((c) => c.sendable);
  const roles = ctx.meta?.roles || [];
  const channelOptions = channels.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` }));
  const autoSet = new Set(settings.autoRoles || []);
  const guildName = ctx.meta?.guild?.name || 'California Records';
  const memberCount = ctx.meta?.guild?.memberCount || ctx.meta?.bot?.guild?.memberCount || 0;

  const embedFields = (prefix, embed) => html`
    <div class="form-grid">
      <div class="field span-2"><label for="${prefix}-title">Tytuł embeda</label><input id="${prefix}-title" type="text" maxlength="256" value="${embed.title || ''}" placeholder="Np. Witaj, {username}!" /></div>
      <div class="field span-2"><label for="${prefix}-description">Opis embeda</label><textarea id="${prefix}-description" rows="4" maxlength="2000" placeholder="Treść powitania…">${embed.description || ''}</textarea></div>
      <div class="field"><label for="${prefix}-color">Kolor embeda</label><div class="color-field"><input id="${prefix}-color" type="color" value="${/^#[0-9a-fA-F]{6}$/.test(embed.color || '') ? embed.color : '#F5B642'}" /><input id="${prefix}-color-hex" type="text" maxlength="7" value="${embed.color || '#F5B642'}" /></div></div>
      <div class="field"><label for="${prefix}-image">Obraz główny (URL)</label><input id="${prefix}-image" type="url" maxlength="1000" value="${embed.image || ''}" placeholder="https://…" /></div>
      <div class="field"><label for="${prefix}-thumbnail">Miniaturka (URL lub {avatar})</label><input id="${prefix}-thumbnail" type="text" maxlength="1000" value="${embed.thumbnail || ''}" placeholder="{avatar} lub https://…" /></div>
      <div class="field"><label for="${prefix}-footer">Stopka</label><input id="${prefix}-footer" type="text" maxlength="256" value="${embed.footer || ''}" placeholder="California Records • {memberCount} osób" /></div>
    </div>`;

  view.innerHTML = html`
    ${ui.pageHead('Powitania i role', 'Konfigurowalne powitania, pożegnania, embed z grafiką i zmiennymi oraz automatyczne role dla nowych członków. Podgląd po prawej aktualizuje się na bieżąco.', html`<button type="submit" form="welcome-settings-form" class="btn btn-primary">${ui.icon('save', 16)} Zapisz zmiany</button>`)}
    <form id="welcome-settings-form" novalidate>
      <div class="card mb-16">
        <div class="card-header">
          <div><div class="card-title">Powitanie nowego członka</div><div class="card-subtitle">Wysyłane, gdy użytkownik dołączy do serwera. Kanał musi być tekstowy i widoczny dla bota.</div></div>
          <label class="switch" title="Włącz lub wyłącz powitania"><input type="checkbox" id="welcome-enabled" ${settings.enabled ? ui.raw('checked') : ''} /><span></span></label>
        </div>
        ${presets.length ? html`<div class="mb-16"><div class="field-label mb-8">Gotowe szablony powitań</div><div class="btn-row">${presets.map((p) => html`<button type="button" class="btn btn-sm btn-secondary" data-preset="${p.id}" title="${p.description}">${ui.icon('star', 13)} ${p.name}</button>`)}</div></div>` : ''}
        <div class="grid grid-2">
          <div>
            <div class="form-grid">
              <div class="field"><label for="welcome-channel">Kanał powitalny</label><select id="welcome-channel">${ui.selectOptions(channelOptions, settings.channelId || '', { placeholder: 'Wybierz kanał…' })}</select></div>
              <div class="field"><label for="welcome-delete">Usuń powitanie po (sekundy)</label><input id="welcome-delete" type="number" min="0" max="86400" value="${settings.deleteAfterSeconds || 0}" /><span class="hint">0 = wiadomość zostaje na stałe.</span></div>
              <div class="field span-2"><label for="welcome-content">Treść wiadomości (poza embedem, opcjonalnie)</label><textarea id="welcome-content" rows="2" maxlength="800" placeholder="Np. Siema {user}!">${settings.content || ''}</textarea></div>
            </div>
            <div class="divider"></div>
            ${embedFields('welcome', settings.embed || {})}
          </div>
          <div>
            <div class="field-label mb-8">Podgląd na żywo</div>
            <div id="welcome-preview"></div>
          </div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div><div class="card-title">Pożegnanie przy opuszczeniu serwera</div><div class="card-subtitle">Osobna wiadomość i embed. Nie jest wysyłana, gdy użytkownik zostanie zbanowany? Jest — bot wysyła pożegnanie przy każdym opuszczeniu, jeśli kanał jest ustawiony.</div></div>
          <label class="switch" title="Włącz lub wyłącz pożegnania"><input type="checkbox" id="leave-enabled" ${settings.leave?.enabled ? ui.raw('checked') : ''} /><span></span></label>
        </div>
        <div class="grid grid-2">
          <div>
            <div class="form-grid">
              <div class="field"><label for="leave-channel">Kanał pożegnań</label><select id="leave-channel">${ui.selectOptions(channelOptions, settings.leave?.channelId || '', { placeholder: 'Wybierz kanał…' })}</select></div>
              <div class="field span-2"><label for="leave-content">Treść wiadomości (poza embedem, opcjonalnie)</label><textarea id="leave-content" rows="2" maxlength="800" placeholder="Np. Do zobaczenia, {username}!">${settings.leave?.content || ''}</textarea></div>
            </div>
            <div class="divider"></div>
            ${embedFields('leave', settings.leave?.embed || {})}
          </div>
          <div>
            <div class="field-label mb-8">Podgląd na żywo</div>
            <div id="leave-preview"></div>
          </div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header"><div><div class="card-title">Automatyczne role dla nowych członków</div><div class="card-subtitle">Bot nada te role przy dołączeniu, niezależnie od ról za poziomy. Role muszą być poniżej najwyższej roli bota i nie mogą być zarządzane przez integracje.</div></div></div>
        ${roles.length
          ? html`<div class="checkbox-grid">${roles.map((r) => html`
              <label class="check-item ${autoSet.has(r.id) ? 'checked' : ''}" title="${r.assignable ? 'Bot może nadać tę rolę' : 'Bot nie może zarządzać tą rolą (hierarchia lub rola integracji)'}">
                <input type="checkbox" name="autoRoles" value="${r.id}" ${autoSet.has(r.id) ? ui.raw('checked') : ''} ${r.assignable ? '' : ui.raw('disabled')} />
                <span class="dot" style="background:${r.color || '#8B8E99'}"></span><span>${r.name}${r.assignable ? '' : ' (poza zasięgiem bota)'}</span>
              </label>`)}</div>`
          : html`<div class="hint">Brak listy ról — bot jest offline, a panel nie ma zapisanej kopii. Odśwież po połączeniu bota.</div>`}
      </div>

      <div class="card card-flat mb-16">
        <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Dostępne zmienne</div><div class="card-subtitle">Działają w tytule, opisie, stopce, treści wiadomości oraz w miniaturce (np. {avatar}).</div></div></div>
        <div class="placeholder-list">
          <code>{user}</code><code>{mention}</code><code>{username}</code><code>{tag}</code><code>{id}</code><code>{avatar}</code><code>{server}</code><code>{memberCount}</code>
        </div>
        <div class="hint mt-8">Nieznane zmienne zostaną wyświetlone dosłownie. Obraz główny i miniaturka są wysyłane tylko wtedy, gdy po podstawieniu zmiennych są poprawnym adresem http(s).</div>
      </div>
      <div class="form-actions" style="border-top:none;padding-top:0">
        <button type="button" class="btn btn-secondary" id="welcome-test">Wyślij testowe powitanie</button>
        <button type="button" class="btn btn-secondary" id="leave-test">Wyślij testowe pożegnanie</button>
        <button type="button" class="btn btn-secondary" id="welcome-reload">Przywróć zapisane</button>
        <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz powitania i role</button>
      </div>
      <div class="hint">Test wysyła wiadomość na Discord z zapisanymi ustawieniami (najpierw zapisz zmiany). Jeśli coś jest nie tak, panel pokaże dokładny powód.</div>
    </form>`.toString();

  const form = view.querySelector('#welcome-settings-form');
  const sample = {
    user: '@Nowy Gracz',
    mention: '@Nowy Gracz',
    username: 'Nowy Gracz',
    tag: 'nowy_gracz',
    id: '100000000000000001',
    avatar: 'https://cdn.discordapp.com/embed/avatars/0.png',
    server: guildName,
    memberCount: String(memberCount || '0'),
  };
  const renderTpl = (text) => String(text || '').replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(sample, k) ? sample[k] : m));
  const val = (id) => form.querySelector(`#${id}`)?.value ?? '';

  function previewHtml(prefix) {
    const content = renderTpl(val(`${prefix}-content`)).trim();
    const title = renderTpl(val(`${prefix}-title`)).trim();
    const desc = renderTpl(val(`${prefix}-description`)).trim();
    const footer = renderTpl(val(`${prefix}-footer`)).trim();
    const rawColor = val(`${prefix}-color-hex`).trim();
    const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#F5B642';
    const image = renderTpl(val(`${prefix}-image`)).trim();
    const thumb = renderTpl(val(`${prefix}-thumbnail`)).trim();
    const hasEmbed = Boolean(title || desc || image);
    return html`
      <div class="discord-preview">
        <div class="discord-msg">
          <div class="discord-msg-avatar">CR</div>
          <div class="discord-msg-body">
            <div class="discord-msg-head"><strong>California Records</strong><span class="bot-tag">BOT</span><time>dziś</time></div>
            ${content ? html`<div class="d-embed-desc" style="margin-bottom:6px">${content}</div>` : ''}
            ${hasEmbed ? html`
              <div class="discord-embed" style="border-left-color:${color}">
                <div class="d-embed-grid">
                  <div class="d-embed-main">
                    ${title ? html`<div class="d-embed-title">${title}</div>` : ''}
                    ${desc ? html`<div class="d-embed-desc">${desc}</div>` : ''}
                  </div>
                  ${/^https?:\/\//i.test(thumb) ? html`<img class="d-embed-thumb" src="${thumb}" alt="" />` : ''}
                </div>
                ${/^https?:\/\//i.test(image) ? html`<img class="d-embed-image" src="${image}" alt="" />` : ''}
                ${footer ? html`<div class="d-embed-footer">${footer}</div>` : ''}
              </div>` : ''}
            ${!content && !hasEmbed ? html`<div class="d-empty">Wiadomość będzie pusta — dodaj treść lub embed.</div>` : ''}
          </div>
        </div>
      </div>`;
  }

  function updatePreviews() {
    view.querySelector('#welcome-preview').innerHTML = previewHtml('welcome').toString();
    view.querySelector('#leave-preview').innerHTML = previewHtml('leave').toString();
  }

  function bindColor(prefix) {
    const color = form.querySelector(`#${prefix}-color`);
    const hex = form.querySelector(`#${prefix}-color-hex`);
    color.addEventListener('input', () => {
      hex.value = color.value.toUpperCase();
      updatePreviews();
    });
    hex.addEventListener('input', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(hex.value.trim())) color.value = hex.value.trim();
      updatePreviews();
    });
  }
  bindColor('welcome');
  bindColor('leave');

  form.querySelectorAll('.check-item input').forEach((cb) => cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)));
  form.addEventListener('input', updatePreviews);
  form.addEventListener('change', updatePreviews);

  form.querySelectorAll('[data-preset]').forEach((btn) => btn.addEventListener('click', () => {
    const preset = presets.find((p) => p.id === btn.dataset.preset);
    if (!preset) return;
    const e = preset.embed || {};
    form.querySelector('#welcome-title').value = e.title || '';
    form.querySelector('#welcome-description').value = e.description || '';
    form.querySelector('#welcome-color').value = /^#[0-9a-fA-F]{6}$/.test(e.color || '') ? e.color : '#F5B642';
    form.querySelector('#welcome-color-hex').value = e.color || '#F5B642';
    form.querySelector('#welcome-image').value = e.image || '';
    form.querySelector('#welcome-thumbnail').value = e.thumbnail || '';
    form.querySelector('#welcome-footer').value = e.footer || '';
    updatePreviews();
    ui.toast(`Wczytano szablon „${preset.name}”. Zapisz, aby go użyć.`, 'info');
  }));

  view.querySelector('#welcome-reload').addEventListener('click', () => render(view, ctx));

  for (const [btnId, kind] of [['welcome-test', 'welcome'], ['leave-test', 'leave']]) {
    const btn = view.querySelector(`#${btnId}`);
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await ctx.api.post('/welcome/test', { kind });
        ui.toast(res.message || 'Wysłano wiadomość testową.', 'success');
      } catch (error) {
        ui.toast(error.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const colorW = val('welcome-color-hex').trim();
    const colorL = val('leave-color-hex').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(colorW) || !/^#[0-9a-fA-F]{6}$/.test(colorL)) {
      ui.showFieldError(form, 'Kolory embedów muszą mieć format #RRGGBB (np. #F5B642).');
      return;
    }
    const fd = new FormData(form);
    const payload = {
      enabled: form.querySelector('#welcome-enabled').checked,
      channelId: val('welcome-channel') || null,
      content: val('welcome-content'),
      deleteAfterSeconds: Number(val('welcome-delete') || 0),
      embed: {
        title: val('welcome-title'),
        description: val('welcome-description'),
        color: colorW.toUpperCase(),
        image: val('welcome-image').trim(),
        thumbnail: val('welcome-thumbnail').trim(),
        footer: val('welcome-footer'),
      },
      leave: {
        enabled: form.querySelector('#leave-enabled').checked,
        channelId: val('leave-channel') || null,
        content: val('leave-content'),
        embed: {
          title: val('leave-title'),
          description: val('leave-description'),
          color: colorL.toUpperCase(),
          image: val('leave-image').trim(),
          thumbnail: val('leave-thumbnail').trim(),
          footer: val('leave-footer'),
        },
      },
      autoRoles: fd.getAll('autoRoles').map(String),
    };
    if (!Number.isFinite(payload.deleteAfterSeconds) || payload.deleteAfterSeconds < 0 || payload.deleteAfterSeconds > 86400) {
      ui.showFieldError(form, 'Czas usuwania powitania musi wynosić od 0 do 86400 sekund.');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.patch('/settings/welcome', payload);
      ui.toast('Ustawienia powitań i ról zostały zapisane.', 'success');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });

  updatePreviews();
}
