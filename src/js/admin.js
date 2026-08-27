import { supabaseClient } from './supabaseClient.js';
import { renderAdminCalendar } from './adminCalendar.js';
import { renderHorariosPanel } from './adminHorarios.js';
import { renderPlanilla } from './adminPlanilla.js';
import { renderImagenRedes } from './adminImagenRedes.js';

function renderLogin() {
  const root = document.getElementById('admin-login');
  root.innerHTML = `
    <h1>Panel Amalia Beauty</h1>
    <form id="login-form">
      <label for="admin-email">Email</label>
      <input id="admin-email" type="email" required>
      <label for="admin-password">Contraseña</label>
      <input id="admin-password" type="password" required minlength="6">
      <button type="submit" class="btn-primary">Ingresar</button>
    </form>
    <div id="login-error" style="color:#b00; display:none;"></div>
  `;

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value;
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    const errorEl = document.getElementById('login-error');
    if (error) {
      errorEl.textContent = 'Email o contraseña incorrectos.';
      errorEl.style.display = 'block';
      return;
    }
    document.getElementById('admin-login').hidden = true;
    document.getElementById('admin-dashboard').hidden = false;
    document.dispatchEvent(new CustomEvent('admin-authenticated'));
  });
}

async function checkExistingSession() {
  const { data } = await supabaseClient.auth.getSession();
  if (data.session) {
    document.getElementById('admin-login').hidden = true;
    document.getElementById('admin-dashboard').hidden = false;
    document.dispatchEvent(new CustomEvent('admin-authenticated'));
  } else {
    renderLogin();
  }
}

checkExistingSession();

async function renderBookings() {
  const dashboard = document.getElementById('admin-dashboard');
  dashboard.innerHTML = '<h2>Agenda</h2><div id="admin-calendar-container"></div><div id="admin-planilla-root"></div><div id="admin-imagen-root"></div>';

  await renderAdminCalendar(document.getElementById('admin-calendar-container'));
  renderHorariosPanel(document.getElementById('admin-horarios-root'));
  await renderPlanilla(document.getElementById('admin-planilla-root'));
  renderImagenRedes(document.getElementById('admin-imagen-root'));
}

document.addEventListener('admin-authenticated', renderBookings);
