const form = document.getElementById('login-form');
const errorBox = document.getElementById('auth-error');
const submitBtn = document.getElementById('login-submit');
const usernameInput = document.getElementById('login-username');
const passwordInput = document.getElementById('login-password');

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.add('show');
}

function clearError() {
  errorBox.textContent = '';
  errorBox.classList.remove('show');
}

const params = new URLSearchParams(window.location.search);
if (params.get('error') === 'session') {
  showError('Sesja wygasła. Zaloguj się ponownie.');
}

try {
  const response = await fetch('/api/me', { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
  if (response.ok) window.location.replace('/');
} catch {
  // Brak połączenia z API — formularz nadal pozwala spróbować logowania.
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  if (!username || !password) {
    showError('Podaj nazwę użytkownika i hasło.');
    return;
  }
  submitBtn.disabled = true;
  submitBtn.textContent = 'Logowanie…';
  try {
    const response = await fetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password }),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (response.ok) {
      window.location.replace('/');
      return;
    }
    showError(data?.error || `Nie udało się zalogować (HTTP ${response.status}).`);
    passwordInput.value = '';
    passwordInput.focus();
  } catch {
    showError('Brak połączenia z panelem. Sprawdź, czy kontener działa.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Zaloguj się';
  }
});
