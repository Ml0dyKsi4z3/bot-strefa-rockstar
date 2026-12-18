import { ui } from '../ui.js';
import { openCaseModal } from '../caseModal.js';
import { openXpModal } from '../xpModal.js';

const TAB_DEFS = [
  { key: 'all', label: 'Wszystkie', icon: 'folder' },
  { key: 'warn', label: 'Ostrzeżenia', icon: 'alert' },
  { key: 'timeout', label: 'Timeouty', icon: 'clock' },
  { key: 'ban', label: 'Bany', icon: 'ban' },
  { key: 'kick', label: 'Kicki', icon: 'logout' },
  { key: 'roles', label: 'Zmiany ról', icon: 'award' },
];

export async function render(view, ctx) {
  const { html } = ui;
  const userId = String(ctx.params.id || '');
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get(`/users/${encodeURIComponent(userId)}`);
  } catch (error) {
    view.innerHTML = html`${ui.pageHead('Karta użytkownika', 'Nie udało się wczytać profilu.')}
      <div class="card">${error.status === 404 ? ui.emptyState(error.message, { iconName: 'users', action: html`<a class="btn btn-secondary" href="#/users">Wróć do listy graczy</a>` }) : ui.errorBlock(error.message)}</div>`.toString();
    return;
  }

  const u = data.user;
  const userForUi = { ...u, id: u.user_id, displayName: u.display_name || u.username, username: u.username, avatarUrl: u.avatarUrl };
  const activePunishments = data.activeCases.filter((c) => ['warn', 'timeout', 'ban'].includes(c.type));
  const reload = () => render(view, ctx);

  const tabsHtml = (activeKey) => {
    const counts = {
      all: data.cases.length,
      warn: data.warnings.length,
      timeout: data.timeouts.length,
      ban: data.bans.length,
      kick: data.kicks.length,
      roles: data.roleChanges.length,
    };
    return ui.raw(TAB_DEFS.map((t) => html`<button type="button" class="tab-btn ${t.key === activeKey ? 'active' : ''}" data-tab="${t.key}">${ui.icon(t.icon, 14)} ${t.label} <span class="muted">${counts[t.key]}</span></button>`).join(''));
  };

  const caseRows = (items) => {
    if (!items.length) return html`<div class="table-empty">Brak wpisów w tej kategorii.</div>`;
    return html`<div class="table-wrap"><table class="table table-sm">
      <thead><tr><th>Data</th><th>Rodzaj</th><th>Powód</th><th>Moderator</th><th>Status</th><th></th></tr></thead>
      <tbody>${items.map((c) => html`
        <tr>
          <td class="nowrap">${ui.fmtDateTime(c.created_at)}</td>
          <td>${ui.caseTypeBadge(c.type)}</td>
          <td style="max-width:280px">${c.reason || '—'}</td>
          <td>${c.moderator_tag || c.moderator_id}</td>
          <td>${ui.caseStatusBadge(c.status, c.expires_at)}</td>
          <td><div class="table-actions"><button type="button" class="btn btn-sm btn-secondary" data-case-open="${c.id}">${ui.icon('eye', 13)}</button></div></td>
        </tr>`)}</tbody>
    </table></div>`;
  };

  const casesForTab = (key) => {
    if (key === 'warn') return data.warnings;
    if (key === 'timeout') return data.timeouts;
    if (key === 'ban') return data.bans;
    if (key === 'kick') return data.kicks;
    if (key === 'roles') return data.roleChanges;
    return data.cases;
  };

  const invited = data.invitedBy;
  let invitedHtml;
  if (!invited) {
    invitedHtml = html`<div class="muted" style="font-size:12.5px;line-height:1.6">Brak danych o zaproszeniu. Użytkownik dołączył przed włączeniem śledzenia lub bot był wtedy offline.</div>`;
  } else if (invited.inviter) {
    invitedHtml = html`<div class="invite-highlight">
      ${ui.userCell(invited.inviter, { href: `#/users/${invited.inviter.id}`, sub: `@${invited.inviter.username || invited.inviter.id}` })}
      <div class="inv-right" style="text-align:right"><span class="badge badge-success">${invited.join.is_active ? 'Aktywne' : 'Opuszczone'}</span></div>
    </div>`;
  } else {
    invitedHtml = html`<div class="invite-highlight">
      <div class="timeline-icon">${ui.icon(invited.source === 'vanity' ? 'link' : 'info', 16)}</div>
      <div class="inv-main"><div class="inv-label">Zaproszony przez</div><div class="inv-value">${invited.source === 'vanity' ? 'Link vanity' : 'Nieznany'}</div><div class="inv-sub">${invited.source === 'vanity' ? 'Link vanity nie ma przypisanego zapraszającego.' : 'Nie udało się wiarygodnie ustalić osoby zapraszającej — nie zgadujemy.'}</div></div>
      <span class="badge ${invited.join.is_active ? 'badge-success' : 'badge-muted'}">${invited.join.is_active ? 'Aktywne' : 'Opuszczone'}</span>
    </div>`;
  }

  view.innerHTML = html`
    <div class="mb-12"><a class="btn btn-sm btn-ghost" href="#/users">${ui.icon('arrowLeft', 15)} Wróć do listy graczy</a></div>
    <div class="card mb-16">
      <div class="user-hero">
        ${ui.avatar(userForUi, 92)}
        <div class="user-hero-main">
          <div class="user-hero-name">${u.display_name || u.username}
            ${u.in_guild ? ui.badge('Na serwerze', 'badge-success') : ui.badge('Poza serwerem', 'badge-muted')}
            ${u.bot ? ui.badge('Bot', 'badge-info') : ''}
            ${activePunishments.some((c) => c.type === 'ban') ? ui.badge('Ban', 'badge-danger') : ''}
            ${activePunishments.some((c) => c.type === 'timeout') ? ui.badge('Timeout', 'badge-orange') : ''}
            ${activePunishments.some((c) => c.type === 'warn') ? ui.badge('Ostrzeżenie', 'badge-gold') : ''}
          </div>
          <div class="user-hero-sub"><span>@${u.username || 'brak nazwy'}</span><button type="button" class="copy-id" id="copy-user-id" title="Skopiuj Discord User ID">${u.user_id} ${ui.icon('copy', 12)}</button></div>
          <div class="user-hero-tags">
            ${data.level.rankLabel ? html`<span class="chip"><span class="dot" style="background:${data.level.rankColor || '#F5B642'}"></span>${data.level.rankLabel}</span>` : ''}
            <span class="level-pill">${ui.icon('star', 12)} Poziom ${u.level}</span>
            <span class="chip">${ui.fmtNumber(u.xp)} XP</span>
            ${data.rank ? html`<span class="chip">Ranking #${data.rank}</span>` : ''}
          </div>
        </div>
        <div class="page-actions">
          <a class="btn btn-primary" href="#/action?user=${u.user_id}">${ui.icon('shield', 15)} Nowa akcja</a>
          <button type="button" class="btn btn-secondary" id="open-xp">${ui.icon('star', 15)} Zarządzaj XP</button>
        </div>
      </div>
    </div>
    <div class="grid grid-main-side">
      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <div class="card">
          <div class="card-header"><div><div class="card-title">Poziom i postęp</div><div class="card-subtitle">Aktualny poziom, XP i próg następnego poziomu.</div></div><button type="button" class="btn btn-sm btn-secondary" id="open-xp-2">${ui.icon('edit', 14)} Edytuj XP</button></div>
          <div class="level-hero">
            <div class="level-ring"><strong>${u.level}</strong><span>poziom</span></div>
            <div style="flex:1;min-width:180px">
              <div class="flex justify-between items-center gap-8"><strong style="font-size:18px">${ui.fmtNumber(u.xp)} XP</strong><span class="muted" style="font-size:12px">${data.rank ? `#${data.rank} w rankingu` : 'brak rankingu'}</span></div>
              <div class="progress mt-8"><span style="width:${data.level.percent}%"></span></div>
              <div class="progress-row"><span>${ui.fmtNumber(data.level.intoLevel)} / ${ui.fmtNumber(Math.max(1, data.level.nextLevelXp - data.level.currentLevelXp))} XP do poziomu ${u.level + 1}</span><span>Brakuje ${ui.fmtNumber(data.level.needed)} XP</span></div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Zaproszenia</div><div class="card-subtitle">Kto zaprosił tego użytkownika i kogo zaprosił on sam.</div></div><a class="btn btn-sm btn-ghost" href="#/invites">Ranking ${ui.icon('chevronRight', 14)}</a></div>
          <div class="mb-12">
            <div class="field-label mb-8">Zaproszony przez</div>
            ${invitedHtml}
            ${invited ? html`<div class="invite-highlight mt-8" style="border-style:dashed"><div class="inv-main"><div class="inv-label">Szczegóły dołączenia</div><div class="inv-sub">${ui.fmtDateTime(invited.join.joined_at)} • źródło: ${{ invite: 'zaproszenie', vanity: 'link vanity', unknown: 'nieustalone' }[invited.join.source] || invited.join.source}${invited.link ? html` • <span class="link-code">${invited.link}</span>` : ''}</div></div></div>` : ''}
          </div>
          <div class="stat-inline mb-12">
            <div><span>Zaproszenia razem</span><strong>${ui.fmtNumber(data.invitesMade.counts.total)}</strong></div>
            <div><span>Aktywne</span><strong>${ui.fmtNumber(data.invitesMade.counts.active)}</strong></div>
            <div><span>Opuszczone</span><strong>${ui.fmtNumber(data.invitesMade.counts.left)}</strong></div>
          </div>
          ${data.invitesMade.items.length
            ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Zaproszony</th><th>Link</th><th>Data</th><th>Status</th></tr></thead><tbody>
                ${data.invitesMade.items.slice(0, 12).map((row) => html`<tr><td>${ui.userCell(row.user, { href: `#/users/${row.user.id}` })}</td><td><span class="link-code">${row.link || 'nieznany'}</span></td><td class="nowrap">${ui.fmtDateTime(row.joined_at)}</td><td>${row.is_active ? ui.badge('Aktywne', 'badge-success') : ui.badge('Opuszczone', 'badge-muted')}</td></tr>`)}
              </tbody></table></div>`
            : html`<div class="muted" style="font-size:12.5px">Ten użytkownik nie ma jeszcze zarejestrowanych zaproszeń.</div>`}
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Historia kar i działań moderatorów</div><div class="card-subtitle">Wszystkie sprawy z tym użytkownikiem. Kliknij ikonę oka, aby zobaczyć szczegóły i notatki.</div></div></div>
          <div class="tabs" id="case-tabs">${tabsHtml('all')}</div>
          <div id="case-tab-content">${caseRows(data.cases)}</div>
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Historia XP</div><div class="card-subtitle">Łącznie ${ui.fmtNumber(data.xpHistory.total)} wpisów. Pokazano najnowsze ${data.xpHistory.items.length}.</div></div></div>
          ${data.xpHistory.items.length
            ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Data</th><th>Zmiana</th><th>Powód</th><th>Poziom</th><th>Wykonawca</th></tr></thead><tbody>
                ${data.xpHistory.items.map((x) => html`<tr>
                  <td class="nowrap">${ui.fmtDateTime(x.created_at)}</td>
                  <td class="nowrap"><span class="${x.delta > 0 ? 'text-success' : x.delta < 0 ? 'text-danger' : 'muted'}" style="font-weight:700">${x.delta > 0 ? '+' : ''}${ui.fmtNumber(x.delta)} XP</span></td>
                  <td>${x.reason || '—'}</td>
                  <td class="nowrap">${x.level_before} → ${x.level_after}${x.level_after > x.level_before ? html` <span class="badge badge-gold">awans</span>` : ''}</td>
                  <td>${x.actor_tag || 'System'}</td>
                </tr>`)}
              </tbody></table></div>`
            : ui.emptyState('Brak historii XP. Pojawi się po pierwszych wiadomościach lub ręcznych zmianach.', { iconName: 'star' })}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <div class="card">
          <div class="card-header"><div><div class="card-title">Informacje o koncie</div></div></div>
          <div class="kv">
            <dt>Discord User ID</dt><dd><span class="mono">${u.user_id}</span></dd>
            <dt>Konto Discord utworzone</dt><dd>${ui.fmtDateTime(u.account_created_at)}</dd>
            <dt>Dołączenie na serwer</dt><dd>${u.joined_at ? html`${ui.fmtDateTime(u.joined_at)} <span class="muted">(${ui.fmtRelative(u.joined_at)})</span>` : '—'}</dd>
            <dt>Ostatnia aktywność</dt><dd>${u.last_active_at ? html`${ui.fmtDateTime(u.last_active_at)} <span class="muted">(${ui.fmtRelative(u.last_active_at)})</span>` : 'brak danych'}</dd>
            <dt>Wiadomości</dt><dd>${ui.fmtNumber(u.message_count)}</dd>
            <dt>Status obecności</dt><dd>${u.in_guild ? 'Na serwerze' : `Poza serwerem${u.left_at ? ` od ${ui.fmtDateTime(u.left_at)}` : ''}`}</dd>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Role na serwerze</div><div class="card-subtitle">${data.roles.length} ${data.roles.length === 1 ? 'rola' : 'ról'} według danych bota.</div></div></div>
          ${data.roles.length
            ? html`<div class="chip-list">${data.roles.map((r) => html`<span class="chip" title="${r.id}${r.missing ? ' — rola usunięta' : ''}"><span class="dot" style="background:${r.color || '#8B8E99'}"></span>${r.name}${r.missing ? ' (usunięta)' : ''}</span>`)}</div>`
            : html`<div class="muted" style="font-size:12.5px">Brak ról poza @everyone.</div>`}
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Aktywne ograniczenia</div><div class="card-subtitle">Kary, które nadal obowiązują.</div></div><span class="badge ${activePunishments.length ? 'badge-danger' : 'badge-success'}">${activePunishments.length}</span></div>
          ${activePunishments.length
            ? html`<div class="detail-list">${activePunishments.map((c) => html`
                <div class="timeline-item">
                  <span class="timeline-icon">${ui.icon(c.type === 'ban' ? 'ban' : c.type === 'timeout' ? 'clock' : 'alert', 15)}</span>
                  <div class="timeline-body">
                    <div class="timeline-title">${ui.CASE_TYPE_LABELS[c.type]} — ${c.reason || 'bez powodu'}</div>
                    <div class="timeline-meta"><span>${c.case_number}</span><span>• nałożono ${ui.fmtDateTime(c.created_at)}</span><span>• ${c.expires_at ? `wygasa ${ui.fmtDateTime(c.expires_at)}` : 'bez terminu'}</span></div>
                    <div class="mt-8"><button type="button" class="btn btn-sm btn-secondary" data-case-open="${c.id}">${ui.icon('eye', 13)} Szczegóły</button></div>
                  </div>
                </div>`)}</div>`
            : ui.emptyState('Brak aktywnych kar i ograniczeń.', { iconName: 'shield' })}
        </div>

        <div class="card">
          <div class="card-header"><div><div class="card-title">Notatki administracyjne</div><div class="card-subtitle">${data.notes.length} ${data.notes.length === 1 ? 'notatka' : 'notatek'} na koncie.</div></div></div>
          <form id="user-note-form" class="mini-form mb-12">
            <label class="field-label" for="user-note-input">Dodaj notatkę</label>
            <textarea id="user-note-input" name="text" rows="3" maxlength="1500" placeholder="Np. ustalenia z rozmowy, ważne informacje o użytkowniku…" style="width:100%;background:#0e1016;border:1px solid #272c39;border-radius:10px;padding:9px 11px;resize:vertical"></textarea>
            <div class="flex justify-between items-center gap-8"><span class="hint">Notatka jest widoczna tylko w panelu.</span><button type="submit" class="btn btn-primary btn-sm">${ui.icon('note', 14)} Dodaj</button></div>
          </form>
          <div id="user-notes-list">
            ${data.notes.length
              ? data.notes.map((n) => html`<div class="note-item"><div class="note-head"><strong>${n.author_tag || n.author_id}</strong><span>${ui.fmtDateTime(n.created_at)}</span></div><div class="note-text">${n.text}</div></div>`)
              : html`<div class="muted" style="font-size:12.5px">Brak notatek administracyjnych.</div>`}
          </div>
        </div>

        <div class="card card-flat">
          <div class="flex items-start gap-8">${ui.icon('info', 16)}<div class="hint">Pełna historia obejmuje kary, zmiany ról i notatki. Czynności czyszczenia kanałów, slowmode i blokad nie są przypisane do użytkownika — znajdziesz je w logach serwerowych.</div></div>
        </div>
      </div>
    </div>`.toString();

  // Zdarzenia
  view.querySelector('#copy-user-id')?.addEventListener('click', () => ui.copyText(u.user_id, 'Skopiowano Discord User ID.'));
  const openXp = () => openXpModal(ctx, { ...u, displayName: u.display_name || u.username, user_id: u.user_id }, { onChange: reload });
  view.querySelector('#open-xp')?.addEventListener('click', openXp);
  view.querySelector('#open-xp-2')?.addEventListener('click', openXp);

  const tabsEl = view.querySelector('#case-tabs');
  const tabContent = view.querySelector('#case-tab-content');
  const bindCaseButtons = (root) => {
    root.querySelectorAll('[data-case-open]').forEach((btn) => btn.addEventListener('click', () => openCaseModal(ctx, Number(btn.dataset.caseOpen), { onChange: reload })));
  };
  bindCaseButtons(tabContent);
  view.querySelectorAll('[data-case-open]').forEach((btn) => {
    if (tabContent.contains(btn)) return;
    btn.addEventListener('click', () => openCaseModal(ctx, Number(btn.dataset.caseOpen), { onChange: reload }));
  });
  tabsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tab]');
    if (!btn) return;
    tabsEl.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    tabContent.innerHTML = caseRows(casesForTab(btn.dataset.tab)).toString();
    bindCaseButtons(tabContent);
  });

  const noteForm = view.querySelector('#user-note-form');
  noteForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = noteForm.querySelector('#user-note-input');
    const text = input.value.trim();
    if (!text) {
      ui.toast('Wpisz treść notatki.', 'warning');
      input.focus();
      return;
    }
    const btn = noteForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await ctx.api.post(`/users/${u.user_id}/notes`, { text });
      ui.toast('Dodano notatkę administracyjną.', 'success');
      await reload();
    } catch (error) {
      ui.toast(error.message, 'error');
      btn.disabled = false;
    }
  });
}
