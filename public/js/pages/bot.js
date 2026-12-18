import { ui } from '../ui.js';

function fmtUptime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h ${m} min`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min ${s % 60} s`;
}

export async function render(view, ctx) {
  const { html } = ui;
  view.innerHTML = `<div class="view">${ui.loadingBlock()}</div>`;
  let data;
  try {
    data = await ctx.api.get('/settings/bot');
  } catch (error) {
    view.innerHTML = ui.errorBlock(error.message).toString();
    return;
  }
  const settings = data.settings;
  const bot = data.bot || {};
  const modulesMeta = data.modulesMeta || {};
  const activityTypes = data.activityTypes || ['Playing', 'Watching', 'Listening', 'Competing'];
  const statuses = data.statuses || ['online', 'idle', 'dnd'];
  const statusLabels = { online: 'Online', idle: 'Zaraz wracam (idle)', dnd: 'Nie przeszkadzać (dnd)' };
  const system = data.system || {};
  let activities = (settings.activities || []).map((a) => ({ type: a.type, text: a.text }));

  view.innerHTML = html`
    ${ui.pageHead('Konfiguracja bota', 'Status i rotujące aktywności bota, moduły funkcji, stan połączenia, kopie zapasowe bazy i synchronizacja członków. Ustawienia zapisują się w bazie i działają po restarcie.', html`<button type="button" class="btn btn-secondary" id="bot-refresh">${ui.icon('refresh', 15)} Odśwież status</button>`)}
    <div class="stat-grid">
      ${ui.statCard({ label: 'Status bota', value: bot.offline ? 'Offline' : (bot.ready ? 'Online' : 'Łączenie…'), meta: bot.offline ? 'Brak połączenia z botem' : `Serwer: ${bot.guild?.name || '—'}`, iconName: 'bot', color: bot.offline ? '#F0506E' : '#34D399' })}
      ${ui.statCard({ label: 'Ping', value: bot.ping != null ? `${bot.ping} ms` : '—', meta: bot.user ? `Konto: ${bot.user.tag || bot.user.username || bot.user.id}` : 'Brak danych', iconName: 'activity', color: '#3DD6C6' })}
      ${ui.statCard({ label: 'Członkowie serwera', value: ui.fmtNumber(bot.guild?.memberCount ?? ctx.meta?.guild?.memberCount ?? 0), meta: bot.guild?.id ? `ID: ${bot.guild.id}` : 'Brak danych serwera', iconName: 'users', color: '#F5B642' })}
      ${ui.statCard({ label: 'Czas działania panelu', value: fmtUptime(system.uptimeSeconds), meta: `Kopie zapasowe co ${system.backupIntervalHours} h, ostatnie ${system.backupKeep}`, iconName: 'clock', color: '#A78BFA' })}
    </div>

    ${bot.offline ? html`<div class="alert alert-warning mb-16">${ui.icon('alert', 16)}<div><strong>Bot jest niedostępny.</strong> Ustawienia nadal możesz zapisać w bazie — bot zastosuje je po ponownym połączeniu. Sprawdź logi kontenera: <code>docker compose logs bot</code>.</div></div>` : ''}

    <form id="bot-settings-form" novalidate>
      <div class="grid grid-main-side mb-16">
        <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
          <div class="card">
            <div class="card-header"><div><div class="card-title">Status i aktywności bota</div><div class="card-subtitle">Bot rotuje aktywności co ustawiony czas. Discord nie pozwala botom ustawiać własnego statusu „Custom Status” — dostępne są statusy online, idle i dnd oraz typy aktywności poniżej.</div></div></div>
            <div class="form-grid">
              <div class="field"><label for="bot-status">Status</label><select id="bot-status" name="status">${ui.selectOptions(statuses.map((s) => ({ value: s, label: statusLabels[s] || s })), settings.status)}</select></div>
              <div class="field"><label for="bot-rotation">Rotacja aktywności (sekundy)</label><input id="bot-rotation" name="rotationIntervalSeconds" type="number" min="10" max="3600" value="${settings.rotationIntervalSeconds}" /><span class="hint">Od 10 do 3600 sekund. Przy jednej aktywności rotacja nie ma znaczenia.</span></div>
            </div>
            <div class="divider"></div>
            <div class="field-label mb-8">Aktywności (maks. 10)</div>
            <div id="activities-list"></div>
            <button type="button" class="btn btn-sm btn-secondary mt-8" id="activity-add">${ui.icon('plus', 14)} Dodaj aktywność</button>
            <div class="hint mt-8">Przykłady: <code>Listening: California Records</code>, <code>Watching: /help</code>, <code>Playing: Jamnik</code>. Pusty tekst jest pomijany.</div>
          </div>

          <div class="card">
            <div class="card-header"><div><div class="card-title">Moduły bota</div><div class="card-subtitle">Wyłączenie modułu zatrzymuje jego funkcje bez usuwania danych. Komendy moderacyjne są zawsze dostępne dla uprawnionych osób.</div></div></div>
            <div class="module-grid">
              ${Object.entries(modulesMeta).map(([key, meta]) => html`
                <div class="toggle-row">
                  <div class="toggle-text"><strong>${meta.name}</strong><span>${meta.description}</span></div>
                  <label class="switch"><input type="checkbox" name="module-${key}" data-module="${key}" ${settings.modules?.[key] ? ui.raw('checked') : ''} /><span></span></label>
                </div>`)}
            </div>
            <div class="form-actions">
              <button type="button" class="btn btn-secondary" id="bot-reload">Przywróć zapisane</button>
              <button type="submit" class="btn btn-primary btn-lg">${ui.icon('save', 16)} Zapisz konfigurację bota</button>
            </div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('bot', 15)} Połączenie</div></div><span class="badge ${bot.offline ? 'badge-danger' : 'badge-success'}">${bot.offline ? 'Offline' : 'Połączony'}</span></div>
            <div class="kv">
              <dt>Bot</dt><dd>${bot.user ? `${bot.user.username || bot.user.tag || bot.user.id}` : '—'}</dd>
              <dt>Serwer</dt><dd>${bot.guild?.name || '—'}</dd>
              <dt>Kanały w kopii</dt><dd>${ui.fmtNumber((ctx.meta?.channels || []).length)}</dd>
              <dt>Role w kopii</dt><dd>${ui.fmtNumber((ctx.meta?.roles || []).length)}</dd>
              <dt>Ostatnia synchronizacja</dt><dd>${ctx.meta?.fetchedAt ? ui.fmtDateTime(ctx.meta.fetchedAt) : '—'}</dd>
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-block mt-12" id="bot-sync-members">${ui.icon('users', 14)} Synchronizuj członków serwera</button>
            <div class="hint mt-8">Synchronizacja pobiera nicki, avatary i role wszystkich członków do bazy panelu. Może chwilę potrwać na dużych serwerach.</div>
          </div>

          <div class="card card-flat">
            <div class="card-header"><div><div class="card-title">${ui.icon('database', 15)} Baza danych i kopie</div></div><button type="button" class="btn btn-sm btn-primary" id="bot-backup">${ui.icon('download', 14)} Kopia teraz</button></div>
            <div class="hint">Baza SQLite: <code>${system.databaseFile || 'data/bot.sqlite'}</code>. Automatyczne kopie co ${system.backupIntervalHours} h, przechowywane jest ${system.backupKeep} ostatnich. Pliki trafiają do wolumenu <code>/app/data/backups</code>.</div>
            <div id="backups-list" class="mt-12"></div>
            <div class="hint mt-12">Przywracanie kopii wykonuje się skryptem w kontenerze (patrz README): <code>docker compose run --rm bot bun run src/scripts/restore.js &lt;plik&gt;</code>.</div>
          </div>
        </div>
      </div>
    </form>`.toString();

  const form = view.querySelector('#bot-settings-form');
  const activitiesEl = view.querySelector('#activities-list');
  const backupsEl = view.querySelector('#backups-list');

  function renderActivities() {
    if (!activities.length) {
      activitiesEl.innerHTML = html`<div class="hint">Brak aktywności — bot będzie tylko online bez tekstu.</div>`.toString();
      return;
    }
    activitiesEl.innerHTML = html`<div class="repeat-list">${activities.map((a, i) => html`
      <div class="repeat-row">
        <div class="repeat-row-head"><strong>Aktywność ${i + 1}</strong><button type="button" class="btn btn-sm btn-ghost" data-remove-activity="${i}">${ui.icon('trash', 14)} Usuń</button></div>
        <div class="form-grid">
          <div class="field"><label>Typ</label><select data-activity="${i}" data-prop="type">${ui.selectOptions(activityTypes.map((t) => ({ value: t, label: t })), a.type)}</select></div>
          <div class="field"><label>Tekst</label><input type="text" maxlength="128" data-activity="${i}" data-prop="text" value="${a.text}" placeholder="Np. California Records" /></div>
        </div>
      </div>`)}</div>`.toString();
    activitiesEl.querySelectorAll('[data-remove-activity]').forEach((btn) => btn.addEventListener('click', () => {
      activities.splice(Number(btn.dataset.removeActivity), 1);
      renderActivities();
    }));
  }

  function renderBackups(backups) {
    if (!backups?.length) {
      backupsEl.innerHTML = html`<div class="hint">Brak kopii zapasowych. Kliknij „Kopia teraz”, aby utworzyć pierwszą.</div>`.toString();
      return;
    }
    backupsEl.innerHTML = html`<div class="backup-list">${backups.map((b) => html`
      <div class="backup-item"><div><strong class="mono" style="font-size:12px">${b.file}</strong><span>${ui.fmtDateTime(b.createdAt || b.mtime)} • ${Math.max(1, Math.round((b.size || 0) / 1024))} KB${b.reason ? ` • ${b.reason}` : ''}</span></div></div>`)}</div>`.toString();
  }

  activitiesEl.addEventListener('input', (event) => {
    const t = event.target;
    if (t?.dataset?.activity !== undefined && t.dataset.prop) {
      const a = activities[Number(t.dataset.activity)];
      if (a) a[t.dataset.prop] = t.value;
    }
  });
  view.querySelector('#activity-add').addEventListener('click', () => {
    if (activities.length >= 10) {
      ui.toast('Bot może mieć maksymalnie 10 aktywności.', 'error');
      return;
    }
    activities.push({ type: 'Listening', text: '' });
    renderActivities();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.clearFieldError(form);
    const modules = {};
    form.querySelectorAll('[data-module]').forEach((cb) => { modules[cb.dataset.module] = cb.checked; });
    const payload = {
      status: view.querySelector('#bot-status').value,
      rotationIntervalSeconds: Number(view.querySelector('#bot-rotation').value),
      activities: activities.map((a) => ({ type: a.type, text: String(a.text || '').trim() })).filter((a) => a.text),
      modules,
    };
    if (!Number.isFinite(payload.rotationIntervalSeconds) || payload.rotationIntervalSeconds < 10 || payload.rotationIntervalSeconds > 3600) {
      ui.showFieldError(form, 'Rotacja aktywności musi wynosić od 10 do 3600 sekund.');
      return;
    }
    if (!payload.activities.length) {
      ui.showFieldError(form, 'Dodaj co najmniej jedną aktywność z tekstem — Discord wymaga tekstu dla każdej aktywności.');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const res = await ctx.api.patch('/settings/bot', payload);
      ui.toast('Konfiguracja bota została zapisana.', 'success');
      if (res.warning) ui.toast(res.warning, 'warning');
      await render(view, ctx);
    } catch (error) {
      ui.showFieldError(form, error.message);
      btn.disabled = false;
    }
  });

  view.querySelector('#bot-reload').addEventListener('click', () => render(view, ctx));
  view.querySelector('#bot-refresh').addEventListener('click', () => render(view, ctx));

  view.querySelector('#bot-backup').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    try {
      const res = await ctx.api.post('/system/backup', {});
      ui.toast(`Utworzono kopię zapasową: ${res.backup.file}.`, 'success');
      renderBackups(res.backups);
    } catch (error) {
      ui.toast(error.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  view.querySelector('#bot-sync-members').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.innerHTML = html`<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> Synchronizuję…`.toString();
    try {
      const res = await ctx.api.post('/system/sync-members', {});
      ui.toast(`Zsynchronizowano członków: ${res.count ?? res.members ?? 0}.`, 'success');
      await render(view, ctx);
    } catch (error) {
      ui.toast(error.message, 'error');
      btn.disabled = false;
      btn.innerHTML = old;
    }
  });

  renderActivities();
  renderBackups(system.backups || []);
}
