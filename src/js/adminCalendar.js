import { supabaseClient } from './supabaseClient.js';
import { getCalendarGrid, countActiveBookings, computeDaySlots } from './monthCalendar.js';
import { setFechaHorarios } from './adminHorarios.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const adminCalState = {
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
  selectedDate: null,
};

function monthRange(year, month) {
  const first = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const last = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { first, last };
}

export async function renderAdminCalendar(container) {
  container.innerHTML = '<div id="admin-cal-root"></div><div id="admin-horarios-root"></div>';
  await renderAdminMonth();
}

async function renderAdminMonth() {
  const root = document.getElementById('admin-cal-root');
  root.innerHTML = '<p>Cargando calendario…</p>';

  const year = adminCalState.viewYear;
  const month = adminCalState.viewMonth;
  const { first, last } = monthRange(year, month);

  const [{ data: bookings }, { data: horarios }] = await Promise.all([
    supabaseClient.from('bookings').select('fecha,estado').gte('fecha', first).lte('fecha', last),
    supabaseClient.from('horarios_disponibles').select('fecha,hora').gte('fecha', first).lte('fecha', last),
  ]);

  const weeks = getCalendarGrid(year, month);
  const activeBookings = bookings || [];
  const allSlotsPorFecha = {};
  (horarios || []).forEach(({ fecha, hora }) => {
    if (!allSlotsPorFecha[fecha]) allSlotsPorFecha[fecha] = [];
    allSlotsPorFecha[fecha].push(hora);
  });

  const dayCell = (dateStr) => {
    if (!dateStr) return '<div></div>';
    const dayNum = Number(dateStr.slice(-2));
    const { allSlots } = computeDaySlots(dateStr, allSlotsPorFecha, []);
    const count = countActiveBookings(dateStr, activeBookings);
    const selected = dateStr === adminCalState.selectedDate ? ' cal-day-selected' : '';

    if (allSlots.length === 0) {
      return `<button type="button" class="cal-day cal-day-closed${selected}" data-fecha="${dateStr}">${dayNum}</button>`;
    }
    return `<button type="button" class="cal-day${selected}" data-fecha="${dateStr}">${dayNum}${count > 0 ? `<span class="cal-count">${count}</span>` : ''}</button>`;
  };

  root.innerHTML = `
    <p class="label">Toca un día para elegir sus horarios más abajo.</p>
    <div class="cal-header">
      <button type="button" id="admin-cal-prev" class="cal-nav-btn" aria-label="Mes anterior">‹</button>
      <span class="cal-month-label">${MESES[month]} ${year}</span>
      <button type="button" id="admin-cal-next" class="cal-nav-btn" aria-label="Mes siguiente">›</button>
    </div>
    <div class="cal-weekdays"><span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
    <div class="cal-grid">
      ${weeks.map((week) => week.map(dayCell).join('')).join('')}
    </div>
  `;

  document.getElementById('admin-cal-prev').addEventListener('click', () => {
    adminCalState.viewMonth -= 1;
    if (adminCalState.viewMonth < 0) {
      adminCalState.viewMonth = 11;
      adminCalState.viewYear -= 1;
    }
    renderAdminMonth();
  });

  document.getElementById('admin-cal-next').addEventListener('click', () => {
    adminCalState.viewMonth += 1;
    if (adminCalState.viewMonth > 11) {
      adminCalState.viewMonth = 0;
      adminCalState.viewYear += 1;
    }
    renderAdminMonth();
  });

  root.querySelectorAll('.cal-day[data-fecha]').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminCalState.selectedDate = btn.dataset.fecha;
      renderAdminMonth();
      setFechaHorarios(adminCalState.selectedDate);
    });
  });
}

export async function confirmarPago(id) {
  await supabaseClient.from('bookings').update({ estado: 'confirmada' }).eq('id', id);
}

export async function cancelarReserva(id) {
  await supabaseClient.from('bookings').update({ estado: 'cancelada' }).eq('id', id);
}
