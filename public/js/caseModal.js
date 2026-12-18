import { ui } from './ui.js';

const META_LABELS = {
  dmSent: 'DM dostarczona',
  durationMinutes: 'Czas (minuty)',
  durationDays: 'Czas (dni)',
  deleteMessageDays: 'Usunięto wiadomości (dni)',
  roleNames: 'Role',
  skipped: 'Pominięte',
  revokedBy: 'Uchylone przez',
  expiredBy: 'Wygaszone przez',
  expiredAt: 'Wygasło',
  unbannedBy: 'Unban przez',
};

function metadataRows(meta) {
  const entries = Object.entries(meta || {}).filter(([, value]) => value !== null && value !== undefined && value !== '');
  if (!entries.length) return '';
  return entries
    .map(([key, value]) => {
      const label = META_LABELS[key] || key;
      const text = Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'tak' : 'nie') : typeof value === 'number' && key.endsWith('At') ? ui.fmtDateTime(value) : String(value);
      return `<dt>${ui.esc(label)}</dt><dd>${ui.esc(ui.fmtDateTime(Number(value)) !== '—' && /^\d{12,13}$/.test(String(value)) ? ui.fmtDateTime(Number(value)) : text)}</dd>`;
    })
    .join('');
}

export async function openCaseModal(ctx, caseId, { onChange = null } = {}) {
  let detail;
  try {
    detail = await ctx.api.get(`/cases/${caseId}`);
  } catch (error) {
    ui.toast(error.message, 'error');
    return null;
  }

  const bodyHtml = () => {
    const d = detail;
    const c = d;
    const metaRows = metadataRows(c.metadata);
    const notes = d.notes?.length
      ? d.notes
          .map(
            (n) => ui.html`<div class="note-item"><div class="note-head"><strong>${n.author_tag || n.author_id}</strong><span>${ui.fmtDateTime(n.created_at)}</span></div><div class="note-text">${n.text}</div></div>`,
          )
      : ui.html`<p class="muted" style="font-size:12.5px">Brak notatek do tej sprawy.</p>`;
    const canRevoke = c.status === 'active' && ['warn', 'timeout', 'ban'].includes(c.type);
    const expiresText = c.expires_at ? ui.html`${ui.fmtDateTime(c.expires_at)} <span class="muted">(${ui.fmtRelative(c.expires_at)})</span>` : 'nigdy / bez terminu';
    return ui.html`
      <div class="flex items-center justify-between gap-12 wrap mb-16">
        <div class="flex items-center gap-8 wrap">
          ${ui.caseTypeBadge(c.type)} ${ui.caseStatusBadge(c.status, c.expires_at)}
          <button type="button" class="copy-id" data-copy-case title="Skopiuj numer sprawy">${c.case_number || `#${c.id}`} ${ui.icon('copy', 12)}</button>
        </div>
        ${d.user ? ui.html`<button type="button" class="btn btn-sm btn-secondary" data-goto-user>${ui.icon('users', 14)} Karta użytkownika</button>` : ''}
      </div>
      <div class="info-grid mb-16">
        <div class="info-box"><div class="info-label">Użytkownik</div><div class="info-value">${c.user ? ui.userCell({ ...d.user, displayName: d.user.display_name || d.user.username || c.user_tag, id: c.user_id }, { href: null, sub: `@${d.user.username || c.user_id} • ${c.user_id}` }) : c.user_tag}</div></div>
        <div class="info-box"><div class="info-label">Moderator</div><div class="info-value">${ui.userCell({ ...d.moderator, displayName: d.moderator.display_name || d.moderator.username || c.moderator_tag, id: c.moderator_id }, { href: null, sub: c.moderator_id })}</div></div>
        <div class="info-box"><div class="info-label">Data działania</div><div class="info-value">${ui.fmtDateTime(c.created_at)}</div><div class="info-sub">${ui.fmtRelative(c.created_at)}</div></div>
      </div>
      <div class="card card-flat mb-16">
        <div class="kv">
          <dt>Powód</dt><dd>${c.reason || 'Nie podano powodu.'}</dd>
          <dt>Rodzaj kary</dt><dd>${ui.CASE_TYPE_LABELS[c.type] || c.type}</dd>
          <dt>Status</dt><dd>${ui.CASE_STATUS_LABELS[c.status] || c.status}</dd>
          <dt>Wygasa</dt><dd>${expiresText}</dd>
          <dt>Źródło</dt><dd>${{ discord: 'Komenda Discord', panel: 'Panel WWW', system: 'System' }[c.source] || c.source}</dd>
          ${c.revoked_at ? ui.html`<dt>Uchylono</dt><dd>${ui.fmtDateTime(c.revoked_at)}${c.revoke_reason ? ` • ${c.revoke_reason}` : ''}</dd>` : ''}
          ${metaRows}
        </div>
      </div>
      <div class="card card-flat">
        <div class="card-header" style="margin-bottom:10px"><div><div class="card-title">Notatki do sprawy</div><div class="card-subtitle">Widoczne dla administracji panelu.</div></div></div>
        ${notes}
        <div class="field mt-12">
          <label for="case-note-input">Dodaj notatkę</label>
          <textarea id="case-note-input" rows="2" maxlength="1500" placeholder="Np. użytkownik wyjaśnił sytuację…"></textarea>
        </div>
        <div class="modal-actions">
          ${canRevoke ? ui.html`<button type="button" class="btn btn-danger" data-revoke>${ui.icon('unlock', 15)} Uchyl karę</button>` : ''}
          <button type="button" class="btn btn-primary" data-add-note>${ui.icon('note', 15)} Dodaj notatkę</button>
        </div>
      </div>`;
  };

  let modal;
  const mount = (bodyEl, close) => {
    bodyEl.querySelector('[data-copy-case]')?.addEventListener('click', (event) => {
      ui.copyText(detail.case_number || String(detail.id), 'Skopiowano numer sprawy.');
      event.currentTarget.blur();
    });
    bodyEl.querySelector('[data-goto-user]')?.addEventListener('click', () => {
      close();
      ctx.navigate(`/users/${detail.user_id}`);
    });
    bodyEl.querySelector('[data-add-note]')?.addEventListener('click', async (event) => {
      const input = bodyEl.querySelector('#case-note-input');
      const text = input.value.trim();
      if (!text) {
        ui.toast('Wpisz treść notatki.', 'warning');
        input.focus();
        return;
      }
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        await ctx.api.post(`/cases/${detail.id}/notes`, { text });
        ui.toast('Dodano notatkę do sprawy.', 'success');
        detail = await ctx.api.get(`/cases/${detail.id}`);
        bodyEl.innerHTML = bodyHtml().toString();
        mount(bodyEl, close);
        if (onChange) onChange();
      } catch (error) {
        ui.toast(error.message, 'error');
        btn.disabled = false;
      }
    });
    bodyEl.querySelector('[data-revoke]')?.addEventListener('click', async () => {
      const reason = await ui.promptDialog({
        title: `Uchylenie kary ${detail.case_number || `#${detail.id}`}`,
        label: 'Powód uchylenia',
        placeholder: 'Np. kara nałożona omyłkowo',
        confirmText: 'Uchyl karę',
        danger: true,
        required: true,
      });
      if (reason === null) return;
      try {
        const result = await ctx.api.post(`/cases/${detail.id}/revoke`, { reason });
        ui.toast(result.message || 'Kara została uchylona.', 'success');
        detail = await ctx.api.get(`/cases/${detail.id}`);
        bodyEl.innerHTML = bodyHtml().toString();
        mount(bodyEl, close);
        if (onChange) onChange();
      } catch (error) {
        ui.toast(error.message, 'error');
      }
    });
  };

  modal = ui.openModal({
    title: `Sprawa ${detail.case_number || `#${detail.id}`}`,
    body: bodyHtml(),
    wide: true,
    onMount: mount,
  });
  return modal;
}
