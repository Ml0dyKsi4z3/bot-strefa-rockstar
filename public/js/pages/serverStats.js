import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = ui.loadingBlock().toString();
  let data;
  try {
    data = await ctx.api.get('/server-stats');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const m = data.members || {};
  const t = data.totals || {};
  const rolesWithMembers = data.rolesWithMembers || [];
  const roles = data.roles || [];
  const ranks = data.ranks || [];
  const channels = data.channels || {};
  const maxRoleCount = Math.max(1, ...rolesWithMembers.map((r) => r.members));
  const maxRankCount = Math.max(1, ...ranks.map((r) => r.members));

  const roleRows = rolesWithMembers
    .map((role) => html`
      <tr>
        <td><span class="dot" style="background:${role.color || '#8B8E99'}"></span> <strong>${role.name}</strong>${role.managed ? html` <span class="badge badge-info">Integracja</span>` : ''}</td>
        <td style="min-width:160px">
          <div class="progress" title="${role.members} osób"><span style="width:${Math.round((role.members / maxRoleCount) * 100)}%"></span></div>
        </td>
        <td class="nowrap"><strong>${ui.fmtNumber(role.members)}</strong> <span class="muted">${role.members === 1 ? 'osoba' : role.members < 5 ? 'osoby' : 'osób'}</span></td>
      </tr>`)
    .join('');

  const rankRows = ranks
    .map((rank) => html`
      <tr>
        <td><span class="dot" style="background:${rank.color || '#F5B642'}"></span> <strong>${rank.name}</strong></td>
        <td class="nowrap">${ui.fmtNumber(rank.xp_required)} XP</td>
        <td style="min-width:160px">
          <div class="progress" title="${rank.members} osób"><span style="width:${Math.round((rank.members / maxRankCount) * 100)}%"></span></div>
        </td>
        <td class="nowrap"><strong>${ui.fmtNumber(rank.members)}</strong> <span class="muted">${rank.members === 1 ? 'osoba' : rank.members < 5 ? 'osoby' : 'osób'}</span></td>
      </tr>`)
    .join('');

  view.innerHTML = html`
    ${ui.pageHead(
      'Statystyki serwera',
      `Ilu jest członków, ile osób ma daną rolę Discord i ile osób osiągnęło daną rangę XP.${data.fetchedAt ? ` Dane serwera z: ${ui.fmtDateTime(data.fetchedAt)}.` : ''}`,
      html`<button type="button" class="btn btn-secondary" id="ss-refresh">${ui.icon('refresh', 15)} Odśwież</button>`,
    )}
    <div class="grid grid-4 mb-16">
      ${ui.statCard({ label: 'Członkowie na serwerze', value: ui.fmtNumber(m.onServer), meta: `W bazie: ${ui.fmtNumber(m.inDatabase)} • opuścili: ${ui.fmtNumber(m.left)}`, iconName: 'users', color: '#F5B642' })}
      ${ui.statCard({ label: 'Osoby z rolą', value: ui.fmtNumber(m.withAnyRole), meta: `Bez żadnej roli: ${ui.fmtNumber(m.withoutRole)}`, iconName: 'shield', color: '#3DD6C6' })}
      ${ui.statCard({ label: 'Aktywni (7 dni)', value: ui.fmtNumber(m.active7d), meta: `Z XP: ${ui.fmtNumber(m.withXp)}`, iconName: 'activity', color: '#60A5FA' })}
      ${ui.statCard({ label: 'Średni poziom', value: t.avgLevel ?? 0, meta: `Łącznie XP: ${ui.fmtNumber(t.xp)}`, iconName: 'star', color: '#A78BFA' })}
    </div>

    <div class="grid grid-main-side mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Role Discord — liczba osób</div><div class="card-subtitle">Tylko role, które ma co najmniej jedna osoba na serwerze (${rolesWithMembers.length} z ${roles.length}).</div></div></div>
        ${rolesWithMembers.length
          ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Rola</th><th>Udział</th><th>Osoby</th></tr></thead><tbody>${ui.raw(roleRows)}</tbody></table></div>`
          : ui.emptyState('Brak danych o rolach. Bot jest offline albo nikt nie ma jeszcze roli.', { iconName: 'shield' })}
      </div>
      <div class="card card-flat">
        <div class="card-header"><div><div class="card-title">${ui.icon('info', 15)} Podsumowanie</div></div></div>
        <div class="kv">
          <dt>Kanały łącznie</dt><dd>${ui.fmtNumber(channels.total)}</dd>
          <dt>Kanały tekstowe</dt><dd>${ui.fmtNumber(channels.text)}</dd>
          <dt>Kategorie</dt><dd>${ui.fmtNumber(channels.categories)}</dd>
          <dt>Wiadomości (łącznie)</dt><dd>${ui.fmtNumber(t.messages)}</dd>
          <dt>Czas na VC</dt><dd>${ui.fmtDuration((Number(t.voiceSeconds) || 0) * 1000)}</dd>
        </div>
        <div class="hint mt-12">Liczby ról pochodzą z listy członków zapisanej w panelu. Po zmianach na serwerze użyj „Odśwież” lub zsynchronizuj członków w konfiguracji bota.</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><div><div class="card-title">Rangi XP — liczba osób</div><div class="card-subtitle">Ile osób osiągnęło próg XP danej rangi (${ranks.length} rang).</div></div><a class="btn btn-sm btn-secondary" href="#/roles">${ui.icon('award', 14)} Rangi i presety</a></div>
      ${ranks.length
        ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Ranga</th><th>Próg XP</th><th>Udział</th><th>Osoby</th></tr></thead><tbody>${ui.raw(rankRows)}</tbody></table></div>`
        : ui.emptyState('Nie masz jeszcze żadnych rang XP.', { iconName: 'award' })}
    </div>`.toString();

  view.querySelector('#ss-refresh')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    try {
      await ctx.refreshMeta({ silent: true });
    } catch {
      // odświeżenie listy ról nie może zablokować statystyk
    }
    await render(view, ctx);
  });
}
