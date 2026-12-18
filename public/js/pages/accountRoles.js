import { ui } from '../ui.js';
import { roleBadgeClass } from '../labels.js';

function permissionGroups(catalog, selected = []) {
  const set = new Set(selected);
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
              <label class="check-item ${set.has(perm.key) ? 'checked' : ''}" title="${perm.desc}">
                <input type="checkbox" name="perm" value="${perm.key}" ${set.has(perm.key) ? ui.raw('checked') : ''} />
                <span>${perm.label}</span>
              </label>`,
          )}
        </div>
      </div>`,
  );
}

function openRoleModal({ api, role, catalog, onSaved }) {
  const isEdit = Boolean(role);
  const body = ui.html`
    <form id="role-form" novalidate>
      <div class="field">
        <label for="role-name">Nazwa roli</label>
        <input id="role-name" name="name" type="text" maxlength="40" autocomplete="off" value="${role?.name || ''}" placeholder="np. Moderator czatu" required />
      </div>
      <div class="field mt-12">
        <label for="role-desc">Opis (opcjonalnie)</label>
        <input id="role-desc" name="description" type="text" maxlength="200" autocomplete="off" value="${role?.description || ''}" placeholder="Krótki opis zakresu obowiązków" />
      </div>
      <div class="field mt-12">
        <label>Uprawnienia</label>
        <span class="hint">Zaznacz moduły, do których rola ma mieć dostęp. Uprawnienia są sprawdzane po stronie serwera przy każdym żądaniu.</span>
        <div class="perm-groups">${permissionGroups(catalog, role?.permissions || [])}</div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-cancel>Anuluj</button>
        <button type="submit" class="btn btn-primary">${ui.icon('save', 16)} ${isEdit ? 'Zapisz rolę' : 'Utwórz rolę'}</button>
      </div>
    </form>`;
  return ui.openModal({
    title: isEdit ? `Edytuj rolę: ${role.name}` : 'Nowa rola własna',
    wide: true,
    body,
    onMount(bodyEl, close) {
      const form = bodyEl.querySelector('#role-form');
      bodyEl.querySelectorAll('.check-item input').forEach((cb) =>
        cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)),
      );
      bodyEl.querySelector('[data-cancel]').addEventListener('click', () => close());
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.clearFieldError(form);
        const fd = new FormData(form);
        const payload = {
          name: String(fd.get('name') || '').trim(),
          description: String(fd.get('description') || '').trim(),
          permissions: [...bodyEl.querySelectorAll('input[name="perm"]:checked')].map((cb) => cb.value),
        };
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          if (isEdit) await api.patch(`/accounts/roles/${role.id}`, payload);
          else await api.post('/accounts/roles', payload);
          close();
          await onSaved(isEdit ? 'Rola została zapisana.' : 'Rola została utworzona.');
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
    data = await ctx.api.get('/accounts/roles');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const roles = data.roles || [];
  const catalog = data.permissionsCatalog || [];
  const labelOf = Object.fromEntries(catalog.map((p) => [p.key, p.label]));
  const canManage = ctx.can('accounts.permissions');

  const cards = roles
    .map((role) => {
      const perms = role.permissions || [];
      const preview = perms.slice(0, 8).map((p) => html`<span class="badge badge-muted">${labelOf[p] || p}</span>`);
      const rest = perms.length > 8 ? html`<span class="badge badge-muted">+${perms.length - 8} więcej</span>` : '';
      const editable = canManage && !role.isSystem;
      return html`
        <div class="card role-card">
          <div class="role-card-head">
            <div>
              <div class="role-card-title">
                <span class="badge ${roleBadgeClass(role)}">${role.name}</span>
                <span class="badge ${role.isSystem ? 'badge-info' : 'badge-orange'}">${role.isSystem ? 'Rola systemowa' : 'Rola własna (CUSTOM)'}</span>
              </div>
              <p class="role-card-desc">${role.description || 'Brak opisu.'}</p>
            </div>
            <div class="table-actions">
              ${editable
                ? html`<button type="button" class="btn btn-sm btn-secondary" data-role-action="edit" data-id="${role.id}">${ui.icon('edit', 14)} Edytuj</button>
                   <button type="button" class="btn btn-sm btn-secondary" data-role-action="delete" data-id="${role.id}" ${role.accountsCount > 0 ? ui.raw('disabled title="Rola jest przypisana do kont"') : ''}>${ui.icon('trash', 14)} Usuń</button>`
                : ''}
            </div>
          </div>
          <div class="role-card-meta">
            <span>${ui.icon('users', 14)} Konta: <strong>${role.accountsCount}</strong></span>
            <span>${ui.icon('shield', 14)} Uprawnienia: <strong>${perms.length}/${catalog.length}</strong></span>
          </div>
          <div class="role-perms">${preview}${rest}</div>
        </div>`;
    })
    .join('');

  view.innerHTML = html`
    ${ui.pageHead(
      'Role i uprawnienia',
      'Role systemowe mają stałe zestawy uprawnień. Role własne (CUSTOM) pozwalają tworzyć dowolne zestawy modułów i przypisywać je kontom.',
      canManage ? html`<button type="button" class="btn btn-primary" id="role-create">${ui.icon('plus', 16)} Nowa rola własna</button>` : '',
    )}
    <div class="role-list">${ui.raw(cards)}</div>`.toString();

  const reload = async (message) => {
    if (message) ui.toast(message, 'success');
    await render(view, ctx);
  };

  view.querySelector('#role-create')?.addEventListener('click', () => {
    openRoleModal({ api: ctx.api, role: null, catalog, onSaved: reload });
  });

  view.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-role-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const role = roles.find((r) => r.id === id);
    if (!role) return;
    if (btn.dataset.roleAction === 'edit') {
      openRoleModal({ api: ctx.api, role, catalog, onSaved: reload });
    } else if (btn.dataset.roleAction === 'delete') {
      const ok = await ui.confirmDialog({
        title: 'Usuń rolę',
        message: `Usunąć rolę własną „${role.name}”? Tej operacji nie można cofnąć.`,
        confirmText: 'Usuń rolę',
      });
      if (!ok) return;
      try {
        await ctx.api.del(`/accounts/roles/${role.id}`);
        await reload(`Rola „${role.name}” została usunięta.`);
      } catch (error) {
        ui.toast(error.message, 'error');
      }
    }
  });
}
