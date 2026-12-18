import { ui } from '../ui.js';

const STYLES = ['Primary', 'Secondary', 'Success', 'Danger'];
const STYLE_COLORS = { Primary: '#5865F2', Secondary: '#4E5058', Success: '#248046', Danger: '#DA373C' };

function emptyState() {
  return {
    embed: {
      title: '',
      description: '',
      color: '#F5B642',
      author: { name: '', url: '', icon_url: '' },
      footer: { text: '', icon_url: '' },
      image: '',
      thumbnail: '',
      timestamp: null,
      fields: [],
    },
    buttons: [],
  };
}

function normalizeState(data) {
  const base = emptyState();
  const e = data?.embed || {};
  base.embed = {
    ...base.embed,
    ...e,
    color: e.color || '#F5B642',
    author: { name: '', url: '', icon_url: '', ...(e.author || {}) },
    footer: { text: '', icon_url: '', ...(e.footer || {}) },
    fields: Array.isArray(e.fields) ? e.fields.map((f) => ({ name: f.name || '', value: f.value || '', inline: Boolean(f.inline) })) : [],
    timestamp: e.timestamp || null,
  };
  base.buttons = Array.isArray(data?.buttons)
    ? data.buttons.map((b) => ({ type: b.type === 'role' ? 'role' : 'link', label: b.label || '', url: b.url || '', roleId: b.roleId || '', style: STYLES.includes(b.style) ? b.style : 'Secondary' }))
    : [];
  return base;
}

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let templates = [];
  try {
    templates = (await ctx.api.get('/embeds')).templates || [];
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  await ctx.refreshMeta({ silent: true });
  const channels = (ctx.meta?.channels || []).filter((c) => c.sendable);
  const roles = ctx.meta?.roles || [];
  const channelOptions = channels.map((c) => ({ value: c.id, label: `#${c.name}${c.category ? ` — ${c.category}` : ''}` }));
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));

  let state = emptyState();
  let currentId = null;

  view.innerHTML = html`
    ${ui.pageHead('Embed Builder', 'Buduj wiadomości z embedem, polami, przyciskami linków i ról. Podgląd po prawej wygląda jak wiadomość na Discordzie. Szablony zapisują się w bazie panelu.', html`
      <button type="button" class="btn btn-secondary" id="em-new">${ui.icon('plus', 15)} Nowy szablon</button>
      <button type="button" class="btn btn-primary" id="em-save">${ui.icon('save', 16)} Zapisz szablon</button>`)}
    <div class="grid grid-main-side">
      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <div class="card">
          <div class="card-header"><div><div class="card-title">Treść embeda</div><div class="card-subtitle">Pola oznaczone jako wymagane przez Discord mają limity: tytuł 256, opis 4096, pole 256/1024, stopka 2048, autor 256. Łącznie teksty do 6000 znaków.</div></div></div>
          <div class="form-grid">
            <div class="field span-2"><label for="em-name">Nazwa szablonu</label><input id="em-name" type="text" maxlength="80" placeholder="Np. Ogłoszenie rekrutacyjne" /></div>
            <div class="field span-2"><label for="em-title">Tytuł</label><input id="em-title" type="text" maxlength="256" placeholder="Tytuł embeda" /></div>
            <div class="field span-2"><label for="em-desc">Opis</label><textarea id="em-desc" rows="5" maxlength="4096" placeholder="Treść wiadomości. Obsługuje Markdown Discorda."></textarea></div>
            <div class="field"><label for="em-color">Kolor</label><div class="color-field"><input id="em-color" type="color" value="#F5B642" /><input id="em-color-hex" type="text" maxlength="7" value="#F5B642" /></div></div>
            <div class="field"><label for="em-image">Obraz główny (URL)</label><input id="em-image" type="url" maxlength="1000" placeholder="https://…" /></div>
            <div class="field"><label for="em-thumb">Miniaturka (URL)</label><input id="em-thumb" type="url" maxlength="1000" placeholder="https://…" /></div>
            <div class="field"><label for="em-author-name">Autor — nazwa</label><input id="em-author-name" type="text" maxlength="256" placeholder="Np. California Records" /></div>
            <div class="field"><label for="em-author-url">Autor — link</label><input id="em-author-url" type="url" maxlength="1000" placeholder="https://…" /></div>
            <div class="field"><label for="em-author-icon">Autor — ikona (URL)</label><input id="em-author-icon" type="url" maxlength="1000" placeholder="https://…" /></div>
            <div class="field"><label for="em-footer">Stopka</label><input id="em-footer" type="text" maxlength="2048" placeholder="Tekst stopki" /></div>
            <div class="field"><label for="em-footer-icon">Stopka — ikona (URL)</label><input id="em-footer-icon" type="url" maxlength="1000" placeholder="https://…" /></div>
            <div class="field span-2">
              <label class="check-item" style="width:fit-content"><input type="checkbox" id="em-ts-enabled" /><span>Pokaż datę i godzinę w stopce</span></label>
              <input id="em-ts" type="datetime-local" class="mt-8" disabled />
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Pola embeda</div><div class="card-subtitle">Do 25 pól. Pole inline układa się w kolumnach obok innych pól inline.</div></div><button type="button" class="btn btn-sm btn-secondary" id="em-add-field">${ui.icon('plus', 14)} Dodaj pole</button></div>
          <div id="em-fields"></div>
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Przyciski pod wiadomością</div><div class="card-subtitle">Linki otwierają adres w przeglądarce. Przyciski ról nadają lub zdejmują rolę po kliknięciu (bot musi móc zarządzać rolą). Maks. 25 przycisków.</div></div><button type="button" class="btn btn-sm btn-secondary" id="em-add-button">${ui.icon('plus', 14)} Dodaj przycisk</button></div>
          <div id="em-buttons"></div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card">
          <div class="card-header"><div><div class="card-title">Podgląd na żywo</div><div class="card-subtitle">Tak wiadomość zobaczą członkowie serwera.</div></div></div>
          <div id="em-preview"></div>
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Wyślij na Discord</div><div class="card-subtitle">Wiadomość zostanie wysłana od razu przez bota.</div></div></div>
          <div class="field"><label for="em-channel">Kanał</label><select id="em-channel">${ui.selectOptions(channelOptions, '', { placeholder: 'Wybierz kanał…' })}</select></div>
          <button type="button" class="btn btn-primary btn-lg btn-block mt-12" id="em-send">${ui.icon('send', 16)} Wyślij wiadomość</button>
          <div class="hint mt-8">Bot musi mieć na kanale uprawnienia „Wyślij wiadomości” i „Osadź linki”.</div>
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Zapisane szablony</div><div class="card-subtitle" id="em-templates-count"></div></div></div>
          <div id="em-templates"></div>
        </div>
      </div>
    </div>`.toString();

  const $ = (sel) => view.querySelector(sel);
  const fieldsEl = $('#em-fields');
  const buttonsEl = $('#em-buttons');
  const previewEl = $('#em-preview');
  const templatesEl = $('#em-templates');

  function renderFields() {
    if (!state.embed.fields.length) {
      fieldsEl.innerHTML = html`<div class="hint">Brak pól. Dodaj pole, aby pokazać np. termin, nagrodę lub link.</div>`.toString();
      return;
    }
    fieldsEl.innerHTML = html`<div class="repeat-list">${state.embed.fields.map((f, i) => html`
      <div class="repeat-row" data-field-row="${i}">
        <div class="repeat-row-head"><strong>Pole ${i + 1}</strong><button type="button" class="btn btn-sm btn-ghost" data-remove-field="${i}">${ui.icon('trash', 14)} Usuń</button></div>
        <div class="form-grid">
          <div class="field"><label>Nazwa</label><input type="text" maxlength="256" data-field="${i}" data-prop="name" value="${f.name}" placeholder="Nazwa pola" /></div>
          <div class="field"><label>Treść</label><input type="text" maxlength="1024" data-field="${i}" data-prop="value" value="${f.value}" placeholder="Treść pola" /></div>
          <div class="field span-2"><label class="check-item" style="width:fit-content"><input type="checkbox" data-field="${i}" data-prop="inline" ${f.inline ? ui.raw('checked') : ''} /><span>Pole inline (obok innych)</span></label></div>
        </div>
      </div>`)}</div>`.toString();
    fieldsEl.querySelectorAll('[data-remove-field]').forEach((btn) => btn.addEventListener('click', () => {
      state.embed.fields.splice(Number(btn.dataset.removeField), 1);
      renderFields();
      renderPreview();
    }));
  }

  function renderButtons() {
    if (!state.buttons.length) {
      buttonsEl.innerHTML = html`<div class="hint">Brak przycisków. Możesz dodać link (np. do strony) albo przycisk roli.</div>`.toString();
      return;
    }
    buttonsEl.innerHTML = html`<div class="repeat-list">${state.buttons.map((b, i) => html`
      <div class="repeat-row">
        <div class="repeat-row-head"><strong>Przycisk ${i + 1}</strong><button type="button" class="btn btn-sm btn-ghost" data-remove-button="${i}">${ui.icon('trash', 14)} Usuń</button></div>
        <div class="form-grid">
          <div class="field"><label>Typ</label><select data-button="${i}" data-prop="type">${ui.selectOptions([{ value: 'link', label: 'Link (otwiera adres)' }, { value: 'role', label: 'Rola (nadaje / zdejmuje)' }], b.type)}</select></div>
          <div class="field"><label>Etykieta</label><input type="text" maxlength="80" data-button="${i}" data-prop="label" value="${b.label}" placeholder="Np. Wejdź na stronę" /></div>
          ${b.type === 'link'
            ? html`<div class="field span-2"><label>Adres URL</label><input type="url" maxlength="1000" data-button="${i}" data-prop="url" value="${b.url}" placeholder="https://…" /></div>`
            : html`<div class="field"><label>Rola</label><select data-button="${i}" data-prop="roleId">${ui.selectOptions(roleOptions, b.roleId, { placeholder: 'Wybierz rolę…' })}</select></div><div class="field"><label>Styl</label><select data-button="${i}" data-prop="style">${ui.selectOptions(STYLES.map((s) => ({ value: s, label: s })), b.style)}</select></div>`}
        </div>
      </div>`)}</div>`.toString();
    buttonsEl.querySelectorAll('[data-remove-button]').forEach((btn) => btn.addEventListener('click', () => {
      state.buttons.splice(Number(btn.dataset.removeButton), 1);
      renderButtons();
      renderPreview();
    }));
  }

  function renderPreview() {
    const e = state.embed;
    const color = /^#[0-9a-fA-F]{6}$/.test(e.color || '') ? e.color : '#F5B642';
    const hasEmbed = Boolean(e.title || e.description || e.fields.length || e.image || e.thumbnail || e.author?.name || e.footer?.text);
    const fields = e.fields.filter((f) => f.name.trim() || f.value.trim());
    const ts = e.timestamp ? new Date(e.timestamp) : null;
    const tsText = ts && !Number.isNaN(ts.getTime()) ? ts.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '';
    previewEl.innerHTML = html`
      <div class="discord-preview">
        <div class="discord-msg">
          <div class="discord-msg-avatar">CR</div>
          <div class="discord-msg-body">
            <div class="discord-msg-head"><strong>California Records</strong><span class="bot-tag">BOT</span><time>dziś</time></div>
            ${hasEmbed ? html`
              <div class="discord-embed" style="border-left-color:${color}">
                <div class="d-embed-grid">
                  <div class="d-embed-main">
                    ${e.author?.name ? html`<div class="d-embed-author">${e.author.icon_url ? html`<img src="${e.author.icon_url}" alt="" />` : ''}<span>${e.author.name}</span></div>` : ''}
                    ${e.title ? html`<div class="d-embed-title">${e.title}</div>` : ''}
                    ${e.description ? html`<div class="d-embed-desc">${e.description}</div>` : ''}
                    ${fields.length ? html`<div class="d-embed-fields">${fields.map((f) => html`<div class="d-embed-field ${f.inline ? 'inline' : ''}"><div class="d-embed-field-name">${f.name || '\u00A0'}</div><div class="d-embed-field-value">${f.value || '\u00A0'}</div></div>`)}</div>` : ''}
                    ${/^https?:\/\//i.test(e.image || '') ? html`<img class="d-embed-image" src="${e.image}" alt="" />` : ''}
                    ${e.footer?.text || tsText ? html`<div class="d-embed-footer">${e.footer?.icon_url ? html`<img src="${e.footer.icon_url}" alt="" />` : ''}<span>${e.footer?.text || ''}${e.footer?.text && tsText ? ' • ' : ''}${tsText}</span></div>` : ''}
                  </div>
                  ${/^https?:\/\//i.test(e.thumbnail || '') ? html`<img class="d-embed-thumb" src="${e.thumbnail}" alt="" />` : ''}
                </div>
              </div>` : html`<div class="d-empty">Wypełnij tytuł, opis lub dodaj pole, aby zobaczyć podgląd.</div>`}
            ${state.buttons.length ? html`<div class="d-buttons">${state.buttons.map((b) => html`<span class="d-button" style="background:${b.type === 'link' ? '#4E5058' : STYLE_COLORS[b.style] || '#4E5058'}">${b.label || 'Przycisk'}</span>`)}</div>` : ''}
          </div>
        </div>
      </div>`.toString();
  }

  function renderTemplates() {
    $('#em-templates-count').textContent = templates.length ? `${templates.length} zapisanych szablonów` : 'Brak zapisanych szablonów';
    if (!templates.length) {
      templatesEl.innerHTML = html`<div class="hint">Uzupełnij kreator i kliknij „Zapisz szablon”, aby móc go później edytować lub wysłać ponownie.</div>`.toString();
      return;
    }
    templatesEl.innerHTML = html`<div class="template-list">${templates.map((t) => html`
      <div class="template-item ${t.id === currentId ? 'active' : ''}">
        <div class="template-info"><strong>${t.name}</strong><span>${ui.fmtDateTime(t.updated_at)}${t.created_by_tag ? ` • ${t.created_by_tag}` : ''}</span></div>
        <div class="template-actions">
          <button type="button" class="btn btn-sm btn-secondary" data-tpl-load="${t.id}">Wczytaj</button>
          <button type="button" class="btn btn-sm btn-ghost" data-tpl-dup="${t.id}" title="Duplikuj">${ui.icon('copy', 14)}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-tpl-del="${t.id}" title="Usuń">${ui.icon('trash', 14)}</button>
        </div>
      </div>`)}</div>`.toString();
    templatesEl.querySelectorAll('[data-tpl-load]').forEach((btn) => btn.addEventListener('click', () => {
      const t = templates.find((x) => x.id === Number(btn.dataset.tplLoad));
      if (!t) return;
      currentId = t.id;
      state = normalizeState(t.data);
      $('#em-name').value = t.name;
      syncFormFromState();
      renderAll();
      ui.toast(`Wczytano szablon „${t.name}”.`, 'info');
    }));
    templatesEl.querySelectorAll('[data-tpl-dup]').forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await ctx.api.post(`/embeds/templates/${btn.dataset.tplDup}/duplicate`, {});
        templates = (await ctx.api.get('/embeds')).templates || [];
        renderTemplates();
        ui.toast('Szablon został zduplikowany.', 'success');
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    }));
    templatesEl.querySelectorAll('[data-tpl-del]').forEach((btn) => btn.addEventListener('click', async () => {
      const t = templates.find((x) => x.id === Number(btn.dataset.tplDel));
      if (!t) return;
      if (!window.confirm(`Usunąć szablon „${t.name}”? Tej operacji nie można cofnąć.`)) return;
      btn.disabled = true;
      try {
        await ctx.api.del(`/embeds/templates/${t.id}`);
        if (currentId === t.id) currentId = null;
        templates = (await ctx.api.get('/embeds')).templates || [];
        renderTemplates();
        ui.toast('Szablon został usunięty.', 'success');
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    }));
  }

  function syncFormFromState() {
    const e = state.embed;
    $('#em-title').value = e.title || '';
    $('#em-desc').value = e.description || '';
    $('#em-color').value = /^#[0-9a-fA-F]{6}$/.test(e.color || '') ? e.color : '#F5B642';
    $('#em-color-hex').value = e.color || '#F5B642';
    $('#em-image').value = e.image || '';
    $('#em-thumb').value = e.thumbnail || '';
    $('#em-author-name').value = e.author?.name || '';
    $('#em-author-url').value = e.author?.url || '';
    $('#em-author-icon').value = e.author?.icon_url || '';
    $('#em-footer').value = e.footer?.text || '';
    $('#em-footer-icon').value = e.footer?.icon_url || '';
    $('#em-ts-enabled').checked = Boolean(e.timestamp);
    $('#em-ts').disabled = !e.timestamp;
    $('#em-ts').value = toLocalInput(e.timestamp);
  }

  function renderAll() {
    renderFields();
    renderButtons();
    renderPreview();
    renderTemplates();
  }

  const form = view;
  form.addEventListener('input', (event) => {
    const t = event.target;
    if (!t || !t.dataset) return;
    if (t.dataset.field !== undefined && t.dataset.prop) {
      const f = state.embed.fields[Number(t.dataset.field)];
      if (f) f[t.dataset.prop] = t.type === 'checkbox' ? t.checked : t.value;
      renderPreview();
      return;
    }
    if (t.dataset.button !== undefined && t.dataset.prop) {
      const b = state.buttons[Number(t.dataset.button)];
      if (b) b[t.dataset.prop] = t.value;
      renderPreview();
      return;
    }
    switch (t.id) {
      case 'em-title': state.embed.title = t.value; break;
      case 'em-desc': state.embed.description = t.value; break;
      case 'em-color': state.embed.color = t.value.toUpperCase(); $('#em-color-hex').value = state.embed.color; break;
      case 'em-color-hex':
        state.embed.color = t.value;
        if (/^#[0-9a-fA-F]{6}$/.test(t.value.trim())) $('#em-color').value = t.value.trim();
        break;
      case 'em-image': state.embed.image = t.value; break;
      case 'em-thumb': state.embed.thumbnail = t.value; break;
      case 'em-author-name': state.embed.author.name = t.value; break;
      case 'em-author-url': state.embed.author.url = t.value; break;
      case 'em-author-icon': state.embed.author.icon_url = t.value; break;
      case 'em-footer': state.embed.footer.text = t.value; break;
      case 'em-footer-icon': state.embed.footer.icon_url = t.value; break;
      case 'em-ts-enabled':
        state.embed.timestamp = t.checked ? new Date().toISOString() : null;
        $('#em-ts').disabled = !t.checked;
        $('#em-ts').value = toLocalInput(state.embed.timestamp);
        break;
      case 'em-ts':
        state.embed.timestamp = t.value ? new Date(t.value).toISOString() : null;
        break;
      default: return;
    }
    renderPreview();
  });

  form.addEventListener('change', (event) => {
    const t = event.target;
    if (!t || !t.dataset) return;
    if (t.dataset.button !== undefined && t.dataset.prop === 'type') {
      const b = state.buttons[Number(t.dataset.button)];
      if (b) {
        b.type = t.value === 'role' ? 'role' : 'link';
        renderButtons();
        renderPreview();
      }
    }
  });

  $('#em-add-field').addEventListener('click', () => {
    if (state.embed.fields.length >= 25) {
      ui.toast('Embed może mieć maksymalnie 25 pól.', 'error');
      return;
    }
    state.embed.fields.push({ name: '', value: '', inline: false });
    renderFields();
    renderPreview();
  });
  $('#em-add-button').addEventListener('click', () => {
    if (state.buttons.length >= 25) {
      ui.toast('Wiadomość może mieć maksymalnie 25 przycisków.', 'error');
      return;
    }
    state.buttons.push({ type: 'link', label: '', url: '', roleId: '', style: 'Secondary' });
    renderButtons();
    renderPreview();
  });

  $('#em-new').addEventListener('click', () => {
    currentId = null;
    state = emptyState();
    $('#em-name').value = '';
    syncFormFromState();
    renderAll();
    ui.toast('Nowy, pusty szablon.', 'info');
  });

  $('#em-save').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    const name = $('#em-name').value.trim();
    if (!name) {
      ui.toast('Podaj nazwę szablonu.', 'error');
      $('#em-name').focus();
      return;
    }
    const payload = { name, data: { embed: state.embed, buttons: state.buttons } };
    btn.disabled = true;
    try {
      const res = currentId
        ? await ctx.api.patch(`/embeds/templates/${currentId}`, payload)
        : await ctx.api.post('/embeds/templates', payload);
      currentId = res.template.id;
      templates = (await ctx.api.get('/embeds')).templates || [];
      renderTemplates();
      ui.toast(currentId ? 'Szablon został zapisany.' : 'Szablon został utworzony.', 'success');
    } catch (error) {
      ui.toast(error.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  $('#em-send').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    const channelId = $('#em-channel').value;
    if (!channelId) {
      ui.toast('Wybierz kanał, na który wysłać wiadomość.', 'error');
      return;
    }
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.innerHTML = html`<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> Wysyłam…`.toString();
    try {
      const res = await ctx.api.post('/embeds/send', { channelId, data: { embed: state.embed, buttons: state.buttons } });
      ui.toast(`Wiadomość wysłana na Discord (ID: ${res.messageId}).`, 'success');
    } catch (error) {
      ui.toast(error.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = old;
    }
  });

  syncFormFromState();
  renderAll();
}
