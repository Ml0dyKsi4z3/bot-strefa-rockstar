import { ui } from '../ui.js';

export async function render(view, ctx) {
  view.innerHTML = ui.html`
    <div class="card">
      ${ui.emptyState('Ta podstrona nie istnieje. Sprawdź adres lub wróć do przeglądu.', {
        iconName: 'search',
        action: ui.html`<a class="btn btn-primary" href="#/dashboard">Wróć do przeglądu</a>`,
      })}
    </div>`.toString();
  void ctx;
}
