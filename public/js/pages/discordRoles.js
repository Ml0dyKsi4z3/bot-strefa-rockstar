import { ui } from '../ui.js';

function selectedKeysFromBitfield(bitfield, catalog) {
  let bits = 0n;
  try {
    bits = BigInt(String(bitfield ?? '0'));
  } catch {
    bits = 0n;
  }
  const out = new Set();
  for (const perm of catalog) {
    if ((bits & BigInt(perm.bit)) !== 0n) out.add(perm.key);
  }
  return out;
}

function permissionGroups(catalog, selected) {
  const groups = new Map();
  for (const perm of catalog) {
    if (!groups.has(perm.group)) groups.set(perm.group, []);
    groups.get(perm.group).push(perm);
  }
  return [...groups.entries()].map(
    ([group, items]) => ui.html`
      <div class="perm-group">
        <div class="perm-group-title">${group}</div>
        <div class="checkbox-grid">
          ${items.map(
            (perm) => ui.html`
              <label class="check-item ${selected.has(perm.key) ? 'checked' : ''}" title="${perm.desc}">
                <input type="checkbox" name="dperm" value="${perm.key}" ${selected.has(perm.key) ? ui.raw('checked') : ''} />
                <span>${perm.label}</span>
              </label>`,
          )}
        </div>
      </div>`,
  );
}

