import { ui } from '../ui.js';

const RANGES = [
  { key: '24h', label: 'Ostatnie 24 godziny' },
  { key: '7d', label: 'Ostatnie 7 dni' },
  { key: '14d', label: 'Ostatnie 14 dni' },
  { key: '30d', label: 'Ostatnie 30 dni' },
  { key: 'all', label: 'Cały okres' },
];

function fmtVoice(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} godz. ${m} min` : `${m} min`;
}

function countdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (d > 0) return `${d} d ${h} godz. ${m} min`;
  if (h > 0) return `${h} godz. ${m} min ${r} s`;
  return `${m} min ${r} s`;
}

export async function render(view, ctx) {
  const { html } = ui;
  const state = { range: RANGES.some((r) => r.key === ctx.query.range) ? ctx.query.range : '7d', metric: 'messages' };
  let timer = null;
  const clear = () => { if (timer) clearInterval(timer); timer = null; };

  async function load() {
    clear();
    view.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/leveling/dashboard', { range: state.range });
    } catch (error) {
      view.innerHTML = ui.errorBlock(error.message).toString();
      return;
    }
    const s = data.stats;
    const ev = data.activeEvent;
    const maxDist = Math.max(1, ...data.distribution.map((d) => d.count));
    const activity = data.activity || [];
    const maxMetric = Math.max(1, ...activity.map((d) => Number(d[state.metric]) || 0));

    view.innerHTML = html`
      ${ui.pageHead('Leveling / XP', 'Pełny podgląd systemu STREFA ROCKSTAR: statystyki, aktywny event XP, najbardziej aktywni gracze i rozkład poziomów.', html`
        <a class="btn btn-secondary" href="#/level-ranking">${ui.icon('crown', 15)} Ranking</a>
        <a class="btn btn-secondary" href="#/level-events">${ui.icon('activity', 15)} Eventy XP</a>
        ${ctx.can('levels.manage') ? html`<a class="btn btn-primary" href="#/level-config">${ui.icon('sliders', 15)} Ustawienia XP</a>` : ''}`)}
      <div class="card mb-16">
        <div class="flex items-center justify-between wrap gap-12">
          <div><div class="card-title">Zakres statystyk</div><div class="hint">Rozkład i wykres aktywności dla wybranego okresu.</div></div>
          <div class="btn-row">${RANGES.map((r) => html`<button type="button" class="btn btn-sm ${state.range === r.key ? 'btn-primary' : 'btn-secondary'}" data-range="${r.key}">${r.label}</button>`)}</div>
        </div>
      </div>
      <div class="stat-grid">
        ${ui.statCard({ label: 'Użytkownicy systemu', value: ui.fmtNumber(s.users), meta: `Aktywni: <strong>${ui.fmtNumber(s.activeUsers)}</strong> • Średni poziom: <strong>${s.avgLevel}</strong>`, iconName: 'users', color: '#3DD6C6' })}
        ${ui.statCard({ label: 'Łączne XP', value: ui.fmtNumber(s.totalXp), meta: `W okresie: <strong>+${ui.fmtNumber(s.rangeXp)} XP</strong> • Max poziom: <strong>${s.maxLevel}/${s.maxConfiguredLevel}</strong>`, iconName: 'star', color: '#F5B642' })}
        ${ui.statCard({ label: 'Wiadomości', value: ui.fmtNumber(s.messages), meta: `W okresie: <strong>${ui.fmtNumber(s.rangeMessages)}</strong>`, iconName: 'message', color: '#60A5FA' })}
        ${ui.statCard({ label: 'Czas na VC', value: fmtVoice(s.voiceSeconds), meta: `W okresie: <strong>${fmtVoice(s.rangeVoiceSeconds)}</strong>`, iconName: 'clock', color: '#A78BFA' })}
      </div>
      <div class="grid grid-main-side mb-16">
        <div class="card">
          <div class="card-header">
            <div><div class="card-title">Aktywny event XP</div><div class="card-subtitle">Mnożnik działa natychmiast, także po restarcie bota.</div></div>
            ${ctx.can('levels.manage') ? html`<a class="btn btn-sm btn-secondary" href="#/level-events">Zarządzaj eventami</a>` : ''}
          </div>
          ${ev
            ? html`<div class="event-live">
                <div class="event-live-title">${ui.icon('activity', 18)} ${ev.name} <span class="badge badge-gold">${ev.multiplier}x</span></div>
                <p class="hint">${ev.description || 'Brak opisu.'} • Źródła: ${ev.sources === 'both' ? 'wiadomości + VC' : ev.sources === 'messages' ? 'wiadomości' : 'VC'}</p>
                <div class="event-countdown" data-countdown="${ev.end_at}">${countdown(ev.remainingMs)}</div>
                <div class="progress teal"><span style="width:${ev.progressPercent || 0}%"></span></div>
                <div class="hint mt-8">Zakończenie: ${ui.fmtDateTime(ev.end_at)}</div>
              </div>`
            : html`<div class="alert alert-info">${ui.icon('info', 18)}<div>Brak aktywnego eventu XP. Obowiązuje standardowy mnożnik 1x.</div></div>`}
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Awanse</div><div class="card-subtitle">Liczba awansów i źródła XP.</div></div></div>
          <div class="level-hero">
            <div class="level-ring"><strong>${ui.fmtNumber(s.levelUps)}</strong><span>awansów</span></div>
            <div class="hint">XP z wiadomości: <strong>${ui.fmtNumber(s.messageXp)}</strong><br/>XP z VC: <strong>${ui.fmtNumber(s.voiceXp)}</strong><br/>Ręczne / inne: <strong>${ui.fmtNumber(s.manualXp)}</strong></div>
          </div>
        </div>
      </div>
      <div class="grid grid-main-side mb-16">
        <div class="card">
          <div class="card-header">
            <div><div class="card-title">Wykres aktywności</div><div class="card-subtitle">Podsumowanie dzienne dla wybranego zakresu.</div></div>
            <div class="btn-row">
              ${[['messages', 'Wiadomości'], ['xp', 'XP'], ['voiceSeconds', 'Czas VC']].map(([key, label]) => html`<button type="button" class="btn btn-sm ${state.metric === key ? 'btn-primary' : 'btn-secondary'}" data-metric="${key}">${label}</button>`)}
            </div>
          </div>
          ${ui.barChart(activity, state.metric, { color: state.metric === 'messages' ? '#3DD6C6' : state.metric === 'xp' ? '#F5B642' : '#A78BFA', label: state.metric === 'messages' ? 'Wiadomości' : state.metric === 'xp' ? 'XP' : 'Sekundy VC' })}
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Najczęściej zdobywane poziomy</div><div class="card-subtitle">Ilu graczy jest na danym przedziale.</div></div></div>
          <div class="hbar-list">
            ${data.distribution.map((d) => html`<div class="hbar-row"><span>Poziom ${d.label}</span><div class="hbar-track"><div class="hbar-fill" style="width:${d.count > 0 ? Math.max(4, Math.round((d.count / maxDist) * 100)) : 0}%"></div></div><strong>${ui.fmtNumber(d.count)}</strong></div>`)}
          </div>
        </div>
      </div>
      <div class="grid grid-main-side">
        <div class="card">
          <div class="card-header"><div><div class="card-title">Najbardziej aktywni użytkownicy</div><div class="card-subtitle">Top 10 według całkowitego XP.</div></div><a class="btn btn-sm btn-ghost" href="#/level-ranking">Pełny ranking ${ui.icon('chevronRight', 14)}</a></div>
          ${data.topUsers.length
            ? html`<div class="table-wrap"><table class="table table-sm"><thead><tr><th>#</th><th>Gracz</th><th>Poziom</th><th>Ranga</th><th>XP</th><th>Wiad.</th><th>VC</th></tr></thead><tbody>
                ${data.topUsers.map((u, i) => html`<tr>
                  <td><span class="rank-num ${i < 3 ? `top${i + 1}` : ''}">${i + 1}</span></td>
                  <td>${ui.userCell(u, { href: `#/level-users?search=${u.user_id}`, sub: `@${u.username}` })}</td>
                  <td><span class="level-pill">${u.level}</span></td>
                  <td><span class="badge badge-muted" style="color:${u.rankColor || '#fff'}">${u.rankIcon || ''} ${u.rankName || '—'}</span></td>
                  <td><strong>${ui.fmtNumber(u.xp)}</strong></td>
                  <td>${ui.fmtNumber(u.message_count)}</td>
                  <td>${fmtVoice(u.voice_seconds)}</td>
                </tr>`)}
              </tbody></table></div>`
            : ui.emptyState('Brak graczy w systemie. Dane pojawią się po pierwszych wiadomościach lub sesjach VC.', { iconName: 'users' })}
        </div>
        <div class="card">
          <div class="card-header"><div><div class="card-title">Ostatnie awanse</div><div class="card-subtitle">Kto ostatnio zdobył nowy poziom.</div></div></div>
          ${data.recentLevelUps.length
            ? html`<div class="detail-list">${data.recentLevelUps.map((x) => html`<div class="timeline-item"><span class="timeline-icon">${ui.icon('star', 15)}</span><div class="timeline-body"><div class="timeline-title">${x.display_name || x.username} — ${x.level_before} → <strong style="color:var(--accent)">${x.level_after}</strong></div><div class="timeline-meta">${ui.fmtDateTime(x.created_at)}</div></div></div>`)}</div>`
            : ui.emptyState('Jeszcze nikt nie awansował.', { iconName: 'star' })}
        </div>
      </div>`.toString();

    view.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => { state.range = b.dataset.range; load(); }));
    view.querySelectorAll('[data-metric]').forEach((b) => b.addEventListener('click', () => { state.metric = b.dataset.metric; load(); }));
    if (ev) {
      const el = view.querySelector('[data-countdown]');
      timer = setInterval(() => {
        if (!document.body.contains(el)) { clear(); return; }
        const left = Number(el.dataset.countdown) - Date.now();
        el.textContent = left > 0 ? countdown(left) : 'Event zakończony';
      }, 1000);
    }
  }
  await load();
}
