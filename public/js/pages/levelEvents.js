import { ui } from '../ui.js';

function countdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (d > 0) return `${d} d ${h} godz. ${m} min`;
  if (h > 0) return `${h} godz. ${m} min ${r} s`;
  return `${m} min ${r} s`;
}

const STATUS = {
  active: ['Aktywny', 'badge-success'],
  scheduled: ['Zaplanowany', 'badge-info'],
  ended: ['Zakończony', 'badge-muted'],
  cancelled: ['Anulowany', 'badge-danger'],
};

export async function render(view, ctx) {
  const { html } = ui;
  const canManage = ctx.can('levels.manage');
  let timer = null;
  const stopTimer = () => { if (timer) clearInterval(timer); timer = null; };

  let meta = ctx.meta || { channels: [] };
  async function ensureMeta() {
    if (!meta.channels?.length) meta = await ctx.refreshMeta({ silent: true });
    return meta;
  }

  async function openForm(event, onSaved) {
    const m = await ensureMeta();
    const channels = (m.channels || []).filter((c) => c.sendable);
    const isEdit = Boolean(event);
    const startLocal = new Date(event?.start_at || Date.now() + 5 * 60000).toISOString().slice(0, 16);
    const body = html`
      <form id="ev-form" novalidate>
        <div class="form-grid">
          <div class="field span-2"><label>Nazwa eventu</label><input name="name" type="text" maxlength="80" value="${event?.name || ''}" placeholder="np. ROCKSTAR DOUBLE XP" required /></div>
          <div class="field span-2"><label>Opis (opcjonalnie)</label><input name="description" type="text" maxlength="500" value="${event?.description || ''}" /></div>
          <div class="field"><label>Mnożnik XP</label><input name="multiplier" type="number" min="1.01" max="10" step="0.01" value="${event?.multiplier || 2}" required /><div class="btn-row mt-8">${[[1.5, '1.5x'], [2, '2x'], [3, '3x']].map(([v, l]) => html`<button type="button" class="btn btn-sm btn-secondary" data-mult="${v}">${l}</button>`)}</div></div>
          <div class="field"><label>Źródła XP</label><select name="sources"><option value="both" ${(event?.sources || 'both') === 'both' ? ui.raw('selected') : ''}>Wiadomości + VC</option><option value="messages" ${event?.sources === 'messages' ? ui.raw('selected') : ''}>Tylko wiadomości</option><option value="voice" ${event?.sources === 'voice' ? ui.raw('selected') : ''}>Tylko kanały głosowe</option></select></div>
          ${isEdit && event.effectiveStatus === 'active' ? html`<div class="field span-2"><div class="alert alert-info">${ui.icon('info', 16)}<div>Event jest już aktywny — zmiana mnożnika działa natychmiast. Czas trwania możesz zmienić poniżej.</div></div></div>` : ''}
          <div class="field"><label>Rozpoczęcie</label><select name="startMode"><option value="now" ${!isEdit ? ui.raw('selected') : ''}>Natychmiast</option><option value="schedule" ${isEdit ? ui.raw('selected') : ''}>Zaplanowana data</option></select></div>
          <div class="field"><label>Data rozpoczęcia (dla zaplanowanego)</label><input name="startAt" type="datetime-local" value="${startLocal}" /></div>
          <div class="field"><label>Czas trwania (minuty)</label><input name="durationMinutes" type="number" min="1" max="525600" value="${event ? Math.max(1, Math.round((event.end_at - event.start_at) / 60000)) : 1440}" required /><div class="btn-row mt-8">${[[60, '1 godz.'], [1440, '24 godz.'], [10080, '7 dni']].map(([v, l]) => html`<button type="button" class="btn btn-sm btn-secondary" data-dur="${v}">${l}</button>`)}</div></div>
          <div class="field"><label>Kanał ogłoszenia zakończenia (opcjonalnie)</label><select name="announceChannelId">${ui.selectOptions(channels.map((c) => ({ value: c.id, label: `#${c.name}` })), event?.announce_channel_id || '', { placeholder: 'Domyślny kanał eventów' })}</select></div>
          <div class="field span-2"><label class="check-item ${event?.announce_end !== 0 ? 'checked' : ''}"><input type="checkbox" name="announceEnd" ${event?.announce_end !== 0 ? ui.raw('checked') : ''} /><span>Wysyłaj wiadomość na Discordzie po zakończeniu eventu</span></label></div>
        </div>
        <div class="modal-actions"><button type="button" class="btn btn-secondary" data-cancel>Anuluj</button><button type="submit" class="btn btn-primary">${ui.icon('save', 15)} ${isEdit ? 'Zapisz zmiany' : 'Utwórz event'}</button></div>
      </form>`;
    ui.openModal({
      title: isEdit ? `Edytuj event: ${event.name}` : 'Nowy event XP',
      wide: true,
      body,
      onMount(el, close) {
        const form = el.querySelector('#ev-form');
        const nameInput = form.querySelector('[name="name"]');
        if (!isEdit) nameInput.placeholder = 'ROCKSTAR DOUBLE XP';
        el.querySelectorAll('[data-mult]').forEach((b) => b.addEventListener('click', () => { form.querySelector('[name="multiplier"]').value = b.dataset.mult; }));
        el.querySelectorAll('[data-dur]').forEach((b) => b.addEventListener('click', () => { form.querySelector('[name="durationMinutes"]').value = b.dataset.dur; }));
        el.querySelector('[data-cancel]').addEventListener('click', () => close());
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          ui.clearFieldError(form);
          const fd = new FormData(form);
          const startMode = String(fd.get('startMode') || 'now');
          const payload = {
            name: String(fd.get('name') || '').trim(),
            description: String(fd.get('description') || '').trim(),
            multiplier: Number(fd.get('multiplier')),
            sources: String(fd.get('sources') || 'both'),
            durationMinutes: Number(fd.get('durationMinutes')),
            announceEnd: form.querySelector('[name="announceEnd"]').checked,
            announceChannelId: String(fd.get('announceChannelId') || '') || null,
          };
          if (startMode === 'schedule' || isEdit) {
            const raw = String(fd.get('startAt') || '');
            const ts = raw ? new Date(raw).getTime() : Date.now();
            payload.startAt = Number.isFinite(ts) ? ts : Date.now();
            if (isEdit && event.effectiveStatus === 'active') payload.startAt = event.start_at;
          } else {
            payload.startAt = Date.now();
          }
          const btn = form.querySelector('button[type="submit"]');
          btn.disabled = true;
          try {
            if (isEdit) {
              const res = await ctx.api.patch(`/leveling/events/${event.id}`, payload);
              ui.toast(res.message || 'Event zapisany.', 'success');
            } else {
              const res = await ctx.api.post('/leveling/events', payload);
              ui.toast(res.message || 'Event utworzony.', 'success');
            }
            close();
            await onSaved();
          } catch (error) { ui.showFieldError(form, error.message); btn.disabled = false; }
        });
      },
    });
  }

  async function load() {
    stopTimer();
    view.innerHTML = ui.loadingBlock().toString();
    let data;
    try {
      data = await ctx.api.get('/leveling/events');
    } catch (error) {
      view.innerHTML = ui.errorBlock(error.message).toString();
      return;
    }
    const active = data.active;
    const history = data.items || [];
    view.innerHTML = html`
      ${ui.pageHead('Eventy XP', 'Czasowe mnożniki XP: 1.5x, 2x, 3x lub własny. Stan jest zapisany w bazie, więc event przetrwa restart bota i zakończy się automatycznie.', canManage ? html`<button type="button" class="btn btn-primary" id="ev-new">${ui.icon('plus', 15)} Nowy event</button>` : '')}
      <div class="card mb-16 ev-live-card">
        ${active
          ? html`<div class="flex items-start justify-between wrap gap-16">
              <div>
                <div class="event-live-title">${ui.icon('activity', 18)} ${active.name} <span class="badge badge-gold">${active.multiplier}x</span> <span class="badge badge-success">AKTYWNY</span></div>
                <p class="hint mt-8">${active.description || 'Brak opisu.'} • Źródła: ${active.sources === 'both' ? 'wiadomości + VC' : active.sources === 'messages' ? 'wiadomości' : 'VC'} • Start: ${ui.fmtDateTime(active.start_at)}</p>
                <div class="event-countdown mt-12" data-countdown="${active.end_at}">${countdown(active.remainingMs)}</div>
                <div class="progress teal mt-8"><span style="width:${active.progressPercent || 0}%"></span></div>
                <div class="hint mt-8">Koniec: ${ui.fmtDateTime(active.end_at)}</div>
              </div>
              ${canManage ? html`<button type="button" class="btn btn-danger" data-stop="${active.id}">${ui.icon('ban', 15)} Zakończ ręcznie</button>` : ''}
            </div>`
          : html`<div class="alert alert-info">${ui.icon('info', 18)}<div><strong>Brak aktywnego eventu XP.</strong> Domyślny mnożnik wynosi 1x.${canManage ? ' Uruchom event przyciskiem „Nowy event”.' : ''}</div></div>`}
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Historia eventów</div><div class="card-subtitle">Zaplanowane, aktywne i zakończone eventy. Eventy nie mogą na siebie nachodzić.</div></div></div>
        ${history.length
          ? html`<div class="table-wrap"><table class="table">
              <thead><tr><th>Nazwa</th><th>Mnożnik</th><th>Źródła</th><th>Start</th><th>Koniec</th><th>Status</th><th>Akcje</th></tr></thead>
              <tbody>${history.map((ev) => {
                const st = STATUS[ev.effectiveStatus] || ['—', 'badge-muted'];
                return html`<tr>
                  <td><strong>${ev.name}</strong>${ev.description ? html`<span class="cell-sub">${ev.description}</span>` : ''}</td>
                  <td><span class="badge badge-gold">${ev.multiplier}x</span></td>
                  <td>${ev.sources === 'both' ? 'Wiadomości + VC' : ev.sources === 'messages' ? 'Wiadomości' : 'VC'}</td>
                  <td class="nowrap">${ui.fmtDateTime(ev.start_at)}</td>
                  <td class="nowrap">${ui.fmtDateTime(ev.end_at)}</td>
                  <td><span class="badge ${st[1]}">${st[0]}</span></td>
                  <td><div class="table-actions">
                    ${canManage && ev.effectiveStatus === 'scheduled' ? html`<button class="btn btn-sm btn-success" data-start="${ev.id}">${ui.icon('play', 13)} Uruchom</button>` : ''}
                    ${canManage && ev.effectiveStatus === 'scheduled' ? html`<button class="btn btn-sm btn-secondary" data-edit="${ev.id}">${ui.icon('edit', 13)} Edytuj</button>` : ''}
                    ${canManage && ev.effectiveStatus === 'active' ? html`<button class="btn btn-sm btn-secondary" data-edit="${ev.id}">${ui.icon('edit', 13)} Edytuj</button><button class="btn btn-sm btn-danger" data-stop="${ev.id}">${ui.icon('ban', 13)} Zakończ</button>` : ''}
                    ${canManage ? html`<button class="btn btn-sm btn-secondary" data-del="${ev.id}" title="Usuń z historii">${ui.icon('trash', 13)}</button>` : ''}
                  </div></td>
                </tr>`;
              })}</tbody>
            </table></div>`
          : ui.emptyState('Nie utworzono jeszcze żadnego eventu XP.', { iconName: 'activity' })}
      </div>`.toString();

    view.querySelector('#ev-new')?.addEventListener('click', () => openForm(null, load));
    view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { const ev = history.find((e) => String(e.id) === b.dataset.edit); if (ev) openForm(ev, load); }));
    view.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', async () => {
      const ev = history.find((e) => String(e.id) === b.dataset.start);
      const ok = await ui.confirmDialog({ title: 'Uruchom event', message: `Uruchomić teraz event „${ev.name}” (${ev.multiplier}x)? Trwający event musi zostać najpierw zatrzymany.`, confirmText: 'Uruchom', danger: false });
      if (!ok) return;
      try { const res = await ctx.api.post(`/leveling/events/${ev.id}/start`, { durationMinutes: Math.max(1, Math.round((ev.end_at - ev.start_at) / 60000)) }); ui.toast(res.message, 'success'); await load(); } catch (error) { ui.toast(error.message, 'error', 6000); }
    }));
    view.querySelectorAll('[data-stop]').forEach((b) => b.addEventListener('click', async () => {
      const ev = history.find((e) => String(e.id) === b.dataset.stop) || active;
      const ok = await ui.confirmDialog({ title: 'Zakończ event', message: `Zakończyć event „${ev.name}” teraz? Mnożnik natychmiast wróci do 1x.`, confirmText: 'Zakończ event' });
      if (!ok) return;
      try { const res = await ctx.api.post(`/leveling/events/${ev.id}/stop`, {}); ui.toast(res.message, 'success'); await load(); } catch (error) { ui.toast(error.message, 'error'); }
    }));
    view.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await ui.confirmDialog({ title: 'Usuń event', message: 'Usunąć ten wpis z historii eventów?', confirmText: 'Usuń' });
      if (!ok) return;
      try { await ctx.api.del(`/leveling/events/${b.dataset.del}`); ui.toast('Event usunięty.', 'success'); await load(); } catch (error) { ui.toast(error.message, 'error'); }
    }));
    if (active) {
      const el = view.querySelector('[data-countdown]');
      timer = setInterval(() => {
        if (!document.body.contains(el)) { stopTimer(); return; }
        const left = Number(el.dataset.countdown) - Date.now();
        el.textContent = left > 0 ? countdown(left) : 'Kończenie eventu…';
      }, 1000);
    }
  }
  await load();
}
