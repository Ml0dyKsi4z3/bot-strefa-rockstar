import { ui } from '../ui.js';
import { roleBadgeClass } from '../labels.js';

function permissionGroups(catalog) {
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
              <label class="check-item" title="${perm.desc}">
                <input type="checkbox" name="perm" value="${perm.key}" />
                <span>${perm.label}</span>
              </label>`,
          )}
        </div>
      </div>`,
  );
}

function selectedPermissions(bodyEl) {
  return [...bodyEl.querySelectorAll('input[name="perm"]:checked')].map((cb) => cb.value);
}

function applyRoleSelection(bodyEl, role, catalog) {
  const owner = role?.key === 'OWNER';
  const selected = new Set(owner ? catalog.map((p) => p.key) : role?.permissions || []);
  bodyEl.querySelectorAll('input[name="perm"]').forEach((cb) => {
    cb.checked = selected.has(cb.value);
    cb.disabled = owner;
    cb.closest('.check-item')?.classList.toggle('checked', cb.checked);
  });
  const note = bodyEl.querySelector('[data-owner-note]');
  if (note) note.hidden = !owner;
  const hint = bodyEl.querySelector('[data-perms-hint]');
  if (hint) {
    hint.textContent = owner
      ? 'Właściciel zawsze ma pełny dostęp do całego panelu.'
      : 'Domyślnie zaznaczone są uprawnienia roli. Możesz je zmienić indywidualnie dla tego konta.';
  }
}

function openAccountModal({ api, account, roles, catalog, onSaved }) {
  const isEdit = Boolean(account);
  const body = ui.html`
    <form id="account-form" novalidate>
      <div class="form-grid">
        <div class="field">
          <label for="acc-username">Login</label>
          <input id="acc-username" name="username" type="text" maxlength="32" autocomplete="off" value="${account?.username || ''}" placeholder="np. jan.kowalski" required />
          <span class="hint">3–32 znaki: litery, cyfry, kropka, podkreślenie, myślnik.</span>
        </div>
        <div class="field">
          <label for="acc-display">Nazwa wyświetlana</label>
          <input id="acc-display" name="displayName" type="text" maxlength="60" autocomplete="off" value="${account?.displayName || ''}" placeholder="np. Jan Kowalski" />
        </div>
        <div class="field">
          <label for="acc-discord">ID konta Discord (opcjonalnie)</label>
          <input id="acc-discord" name="discordId" type="text" maxlength="20" inputmode="numeric" autocomplete="off" value="${account?.discordId || ''}" placeholder="17–20 cyfr" />
          <span class="hint">Używane jako wykonawca akcji bota i w audycie. Możesz zostawić puste.</span>
        </div>
        ${isEdit
          ? ''
          : ui.html`<div class="field">
              <label for="acc-password">Hasło</label>
              <input id="acc-password" name="password" type="password" maxlength="256" autocomplete="new-password" placeholder="Minimum 10 znaków" required />
              <span class="hint">Hasło zostanie zapisane wyłącznie jako hash scrypt.</span>
            </div>`}
      </div>
      <div class="field mt-12">
        <label for="acc-role">Rola (poziom uprawnień)</label>
        <select id="acc-role" name="roleId">
          ${ui.selectOptions(
            roles.map((r) => ({ value: r.id, label: `${r.name}${r.key ? '' : ' (własna)'}` })),
            account?.role?.id || '',
          )}
        </select>
      </div>
      ${isEdit
        ? ''
        : ui.html`<label class="check-item mt-12"><input type="checkbox" name="mustChangePassword" checked /><span>Wymuś zmianę hasła przy pierwszym logowaniu</span></label>`}
      <div class="field mt-12">
        <label>Uprawnienia</label>
        <span class="hint" data-perms-hint>Domyślnie zaznaczone są uprawnienia roli. Możesz je zmienić indywidualnie dla tego konta.</span>
        <div class="alert alert-info mt-12" data-owner-note hidden>${ui.icon('crown', 16)}<div>Właściciel zawsze ma pełny dostęp do całego panelu.</div></div>
        <div class="perm-groups">${permissionGroups(catalog)}</div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-cancel>Anuluj</button>
        <button type="submit" class="btn btn-primary">${ui.icon('save', 16)} ${isEdit ? 'Zapisz zmiany' : 'Utwórz konto'}</button>
      </div>
    </form>`;

  return ui.openModal({
    title: isEdit ? `Edytuj konto: ${account.username}` : 'Nowe konto panelu',
    wide: true,
    body,
    onMount(bodyEl, close) {
      const form = bodyEl.querySelector('#account-form');
      const roleSelect = bodyEl.querySelector('#acc-role');
      const roleById = (id) => roles.find((r) => String(r.id) === String(id));
      applyRoleSelection(bodyEl, isEdit ? account.role : roleById(roleSelect.value) || roles.find((r) => r.key === 'HELPER') || roles[0], catalog);
      roleSelect.addEventListener('change', () => applyRoleSelection(bodyEl, roleById(roleSelect.value), catalog));
      bodyEl.querySelectorAll('input[name="perm"]').forEach((cb) =>
        cb.addEventListener('change', () => cb.closest('.check-item')?.classList.toggle('checked', cb.checked)),
      );
      bodyEl.querySelector('[data-cancel]').addEventListener('click', () => close());
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.clearFieldError(form);
        const fd = new FormData(form);
        const role = roleById(fd.get('roleId'));
        const payload = {
          username: String(fd.get('username') || '').trim(),
          displayName: String(fd.get('displayName') || '').trim(),
          discordId: String(fd.get('discordId') || '').trim(),
          roleId: Number(fd.get('roleId')),
        };
        if (!isEdit) {
          payload.password = String(fd.get('password') || '');
          payload.mustChangePassword = Boolean(form.querySelector('[name="mustChangePassword"]')?.checked);
        }
        if (role?.key !== 'OWNER') payload.permissions = selectedPermissions(bodyEl);
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          if (isEdit) await api.patch(`/accounts/${account.id}`, payload);
          else await api.post('/accounts', payload);
          close();
          await onSaved(isEdit ? 'Zmiany konta zostały zapisane.' : 'Konto zostało utworzone.');
        } catch (error) {
          ui.showFieldError(form, error.message);
          btn.disabled = false;
        }
      });
    },
  });
}

