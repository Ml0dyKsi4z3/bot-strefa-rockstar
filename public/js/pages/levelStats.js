import { ui } from '../ui.js';

function fmtVoice(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} godz. ${m} min` : `${m} min`;
}

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = ui.loadingBlock().toString();
  let data;
  try {
    data = await ctx.api.get('/leveling/stats');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const t = data.totals;
  const maxDist = Math.max(1, ...data.levelDistribution.map((d) => d.count));

  view.innerHTML = html`
    ${ui.pageHead('Statystyki', 'Pełne statystyki systemu levelingu: XP z podziałem na źródła, aktywność dzienna, czas na VC i najczęściej osiągane poziomy.', html`<a class="btn btn-secondary" href="#/leveling">${ui.icon('dashboard', 15)} Dashboard</a><a class="btn btn-secondary" href="#/level-ranking">${ui.icon('crown', 15)} Ranking</a>`)}
    <div class="stat-grid">
      ${ui.statCard({ label: 'Łączne XP', value: ui.fmtNumber(t.xp), meta: `Czat: <strong>${ui.fmtNumber(t.message_xp)}</strong> • VC: <strong>${ui.fmtNumber(t.voice_xp)}</strong> • Inne: <strong>${ui.fmtNumber(t.manual_xp)}</strong>`, iconName: 'star', color: '#F5B642' })}
      ${ui.statCard({ label: 'Wiadomości', value: ui.fmtNumber(t.messages), meta: `Gracze: <strong>${ui.fmtNumber(t.users)}</strong> • Średnio na gracza: <strong>${t.users ? ui.fmtNumber(t.messages / t.users) : 0}</strong>`, iconName: 'message', color: '#60A5FA' })}
      ${ui.statCard({ label: 'Czas na VC', value: fmtVoice(t.voice_seconds), meta: `Sesje: <strong>${ui.fmtNumber(data.voice.sessions)}</strong> • Średnia sesja: <strong>${fmtVoice(data.voice.avgSeconds)}</strong>`, iconName: 'clock', color: '#A78BFA' })}
      ${ui.statCard({ label: 'Awanse', value: ui.fmtNumber(t.levelUps), meta: `Najwyższy poziom: <strong>${t.max_level}</strong>`, iconName: 'crown', color: '#34D399' })}
    </div>
    <div class="grid grid-main-side mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Aktywność — ostatnie 30 dni</div><div class="card-subtitle">XP zdobyte każdego dnia (wiadomości + VC + inne).</div></div></div>
        ${ui.barChart(data.activity, 'xp', { color: '#F5B642', label: 'XP' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Źródła XP</div><div class="card-subtitle">Podział całkowitego XP według historii.</div></div></div>
        <div class="hbar-list">
          <div class="hbar-row"><span>Wiadomości</span><div class="hbar-track"><div class="hbar-fill" style="width:${t.xp ? Math.round((t.message_xp / t.xp) * 100) : 0}%"></div></div><strong>${ui.fmtNumber(data.bySource.chat)}</strong></div>
          <div class="hbar-row"><span>Kanały głosowe</span><div class="hbar-track"><div class="hbar-fill" style="width:${t.xp ? Math.round((t.voice_xp / t.xp) * 100) : 0}%"></div></div><strong>${ui.fmtNumber(data.bySource.voice)}</strong></div>
          <div class="hbar-row"><span>Ręczne / inne</span><div class="hbar-track"><div class="hbar-fill" style="width:${t.xp ? Math.round((t.manual_xp / t.xp) * 100) : 0}%"></div></div><strong>${ui.fmtNumber(t.manual_xp)}</strong></div>
        </div>
        <div class="divider"></div>
        <div class="hint">XP za wiadomości i VC jest zapisywane osobno dla każdego gracza. Ręczne zmiany z panelu trafiają do historii XP i logów administracyjnych.</div>
      </div>
    </div>
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Rozkład poziomów</div><div class="card-subtitle">Aktualne poziomy członków serwera.</div></div></div>
        ${data.levelDistribution.length
          ? html`<div class="hbar-list">${data.levelDistribution.map((d) => html`<div class="hbar-row"><span>Poziom ${d.level}</span><div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(4, Math.round((d.count / maxDist) * 100))}%"></div></div><strong>${d.count}</strong></div>`)}</div>`
          : ui.emptyState('Brak danych o poziomach.', { iconName: 'star' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Najczęściej osiągane poziomy</div><div class="card-subtitle">Ilu graczy osiągnęło co najmniej dany poziom.</div></div></div>
        <div class="table-wrap"><table class="table table-sm"><thead><tr><th>Poziom</th><th>Ranga</th><th>Osiągnęło</th></tr></thead><tbody>
          ${data.mostReached.filter((r) => r.count > 0).slice(-12).reverse().map((r) => html`<tr><td><strong>${r.level}</strong></td><td>${r.name}</td><td>${ui.fmtNumber(r.count)}</td></tr>`)}
        </tbody></table></div>
      </div>
    </div>
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Najwięcej czasu na VC</div></div></div>
        ${data.topVoice.length ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>#</th><th>Gracz</th><th>Czas</th><th>XP z VC</th></tr></thead><tbody>${data.topVoice.map((u, i) => html`<tr><td><span class="rank-num ${i < 3 ? `top${i + 1}` : ''}">${i + 1}</span></td><td>${ui.userCell(u, { sub: `@${u.username}` })}</td><td>${fmtVoice(u.voice_seconds)}</td><td>${ui.fmtNumber(u.voice_xp)}</td></tr>`)}</tbody></table></div>` : ui.emptyState('Brak danych VC.', { iconName: 'clock' })}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Najwięcej wiadomości</div></div></div>
        ${data.topMessages.length ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>#</th><th>Gracz</th><th>Wiadomości</th><th>XP z czatu</th></tr></thead><tbody>${data.topMessages.map((u, i) => html`<tr><td><span class="rank-num ${i < 3 ? `top${i + 1}` : ''}">${i + 1}</span></td><td>${ui.userCell(u, { sub: `@${u.username}` })}</td><td>${ui.fmtNumber(u.message_count)}</td><td>${ui.fmtNumber(u.message_xp)}</td></tr>`)}</tbody></table></div>` : ui.emptyState('Brak danych o wiadomościach.', { iconName: 'message' })}
      </div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Historia eventów XP</div><div class="card-subtitle">Ostatnie 20 eventów zapisanych w bazie.</div></div><a class="btn btn-sm btn-secondary" href="#/level-events">Zarządzaj eventami</a></div>
      ${data.events.length
        ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>Nazwa</th><th>Mnożnik</th><th>Źródła</th><th>Start</th><th>Koniec</th><th>Status</th></tr></thead><tbody>${data.events.map((e) => html`<tr><td>${e.name}</td><td>${e.multiplier}x</td><td>${e.sources}</td><td>${ui.fmtDateTime(e.start_at)}</td><td>${ui.fmtDateTime(e.end_at)}</td><td><span class="badge ${e.effectiveStatus === 'active' ? 'badge-success' : e.effectiveStatus === 'scheduled' ? 'badge-info' : 'badge-muted'}">${e.effectiveStatus}</span></td></tr>`)}</tbody></table></div>`
        : ui.emptyState('Brak eventów w historii.', { iconName: 'activity' })}
    </div>`.toString();
}
