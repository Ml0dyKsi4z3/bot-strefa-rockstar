import { ui } from '../ui.js';
import { actionLabel, detailsSummary, roleBadgeClass } from '../labels.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = ui.loadingBlock().toString();
  let data;
  try {
    data = await ctx.api.get('/profile');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const account = data.account;
  const sessions = data.sessions || [];
  const catalog = data.permissionsCatalog || [];
  const ownPerms = new Set(data.permissions || []);
  const otherSessions = sessions.filter((s) => !s.current).length;

  const permGroups = new Map();
  for (const perm of catalog) {
    if (!permGroups.has(perm.group)) permGroups.set(perm.group, []);
    permGroups.get(perm.group).push(perm);
  }
  const permsHtml = account.roleKey === 'OWNER'
    ? html`<div class="alert alert-info">${ui.icon('crown', 16)}<div>Konto właściciela ma pełny dostęp do wszystkich funkcji panelu.</div></div>`
    : [...permGroups.entries()]
        .map(([group, items]) => {
          const granted = items.filter((p) => ownPerms.has(p.key));
          if (!granted.length) return '';
          return html`
            <div class="perm-group">
              <div class="perm-group-title">${group}</div>
              <div class="perm-list">
                ${granted.map((p) => html`<div class="perm-list-item"><span class="perm-yes">${ui.icon('check', 13)}</span><span>${p.label}</span></div>`)}
              </div>
            </div>`;
        })
        .join('');

  const sessionRows = sessions
    .map(
      (s) => html`
        <tr>
          <td>
            <span class="strong">${s.current ? 'To urządzenie' : s.ip || 'Nieznane IP'}</span>
            ${s.current ? html` <span class="badge badge-success">Bieżąca sesja</span>` : ''}
            <span class="cell-sub">${s.userAgent || 'Brak informacji o przeglądarce'}</span>
          </td>
          <td>${ui.fmtDateTime(s.createdAt)}</td>
          <td>${ui.fmtDateTime(s.lastSeenAt)}<span class="cell-sub">${ui.fmtRelative(s.lastSeenAt)}</span></td>
          <td>${ui.fmtDateTime(s.expiresAt)}</td>
        </tr>`,
    )
    .join('');

  const activityRows = (data.activity?.items || [])
    .map((item) => {
      const summary = detailsSummary(item.details);
      return html`
        <tr>
          <td style="white-space:nowrap">${ui.fmtDateTime(item.created_at)}</td>
          <td><span class="strong">${actionLabel(item.action)}</span><span class="cell-sub"><code>${item.action}</code></span></td>
          <td>${item.target_label || item.target_id || '—'}</td>
          <td><span class="badge ${item.result === 'failure' ? 'badge-danger' : 'badge-success'}">${item.result === 'failure' ? 'Niepowodzenie' : 'Sukces'}</span></td>
          <td class="activity-summary" title="${JSON.stringify(item.details || {})}">${summary || '—'}</td>
        </tr>`;
    })
    .join('');

  view.innerHTML = html`
    ${ui.pageHead('Mój profil', 'Zarządzaj swoim hasłem, uprawnieniami i aktywnymi sesjami.')}
    ${ctx.me?.mustChangePassword ? html`<div class="alert alert-warning mb-16">${ui.icon('alert', 18)}<div><strong>Musisz zmienić hasło początkowe.</strong> Zmień hasło poniżej, aby odblokować dostęp do pozostałych sekcji panelu.</div></div>` : ''}
    <div class="grid grid-main-side">
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card">
          <div class="profile-head">
            ${ui.avatar({ avatarUrl: null, displayName: account.displayName || account.username }, 64)}
            <div>
              <div class="profile-name">${account.displayName || account.username}</div>
              <div class="profile-sub">@${account.username} • <span class="badge ${roleBadgeClass(account.role)}">${account.roleName}</span></div>
            </div>
          </div>
          <div class="profile-facts">
            <div><span>Status konta</span><strong>${account.isActive ? 'Aktywne' : 'Zablokowane'}</strong></div>
            <div><span>Konto utworzone</span><strong>${ui.fmtDateTime(account.createdAt)}</strong></div>
            <div><span>Ostatnie logowanie</span><strong>${ui.fmtDateTime(account.lastLoginAt)}</strong></div>
            <div><span>Ostatnia zmiana hasła</span><strong>${ui.fmtDateTime(account.passwordChangedAt)}</strong></div>
            <div><span>ID Discord (akcje bota)</span><strong>${account.discordId || 'Nie ustawiono'}</strong></div>
            <div><span>Aktywne sesje</span><strong>${sessions.length}</strong></div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div class="card-title">${ui.icon('lock', 16)} Zmiana hasła</div></div>
          <form id="profile-password-form" novalidate>
            <div class="field">
              <label for="prof-current">Obecne hasło</label>
              <input id="prof-current" name="currentPassword" type="password" autocomplete="current-password" required />
            </div>
            <div class="form-grid mt-12">
              <div class="field">
                <label for="prof-new">Nowe hasło</label>
                <input id="prof-new" name="newPassword" type="password" minlength="10" maxlength="256" autocomplete="new-password" placeholder="Minimum 10 znaków" required />
              </div>
              <div class="field">
                <label for="prof-confirm">Powtórz nowe hasło</label>
                <input id="prof-confirm" name="confirmPassword" type="password" minlength="10" maxlength="256" autocomplete="new-password" required />
              </div>
            </div>
            <p class="hint mt-8">Po zmianie hasła wszystkie pozostałe sesje zostaną wylogowane. Hasło jest zapisywane wyłącznie jako hash scrypt.</p>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary">${ui.icon('save', 16)} Zmień hasło</button>
            </div>
          </form>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">${ui.icon('activity', 16)} Moje sesje</div>
            <button type="button" class="btn btn-sm btn-secondary" id="profile-logout-others" ${otherSessions === 0 ? ui.raw('disabled') : ''}>${ui.icon('logout', 14)} Wyloguj pozostałe sesje</button>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Urządzenie / IP</th><th>Utworzono</th><th>Ostatnia aktywność</th><th>Wygasa</th></tr></thead>
              <tbody>${ui.raw(sessionRows) || html`<tr><td colspan="4"><div class="table-empty">Brak aktywnych sesji.</div></td></tr>`}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card">
          <div class="card-header"><div class="card-title">${ui.icon('shield', 16)} Moje uprawnienia</div></div>
          <div class="perm-groups">${ui.raw(permsHtml) || html`<p class="hint">Twoje konto nie ma żadnych dodatkowych uprawnień poza dostępem do profilu.</p>`}</div>
        </div>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-header"><div class="card-title">${ui.icon('file', 16)} Historia moich działań</div></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Data</th><th>Działanie</th><th>Cel</th><th>Wynik</th><th>Szczegóły</th></tr></thead>
          <tbody>${ui.raw(activityRows) || html`<tr><td colspan="5"><div class="table-empty">Brak zapisanych działań.</div></td></tr>`}</tbody>
        </table>
      </div>
      <p class="hint mt-12">Pokazano ostatnie ${data.activity?.items?.length || 0} z ${data.activity?.total || 0} wpisów.</p>
    </div>`.toString();

  const reload = async (message) => {
    if (message) ui.toast(message, 'success');
    await render(view, ctx);
  };

  const form = view.querySelector('#profile-password-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const fd = new FormData(form);
    const currentPassword = String(fd.get('currentPassword') || '');
    const newPassword = String(fd.get('newPassword') || '');
    const confirmPassword = String(fd.get('confirmPassword') || '');
    if (!currentPassword || !newPassword) {
      ui.showFieldError(form, 'Wypełnij wszystkie pola hasła.');
      return;
    }
    if (newPassword.length < 10) {
      ui.showFieldError(form, 'Nowe hasło musi mieć co najmniej 10 znaków.');
      return;
    }
    if (newPassword !== confirmPassword) {
      ui.showFieldError(form, 'Nowe hasło i powtórzenie nie są takie same.');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await ctx.api.post('/profile/password', { currentPassword, newPassword });
      await reload(res.message || 'Hasło zostało zmienione.');
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });

  view.querySelector('#profile-logout-others').addEventListener('click', async () => {
    const ok = await ui.confirmDialog({
      title: 'Wyloguj pozostałe sesje',
      message: 'Wylogować wszystkie pozostałe sesje tego konta? Bieżąca sesja zostanie zachowana.',
      confirmText: 'Wyloguj pozostałe',
      danger: false,
    });
    if (!ok) return;
    try {
      const res = await ctx.api.post('/profile/logout-others', {});
      await reload(res.message || 'Pozostałe sesje zostały wylogowane.');
    } catch (error) {
      ui.toast(error.message, 'error');
    }
  });
}
