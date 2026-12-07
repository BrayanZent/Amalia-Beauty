import { supabaseClient } from './supabaseClient.js';
import { escapeHtml } from './domUtils.js';
import { confirmarPago, cancelarReserva } from './adminCalendar.js';

// Precios históricos de cada adicional, para recalcular el valor de CUALQUIER
// reserva ya hecha (incluye_kapping/incluye_spa/incluye_retiro en bookings).
// No se deriva del catálogo activo (businessInfo.js ADDONS) a propósito: si un
// adicional se descontinúa ahí (como pasó con "spa"), las reservas antiguas
// que lo tenían marcado igual deben calcular bien su valor final.
const PRECIO_ADDON = { kapping: 4000, spa: 7000, retiro: 4000 };

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const state = {
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
};

function monthRange(year, month) {
  const first = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const last = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { first, last };
}

export async function renderPlanilla(container) {
  container.innerHTML = `
    <h2>Planilla de reservas</h2>
    <div class="semana-nav">
      <button type="button" id="planilla-mes-prev" class="cal-nav-btn" aria-label="Mes anterior">‹</button>
      <span id="planilla-mes-label" class="cal-month-label"></span>
      <button type="button" id="planilla-mes-next" class="cal-nav-btn" aria-label="Mes siguiente">›</button>
    </div>
    <div id="planilla-tabla">Cargando…</div>
  `;

  document.getElementById('planilla-mes-prev').addEventListener('click', () => {
    state.viewMonth -= 1;
    if (state.viewMonth < 0) {
      state.viewMonth = 11;
      state.viewYear -= 1;
    }
    renderTabla();
  });

  document.getElementById('planilla-mes-next').addEventListener('click', () => {
    state.viewMonth += 1;
    if (state.viewMonth > 11) {
      state.viewMonth = 0;
      state.viewYear += 1;
    }
    renderTabla();
  });

  await renderTabla();
}

async function renderTabla() {
  const labelEl = document.getElementById('planilla-mes-label');
  labelEl.textContent = `${MESES[state.viewMonth]} ${state.viewYear}`;

  const root = document.getElementById('planilla-tabla');
  root.innerHTML = 'Cargando…';

  const { first, last } = monthRange(state.viewYear, state.viewMonth);

  const { data: reservas } = await supabaseClient
    .from('bookings')
    .select('id,nombre_clienta,telefono,fecha,hora,estado,incluye_kapping,incluye_spa,incluye_retiro,services(nombre,precio_desde)')
    .gte('fecha', first)
    .lte('fecha', last)
    .order('fecha', { ascending: true })
    .order('hora', { ascending: true });

  const adicionalesTexto = (b) => {
    const items = [];
    if (b.incluye_kapping) items.push('Kapping');
    if (b.incluye_spa) items.push('Spa de manos');
    if (b.incluye_retiro) items.push('Retiro de trabajo');
    return items.length ? items.join(', ') : '—';
  };

  const formatearFecha = (fechaISO) => {
    const [y, m, d] = fechaISO.split('-');
    return `${d}/${m}/${y}`;
  };

  const formatearValor = (precio) => (precio == null ? '—' : `$${precio.toLocaleString('es-CL')}`);

  const valorFinal = (b) => {
    if (b.services?.precio_desde == null) return null;
    let total = b.services.precio_desde;
    if (b.incluye_kapping) total += PRECIO_ADDON.kapping;
    if (b.incluye_spa) total += PRECIO_ADDON.spa;
    if (b.incluye_retiro) total += PRECIO_ADDON.retiro;
    return total;
  };

  const yaPaso = (b) => new Date(`${b.fecha}T${b.hora}:00`).getTime() < Date.now();

  const accionesHtml = (b) => {
    if (yaPaso(b)) return '';
    const botones = [];
    if (b.estado === 'pendiente_abono') {
      botones.push('<button type="button" class="btn-primary confirm-planilla-btn">Confirmar pago</button>');
    }
    if (b.estado === 'pendiente_abono' || b.estado === 'confirmada') {
      botones.push('<button type="button" class="btn-cancelar cancelar-planilla-btn">Cancelar</button>');
    }
    return botones.join(' ');
  };

  const filaHtml = (b) => `
    <tr data-id="${b.id}" data-clienta="${escapeHtml(b.nombre_clienta)}">
      <td class="planilla-fecha">${escapeHtml(formatearFecha(b.fecha))}</td>
      <td>${escapeHtml(b.hora)}</td>
      <td>${escapeHtml(b.nombre_clienta)}</td>
      <td>${escapeHtml(b.telefono)}</td>
      <td>${escapeHtml(b.services?.nombre ?? '')}</td>
      <td>${escapeHtml(adicionalesTexto(b))}</td>
      <td class="planilla-valor">${escapeHtml(formatearValor(valorFinal(b)))}</td>
      <td class="estado-${b.estado}">${escapeHtml(b.estado)}</td>
      <td>${accionesHtml(b)}</td>
    </tr>
  `;

  root.innerHTML = !reservas || reservas.length === 0
    ? '<p>Sin reservas ese mes.</p>'
    : `
      <table class="planilla">
        <thead>
          <tr><th>Fecha</th><th>Hora</th><th>Clienta</th><th>Teléfono</th><th>Servicio</th><th>Adicionales</th><th>Valor final</th><th>Estado</th><th></th></tr>
        </thead>
        <tbody>${reservas.map(filaHtml).join('')}</tbody>
      </table>
    `;

  root.querySelectorAll('.confirm-planilla-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fila = btn.closest('tr');
      await confirmarPago(fila.dataset.id);
      const celdaEstado = fila.querySelector('[class^="estado-"]');
      celdaEstado.textContent = 'confirmada';
      celdaEstado.className = 'estado-confirmada';
      btn.remove();
    });
  });

  root.querySelectorAll('.cancelar-planilla-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fila = btn.closest('tr');
      if (!confirm(`¿Cancelar la reserva de ${fila.dataset.clienta}?`)) return;
      await cancelarReserva(fila.dataset.id);
      const celdaEstado = fila.querySelector('[class^="estado-"]');
      celdaEstado.textContent = 'cancelada';
      celdaEstado.className = 'estado-cancelada';
      fila.querySelector('td:last-child').innerHTML = '';
    });
  });
}