function openPasswordModal({ api, account, onSaved }) {
  const body = ui.html`
    <form id="reset-password-form" novalidate>
      <p class="modal-text">Ustaw nowe hasło dla konta <strong>${account.username}</strong>. Wszystkie sesje tego konta zostaną unieważnione.</p>
      <div class="field">
        <label for="reset-password">Nowe hasło</label>
        <input id="reset-password" name="password" type="password" minlength="10" maxlength="256" autocomplete="new-password" placeholder="Minimum 10 znaków" required />
        <span class="hint">Hasło zostanie zapisane wyłącznie jako hash scrypt.</span>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-cancel>Anuluj</button>
        <button type="submit" class="btn btn-primary">${ui.icon('lock', 16)} Resetuj hasło</button>
      </div>
    </form>`;
  return ui.openModal({
    title: `Reset hasła: ${account.username}`,
    body,
    onMount(bodyEl, close) {
      const form = bodyEl.querySelector('#reset-password-form');
      bodyEl.querySelector('[data-cancel]').addEventListener('click', () => close());
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.clearFieldError(form);
        const password = String(new FormData(form).get('password') || '');
        if (password.length < 10) {
          ui.showFieldError(form, 'Hasło musi mieć co najmniej 10 znaków.');
          return;
        }
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await api.post(`/accounts/${account.id}/password`, { password, forceChange: true });
          close();
          await onSaved(res.message || 'Hasło zostało zresetowane.');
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
  let accounts;
  let roles;
  let catalog;
  try {
    const [accRes, roleRes] = await Promise.all([ctx.api.get('/accounts'), ctx.api.get('/accounts/roles')]);
    accounts = accRes.items || [];
    roles = roleRes.roles || [];
    catalog = roleRes.permissionsCatalog || [];
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }

  const canEdit = ctx.can('accounts.edit');
  const canDelete = ctx.can('accounts.delete');
  const canCreate = ctx.can('accounts.create');
  const onlineCount = accounts.filter((a) => a.isActive && a.online).length;

  const rows = accounts
    .map((account) => {
      const targetOwner = account.roleKey === 'OWNER';
      const manageable = canEdit && (ctx.me.isOwner || !targetOwner);
      const deletable = canDelete && (ctx.me.isOwner || !targetOwner);
      const status = !account.isActive
        ? html`<span class="badge badge-danger">Zablokowane</span>`
        : account.online
          ? html`<span class="badge badge-success">Online • ${account.activeSessions} ${account.activeSessions === 1 ? 'sesja' : 'sesje'}</span>`
          : account.activeSessions > 0
            ? html`<span class="badge badge-info">Aktywne • ${account.activeSessions} ${account.activeSessions === 1 ? 'sesja' : 'sesje'}</span>`
            : html`<span class="badge badge-muted">Aktywne</span>`;
      return html`
        <tr>
          <td>
            <div class="user-cell">
              ${ui.avatar({ avatarUrl: null, displayName: account.displayName || account.username }, 36)}
              <div class="user-cell-text">
                <span class="user-name">${account.displayName || account.username}</span>
                <span class="user-sub">@${account.username}</span>
              </div>
            </div>
          </td>
          <td><span class="badge ${roleBadgeClass(account.role)}">${account.roleName}</span></td>
          <td>${status}${account.disabledReason ? html`<span class="cell-sub">${account.disabledReason}</span>` : ''}</td>
          <td>${ui.fmtDateTime(account.createdAt)}</td>
          <td>${account.lastLoginAt ? html`${ui.fmtDateTime(account.lastLoginAt)}<span class="cell-sub">${ui.fmtRelative(account.lastLoginAt)}</span>` : html`<span class="muted">Nigdy</span>`}</td>
          <td>
            <div class="table-actions">
              ${manageable
                ? html`<button type="button" class="btn btn-icon btn-ghost" data-account-action="edit" data-id="${account.id}" title="Edytuj konto i uprawnienia">${ui.icon('edit', 16)}</button>
                   <button type="button" class="btn btn-icon btn-ghost" data-account-action="password" data-id="${account.id}" title="Resetuj hasło">${ui.icon('lock', 16)}</button>
                   <button type="button" class="btn btn-icon btn-ghost" data-account-action="logout" data-id="${account.id}" title="Wyloguj ze wszystkich urządzeń">${ui.icon('logout', 16)}</button>
                   <button type="button" class="btn btn-icon btn-ghost" data-account-action="block" data-id="${account.id}" title="${account.isActive ? 'Zablokuj konto' : 'Odblokuj konto'}">${ui.icon(account.isActive ? 'ban' : 'unlock', 16)}</button>`
                : ''}
              ${deletable
                ? html`<button type="button" class="btn btn-icon btn-ghost btn-ghost-danger" data-account-action="delete" data-id="${account.id}" title="Usuń konto">${ui.icon('trash', 16)}</button>`
                : ''}
            </div>
          </td>
        </tr>`;
    })
    .join('');

  view.innerHTML = html`
    ${ui.pageHead(
      'Użytkownicy panelu',
      'Każda osoba z administracji ma własne konto. Konta tworzy wyłącznie właściciel lub osoba z uprawnieniami do zarządzania kontami.',
      canCreate ? html`<button type="button" class="btn btn-primary" id="account-create">${ui.icon('plus', 16)} Nowe konto</button>` : '',
    )}
    <div class="grid grid-4 mb-16">
      ${ui.statCard({ label: 'Wszystkie konta', value: accounts.length, iconName: 'users', color: '#F5B642' })}
      ${ui.statCard({ label: 'Aktywne', value: accounts.filter((a) => a.isActive).length, iconName: 'shield', color: '#34D399' })}
      ${ui.statCard({ label: 'Online teraz', value: onlineCount, iconName: 'activity', color: '#60A5FA' })}
      ${ui.statCard({ label: 'Zablokowane', value: accounts.filter((a) => !a.isActive).length, iconName: 'ban', color: '#EF445F' })}
    </div>
    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Konto</th>
              <th>Ranga</th>
              <th>Status</th>
              <th>Utworzono</th>
              <th>Ostatnie logowanie</th>
              <th style="text-align:right">Zarządzanie</th>
            </tr>
          </thead>
          <tbody>
            ${ui.raw(rows) || html`<tr><td colspan="6"><div class="table-empty">Brak kont panelu.</div></td></tr>`}
          </tbody>
        </table>
      </div>
      <p class="hint mt-12">Online = konto ma aktywną sesję i było aktywne w panelu w ciągu ostatnich 15 minut. Sesje wygasają automatycznie po ${ctx.me ? '' : ''}okresie bezczynności ustawionym w konfiguracji.</p>
    </div>`.toString();

  const reload = async (message) => {
    if (message) ui.toast(message, 'success');
    await render(view, ctx);
  };

  view.querySelector('#account-create')?.addEventListener('click', () => {
    openAccountModal({ api: ctx.api, account: null, roles, catalog, onSaved: reload });
  });

  view.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-account-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const account = accounts.find((a) => a.id === id);
    if (!account) return;
    const action = btn.dataset.accountAction;

    if (action === 'edit') {
      openAccountModal({ api: ctx.api, account, roles, catalog, onSaved: reload });
      return;
    }
    if (action === 'password') {
      openPasswordModal({ api: ctx.api, account, onSaved: reload });
      return;
    }
    if (action === 'logout') {
      const ok = await ui.confirmDialog({
        title: 'Wyloguj ze wszystkich urządzeń',
        message: `Wylogować konto „${account.username}” ze wszystkich urządzeń? Użytkownik będzie musiał zalogować się ponownie.`,
        confirmText: 'Wyloguj',
        danger: false,
      });
      if (!ok) return;
      try {
        const res = await ctx.api.post(`/accounts/${account.id}/logout-all`, {});
        await reload(res.message);
      } catch (error) {
        ui.toast(error.message, 'error');
      }
      return;
    }
    if (action === 'block') {
      if (account.isActive) {
        const ok = await ui.confirmDialog({
          title: 'Zablokuj konto',
          message: `Zablokować konto „${account.username}”? Użytkownik zostanie natychmiast wylogowany i nie będzie mógł się zalogować.`,
          confirmText: 'Zablokuj',
        });
        if (!ok) return;
        try {
          await ctx.api.post(`/accounts/${account.id}/block`, { blocked: true });
          await reload(`Konto „${account.username}” zostało zablokowane.`);
        } catch (error) {
          ui.toast(error.message, 'error');
        }
      } else {
        try {
          await ctx.api.post(`/accounts/${account.id}/block`, { blocked: false });
          await reload(`Konto „${account.username}” zostało odblokowane.`);
        } catch (error) {
          ui.toast(error.message, 'error');
        }
      }
      return;
    }
    if (action === 'delete') {
      const ok = await ui.confirmDialog({
        title: 'Usuń konto',
        message: `Trwale usunąć konto „${account.username}” (${account.roleName})? Tej operacji nie można cofnąć. Historia działań konta pozostanie w dzienniku.`,
        confirmText: 'Usuń konto',
      });
      if (!ok) return;
      try {
        const res = await ctx.api.del(`/accounts/${account.id}`);
        await reload(res.message || 'Konto zostało usunięte.');
      } catch (error) {
        ui.toast(error.message, 'error');
      }
    }
  });
}
