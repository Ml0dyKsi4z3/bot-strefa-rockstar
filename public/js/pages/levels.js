import { ui } from '../ui.js';

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get('/levels/overview');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const s = data.stats;
  const maxDist = Math.max(1, ...data.distribution.map((d) => d.count));

  view.innerHTML = html`
    ${ui.pageHead('Poziomy i aktywność', 'System XP, ranking graczy, rozkład poziomów i ostatnie awanse. Nagrody i role ustawisz w rangach, a tempo zdobywania XP w ustawieniach leveli.', html`
      <a class="btn btn-secondary" href="#/level-settings">${ui.icon('sliders', 15)} Ustawienia leveli</a>
      <a class="btn btn-secondary" href="#/roles">${ui.icon('award', 15)} Rangi i presety</a>
      <a class="btn btn-primary" href="#/xp">${ui.icon('list', 16)} Gracze i XP</a>`)}
    <div class="stat-grid">
      ${ui.statCard({ label: 'Gracze w rankingu', value: ui.fmtNumber(s.users), meta: 'Członkowie obecni na serwerze', iconName: 'users', color: '#3DD6C6' })}
      ${ui.statCard({ label: 'Łączne XP', value: ui.fmtNumber(s.totalXp), meta: `Średni poziom: <strong>${s.avgLevel}</strong>`, iconName: 'star', color: '#F5B642' })}
      ${ui.statCard({ label: 'Najwyższy poziom', value: ui.fmtNumber(s.maxLevel), meta: `Skala: base ${s.xpForNextFormula.base} × poziom^${s.xpForNextFormula.exponent}${s.xpForNextFormula.customThresholds ? ` • ${s.xpForNextFormula.customThresholds} własnych progów` : ''}`, iconName: 'crown', color: '#FB923C' })}
      ${ui.statCard({ label: 'Skonfigurowane rangi', value: ui.fmtNumber(s.ranksCount), meta: 'Rangi za progi XP można edytować i synchronizować z Discordem', iconName: 'award', color: '#A78BFA' })}
    </div>
    <div class="grid grid-main-side mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Aktywność — ostatnie 14 dni</div><div class="card-subtitle">Liczba wiadomości zapisanych przez bota. Wykres pomaga ocenić, kiedy społeczność jest najbardziej aktywna.</div></div></div>
        ${ui.barChart(data.activity, 'messages', { color: '#3DD6C6', label: 'Wiadomości' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Rozkład poziomów</div><div class="card-subtitle">Ilu graczy jest na danym przedziale poziomów.</div></div></div>
        <div class="hbar-list">
          ${data.distribution.map((d) => html`
            <div class="hbar-row">
              <span>Poziom ${d.label}</span>
              <div class="hbar-track"><div class="hbar-fill" style="width:${d.count > 0 ? Math.max(4, Math.round((d.count / maxDist) * 100)) : 0}%"></div></div>
              <strong>${ui.fmtNumber(d.count)}</strong>
            </div>`)}
        </div>
        <div class="divider"></div>
        <div class="hint">Aktywność liczona jest dla członków obecnych na serwerze. Gracze, którzy wyszli, zachowują swoje XP i wracają z nim po ponownym dołączeniu.</div>
      </div>
    </div>
    <div class="grid grid-main-side">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Top 10 — ranking aktywności</div><div class="card-subtitle">Kolejność według całkowitego XP. Remis rozstrzyga ID użytkownika.</div></div><a class="btn btn-sm btn-ghost" href="#/xp">Wszyscy gracze ${ui.icon('chevronRight', 14)}</a></div>
        ${data.top.length
          ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>#</th><th>Gracz</th><th>Poziom</th><th>XP</th><th>Wiadomości</th></tr></thead><tbody>
              ${data.top.map((u, i) => html`<tr>
                <td><span class="rank-num ${i < 3 ? `top${i + 1}` : ''}">${u.rank || i + 1}</span></td>
                <td>${ui.userCell(u, { href: `#/users/${u.user_id}`, sub: `@${u.username}` })}</td>
                <td><span class="level-pill">${u.level}</span></td>
                <td class="nowrap"><strong>${ui.fmtNumber(u.xp)} XP</strong></td>
                <td>${ui.fmtNumber(u.message_count)}</td>
              </tr>`)}
            </tbody></table></div>`
          : ui.emptyState('Brak graczy w rankingu. Dane pojawią się po pierwszych wiadomościach na serwerze.', { iconName: 'users' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Ostatnie awanse</div><div class="card-subtitle">Kto ostatnio wszedł na wyższy poziom.</div></div></div>
        ${data.recentLevelUps.length
          ? html`<div class="detail-list">${data.recentLevelUps.map((x) => html`
              <div class="timeline-item">
                <span class="timeline-icon">${ui.icon('star', 15)}</span>
                <div class="timeline-body">
                  <div class="timeline-title"><a class="user-name" href="#/users/${x.user_id}">${x.display_name || x.username}</a> — poziom ${x.level_before} → <strong style="color:var(--accent)">${x.level_after}</strong></div>
                  <div class="timeline-meta"><span>${ui.fmtDateTime(x.created_at)}</span><span>• ${ui.fmtRelative(x.created_at)}</span></div>
                </div>
              </div>`)}</div>`
          : ui.emptyState('Jeszcze nikt nie awansował. Pierwszy poziom zdobędziesz za aktywność na czacie.', { iconName: 'star' })}
        <div class="divider"></div>
        <div class="hint">Chcesz zmienić nazwy rang lub dodać własne? Otwórz <a class="btn-link" href="#/roles">Zarządzanie rolami</a> i wybierz preset California Records.</div>
      </div>
    </div>`.toString();
}
