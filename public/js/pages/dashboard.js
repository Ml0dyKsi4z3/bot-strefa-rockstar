import { ui } from '../ui.js';
import { openCaseModal } from '../caseModal.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get('/dashboard');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const s = data.stats;
  const messages7 = data.activity.reduce((sum, d) => sum + d.messages, 0);
  const xp7 = data.activity.reduce((sum, d) => sum + d.xp, 0);
  const activeMap = new Map((data.activeByType || []).map((x) => [x.type, x.count]));
  const typeName = { warn: 'Ostrzeżenia', timeout: 'Timeouty', ban: 'Bany' };

  view.innerHTML = html`
    ${ui.pageHead('Przegląd moderacji', 'Najważniejsze liczby, aktywność i ostatnie działania na serwerze.', html`
      <a class="btn btn-secondary" href="#/cases">${ui.icon('folder', 16)} Wszystkie sprawy</a>
      <a class="btn btn-primary" href="#/action">${ui.icon('plus', 16)} Nowa akcja</a>`)}
    <div class="stat-grid">
      ${ui.statCard({ label: 'Członkowie serwera', value: ui.fmtNumber(s.memberCount), meta: html`<strong>${ui.fmtNumber(s.activeUsers)}</strong> aktywnych w ostatnich 7 dniach`, iconName: 'users', color: '#3DD6C6' })}
      ${ui.statCard({ label: 'Aktywne kary', value: ui.fmtNumber(s.activePunishments), meta: html`<strong>${activeMap.get('warn') || 0}</strong> ostrz. • <strong>${activeMap.get('timeout') || 0}</strong> timeout • <strong>${activeMap.get('ban') || 0}</strong> ban`, iconName: 'shield', color: '#F0506E' })}
      ${ui.statCard({ label: 'Ostrzeżenia w historii', value: ui.fmtNumber(s.totalWarnings), meta: html`Łącznie spraw: <strong>${ui.fmtNumber(s.totalCases)}</strong>`, iconName: 'alert', color: '#F5B642' })}
      ${ui.statCard({ label: 'Dołączenia z zaproszeń', value: ui.fmtNumber(s.trackedJoins), meta: html`<strong>${ui.fmtNumber(s.activeInviteJoins)}</strong> aktywnych • <strong>${ui.fmtNumber(s.unknownInvites)}</strong> nieznanych`, iconName: 'link', color: '#60A5FA' })}
    </div>
    <div class="quick-grid">
      <a class="quick-card" href="#/action"><span class="quick-icon">${ui.icon('shield', 18)}</span><div><strong>Nowa akcja</strong><span>Warn, timeout, ban, role…</span></div></a>
      <a class="quick-card" href="#/punishments"><span class="quick-icon">${ui.icon('clock', 18)}</span><div><strong>Aktywne kary</strong><span>Timeouty, bany, ostrzeżenia</span></div></a>
      <a class="quick-card" href="#/embed"><span class="quick-icon">${ui.icon('layout', 18)}</span><div><strong>Embed Builder</strong><span>Wysyłaj wiadomości i przyciski</span></div></a>
      <a class="quick-card" href="#/roles"><span class="quick-icon">${ui.icon('award', 18)}</span><div><strong>Rangi i presety</strong><span>California Records, ROCKST4R…</span></div></a>
    </div>
    <div class="grid grid-main-side mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Aktywność serwera — ostatnie 7 dni</div><div class="card-subtitle">Wiadomości i XP zliczane przez bota. Suma: ${ui.fmtNumber(messages7)} wiadomości • ${ui.fmtNumber(xp7)} XP.</div></div></div>
        ${ui.barChart(data.activity, 'messages', { color: '#F5B642', label: 'Wiadomości' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Najnowsze wydarzenia</div><div class="card-subtitle">Ostatnie wpisy w logach serwera.</div></div><a class="btn btn-sm btn-ghost" href="#/logs">Wszystkie logi ${ui.icon('chevronRight', 14)}</a></div>
        ${data.recentLogs.length
          ? html`<div class="detail-list">${data.recentLogs.map((l) => html`
              <div class="timeline-item">
                <span class="timeline-icon">${ui.icon(l.category === 'moderation' ? 'shield' : l.category === 'games' ? 'gamepad' : l.category === 'messages' ? 'message' : l.category === 'invites' ? 'link' : 'activity', 15)}</span>
                <div class="timeline-body"><div class="timeline-title">${l.summary}</div><div class="timeline-meta"><span>${ui.fmtRelative(l.created_at)}</span>${l.actor_tag ? html`<span>• ${l.actor_tag}</span>` : ''}</div></div>
              </div>`)}</div>`
          : ui.emptyState('Brak wydarzeń w logach. Pojawią się, gdy bot zacznie zapisywać zdarzenia.', { iconName: 'file' })}
      </div>
    </div>
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Ostatnie działania moderacji</div><div class="card-subtitle">Kliknij wpis, aby zobaczyć szczegóły sprawy i notatki.</div></div><a class="btn btn-sm btn-ghost" href="#/cases">Zobacz wszystkie ${ui.icon('chevronRight', 14)}</a></div>
        ${data.recentCases.length
          ? html`<div class="detail-list">${data.recentCases.map((c) => html`
              <div class="timeline-item" data-case="${c.id}" role="button" tabindex="0" style="cursor:pointer">
                <span class="timeline-icon">${ui.icon(c.type === 'ban' ? 'ban' : c.type === 'warn' ? 'alert' : c.type === 'kick' ? 'logout' : 'shield', 15)}</span>
                <div class="timeline-body">
                  <div class="timeline-title">${c.case_number} • ${c.user_display_name || c.user_tag || c.user_id} — ${c.reason || 'bez powodu'}</div>
                  <div class="timeline-meta">${ui.caseTypeBadge(c.type)} ${ui.caseStatusBadge(c.status, c.expires_at)} <span>${c.moderator_tag || c.moderator_id}</span><span>• ${ui.fmtRelative(c.created_at)}</span></div>
                </div>
              </div>`)}</div>`
          : ui.emptyState('Brak spraw moderacyjnych. Nowa akcja pojawi się tutaj i w logach.', { iconName: 'shield' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Top gracze według XP</div><div class="card-subtitle">Ranking aktywności społeczności.</div></div><a class="btn btn-sm btn-ghost" href="#/xp">Pełny ranking ${ui.icon('chevronRight', 14)}</a></div>
        ${data.topUsers.length
          ? html`<div class="detail-list">${data.topUsers.map((u, i) => html`
              <div class="flex items-center gap-12" style="padding:7px 0;border-bottom:1px solid var(--border-soft)">
                <span class="rank-num ${i < 3 ? `top${i + 1}` : ''}">${i + 1}</span>
                ${ui.userCell({ ...u, displayName: u.display_name || u.username, id: u.user_id }, { href: `#/users/${u.user_id}` })}
                <div style="text-align:right"><div class="level-pill">Poziom ${u.level}</div><div class="muted" style="font-size:11px;margin-top:3px">${ui.fmtNumber(u.xp)} XP</div></div>
              </div>`)}</div>`
          : ui.emptyState('Brak danych o poziomach. Bot zapisze XP, gdy gracze zaczną pisać na czacie.', { iconName: 'star' })}
        ${data.recentLevelUps?.length ? html`
          <div class="divider"></div>
          <div class="card-subtitle mb-8">Ostatnie awanse poziomów</div>
          <div class="chip-list">${data.recentLevelUps.slice(0, 5).map((x) => html`<span class="chip">${ui.icon('star', 12)} ${x.display_name || x.username} → poz. ${x.level_after}</span>`)}</div>` : ''}
      </div>
    </div>`;

  const reload = () => render(view, ctx);
  view.querySelectorAll('[data-case]').forEach((el) => {
    const open = () => openCaseModal(ctx, Number(el.dataset.case), { onChange: reload });
    el.addEventListener('click', open);
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  });
  void typeName;
}