function openRoleModal({ api, role, catalog, onSaved }) {
  const isEdit = Boolean(role);
  const selected = isEdit ? selectedKeysFromBitfield(role.permissions, catalog) : new Set(['ViewChannel', 'SendMessages', 'ReadMessageHistory']);
  const color = role?.color && /^#[0-9a-fA-F]{6}$/.test(role.color) ? role.color : '#F5B642';
  const body = ui.html`
    <form id="discord-role-form" novalidate>
      <div class="form-grid">
        <div class="field">
          <label for="dr-name">Nazwa roli</label>
          <input id="dr-name" name="name" type="text" maxlength="100" autocomplete="off" value="${role?.name || ''}" placeholder="np. Ekipa" required />
        </div>
        <div class="field">
          <label for="dr-color">Kolor</label>
          <div class="color-field">
            <input id="dr-color" name="color" type="color" value="${color}" />
            <input id="dr-color-hex" name="color_hex" type="text" maxlength="7" value="${color.toUpperCase()}" />
          </div>
        </div>
      </div>
      <div class="mt-12" style="display:flex;gap:18px;flex-wrap:wrap">
        <label class="check-item ${role?.hoist ? 'checked' : ''}"><input type="checkbox" name="hoist" ${role?.hoist ? ui.raw('checked') : ''} /><span>Wyświetlaj oddzielnie na liście członków</span></label>
        <label class="check-item ${role?.mentionable ? 'checked' : ''}"><input type="checkbox" name="mentionable" ${role?.mentionable ? ui.raw('checked') : ''} /><span>Można oznaczać rolę (@rola)</span></label>
      </div>
      <div class="field mt-12">
        <label>Uprawnienia roli na Discordzie</label>
        <span class="hint">Zaznacz uprawnienia, które rola ma dostać. Zmiany działają od razu na serwerze Discord.</span>
        <div class="perm-groups">${permissionGroups(catalog, selected)}</div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-cancel>Anuluj</button>
        <button type="submit" class="btn btn-primary">${ui.icon('save', 16)} ${isEdit ? 'Zapisz rolę' : 'Utwórz rolę'}</button>
      </div>
    </form>`;
  return ui.openModal({
    title: isEdit ? `Edytuj rolę Discord: ${role.name}` : 'Nowa rola Discord',
    wide: true,
    body,
    onMount(bodyEl, close) {
      const form = bodyEl.querySelector('#discord-role-form');
      const colorInput = form.querySelector('#dr-color');
      const hexInput = form.querySelector('#dr-color-hex');
      colorInput.addEventListener('input', () => { hexInput.value = colorInput.value.toUpperCase(); });
      hexInput.addEventListener('input', () => {
        const value = hexInput.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(value)) colorInput.value = value;
      });
      bodyEl.querySelectorAll('input[type="checkbox"]').forEach((cb) =>
        cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)),
      );
      bodyEl.querySelector('[data-cancel]').addEventListener('click', () => close());
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.clearFieldError(form);
        const payload = {
          name: String(form.querySelector('[name="name"]').value || '').trim(),
          color: String(hexInput.value || '').trim().toUpperCase(),
          hoist: Boolean(form.querySelector('[name="hoist"]').checked),
          mentionable: Boolean(form.querySelector('[name="mentionable"]').checked),
          permissions: [...bodyEl.querySelectorAll('input[name="dperm"]:checked')].map((cb) => cb.value),
        };
        if (!payload.name) return ui.showFieldError(form, 'Podaj nazwę roli.');
        if (!/^#[0-9a-fA-F]{6}$/.test(payload.color)) return ui.showFieldError(form, 'Kolor musi mieć format #RRGGBB.');
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          if (isEdit) await api.patch(`/discord-roles/${role.id}`, payload);
          else await api.post('/discord-roles', payload);
          close();
          await onSaved(isEdit ? `Rola „${payload.name}” została zapisana.` : `Rola „${payload.name}” została utworzona na Discordzie.`);
        } catch (error) {
          ui.showFieldError(form, error.message);
          btn.disabled = false;
        }
      });
    },
  });
}

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = ui.loadingBlock().toString();
  let data;
  try {
    data = await ctx.api.get('/discord-roles');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const roles = data.roles || [];
  const catalog = data.permissionsCatalog || [];
  const labelOf = Object.fromEntries(catalog.map((p) => [p.key, p.label]));
  const canManage = ctx.can('discord.roles');

  const rows = roles
    .map((role) => {
      const count = selectedKeysFromBitfield(role.permissions, catalog).size;
      const editable = canManage && role.assignable && !role.managed;
      const isAdmin = selectedKeysFromBitfield(role.permissions, catalog).has('Administrator');
      return html`
        <tr>
          <td><span class="dot" style="background:${role.color || '#8B8E99'}"></span> <strong>${role.name}</strong>${role.hoist ? html` <span class="badge badge-muted">osobno</span>` : ''}${role.mentionable ? html` <span class="badge badge-muted">@oznaczalna</span>` : ''}${isAdmin ? html` <span class="badge badge-danger">Administrator</span>` : ''}</td>
          <td><span class="mono">${role.color || '—'}</span></td>
          <td><span class="badge badge-muted">${count} upr.</span></td>
          <td>${role.managed ? ui.badge('Integracja', 'badge-info') : role.assignable ? ui.badge('Bot zarządza', 'badge-success') : ui.badge('Ponad botem', 'badge-muted')}</td>
          <td><div class="table-actions">${editable ? html`<button type="button" class="btn btn-sm btn-secondary" data-edit-role="${role.id}">${ui.icon('edit', 14)} Edytuj</button>` : html`<span class="muted">—</span>`}</div></td>
        </tr>`;
    })
    .join('');

  view.innerHTML = html`
    ${ui.pageHead(
      'Role Discord',
      'Twórz nowe role na serwerze Discord i edytuj ich uprawnienia bez wchodzenia na Discorda. Bot musi mieć uprawnienie „Zarządzanie rolami” i stać wyżej od edytowanej roli.',
      canManage ? html`<button type="button" class="btn btn-primary" id="dr-create">${ui.icon('plus', 16)} Nowa rola Discord</button>` : '',
    )}
    ${data.botOffline ? html`<div class="alert alert-warning mb-16">${ui.icon('alert', 16)}<div>Bot jest offline — lista ról pochodzi z ostatniego zapisu. Tworzenie i edycja ról wymagają połączenia bota z Discordem.</div></div>` : ''}
    <div class="card">
      <div class="card-header"><div><div class="card-title">Role na serwerze (${roles.length})</div><div class="card-subtitle">Lista ról z Discorda. Role utworzone przez integracje są tylko do odczytu.</div></div></div>
      ${roles.length
        ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Rola</th><th>Kolor</th><th>Uprawnienia</th><th>Zarządzanie przez bota</th><th></th></tr></thead><tbody>${ui.raw(rows)}</tbody></table></div>`
        : ui.emptyState('Brak ról — bot jest offline i panel nie ma zapisanej kopii listy ról.', { iconName: 'shield' })}
      <div class="hint mt-12">${labelOf.Administrator ? '„Administrator” daje pełny dostęp do serwera — nadawaj go tylko zaufanym osobom.' : ''}</div>
    </div>`.toString();

  view.querySelector('#dr-create')?.addEventListener('click', () => {
    openRoleModal({
      api: ctx.api,
      role: null,
      catalog,
      onSaved: async (message) => {
        ui.toast(message, 'success');
        await ctx.refreshMeta({ silent: true });
        await render(view, ctx);
      },
    });
  });

  view.querySelectorAll('[data-edit-role]').forEach((btn) => btn.addEventListener('click', () => {
    const role = roles.find((r) => String(r.id) === String(btn.dataset.editRole));
    if (!role) return;
    openRoleModal({
      api: ctx.api,
      role,
      catalog,
      onSaved: async (message) => {
        ui.toast(message, 'success');
        await ctx.refreshMeta({ silent: true });
        await render(view, ctx);
      },
    });
  }));
}
