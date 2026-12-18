import { ui } from '../ui.js';

function fmtVoice(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} godz. ${m} min` : `${m} min`;
}

const VALUE = {
  level: (u) => `Poziom ${u.level}`,
  xp: (u) => `${ui.fmtNumber(u.xp)} XP`,
  messages: (u) => `${ui.fmtNumber(u.message_count)} wiad.`,
  voiceTime: (u) => fmtVoice(u.voice_seconds),
  voiceXp: (u) => `${ui.fmtNumber(u.voice_xp)} XP`,
  messageXp: (u) => `${ui.fmtNumber(u.message_xp)} XP`,
};

export async function render(view, ctx) {
  const { html } = ui;
  const state = { category: ctx.query.category || 'level', page: Number(ctx.query.page) || 1 };

  async function load() {
    view.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/leveling/leaderboard', { category: state.category, page: state.page, limit: 25 });
    } catch (error) {
      view.innerHTML = ui.errorBlock(error.message).toString();
      return;
    }
    view.innerHTML = html`
      ${ui.pageHead('Ranking', 'Rankingi STREFA ROCKSTAR na podstawie bazy danych. Boty są pomijane. Widok odpowiada komendzie /leaderboard.', html`<button type="button" class="btn btn-secondary" id="rk-refresh">${ui.icon('refresh', 15)} Odśwież</button>`)}
      <div class="card mb-16">
        <div class="btn-row">
          ${data.categories.map((c) => html`<button type="button" class="btn btn-sm ${state.category === c.key ? 'btn-primary' : 'btn-secondary'}" data-cat="${c.key}">${c.label}</button>`)}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">${data.categories.find((c) => c.key === state.category)?.label || 'Ranking'}</div><div class="card-subtitle">Strona ${data.page} z ${data.totalPages} • ${ui.fmtNumber(data.total)} graczy</div></div></div>
        ${data.items.length
          ? html`<div class="table-wrap"><table class="table">
              <thead><tr><th>#</th><th>Gracz</th><th>Wynik</th><th>Poziom</th><th>Ranga</th><th>Wiadomości</th><th>VC</th><th>XP czat / VC</th></tr></thead>
              <tbody>${data.items.map((u) => html`<tr>
                <td><span class="rank-num ${u.position <= 3 ? `top${u.position}` : ''}">${u.position <= 3 ? ['🥇', '🥈', '🥉'][u.position - 1] : u.position}</span></td>
                <td>${ui.userCell(u, { href: `#/level-users?search=${u.user_id}`, sub: `@${u.username}` })}</td>
                <td><strong>${(VALUE[state.category] || VALUE.level)(u)}</strong></td>
                <td><span class="level-pill">${u.level}</span></td>
                <td><span class="badge badge-muted" style="color:${u.rankColor || '#fff'}">${u.rankIcon || ''} ${u.rankName || '—'}</span></td>
                <td>${ui.fmtNumber(u.message_count)}</td>
                <td>${fmtVoice(u.voice_seconds)}</td>
                <td>${ui.fmtNumber(u.message_xp)} / ${ui.fmtNumber(u.voice_xp)}</td>
              </tr>`)}</tbody>
            </table></div>`
          : ui.emptyState('Brak graczy w rankingu.', { iconName: 'crown' })}
        ${ui.pagination(data.page, data.totalPages, data.total, 'graczy')}
      </div>`.toString();
    view.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { state.category = b.dataset.cat; state.page = 1; load(); }));
    view.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.page); load(); }));
    view.querySelector('#rk-refresh').addEventListener('click', load);
  }
  await load();
}
