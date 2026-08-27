import { supabaseClient } from './supabaseClient.js';
import { escapeHtml } from './domUtils.js';
import { confirmarPago } from './adminCalendar.js';

export async function renderPlanilla(container) {
  container.innerHTML = '<h2>Planilla de reservas</h2><div id="planilla-tabla">Cargando…</div>';

  const { data: reservas } = await supabaseClient
    .from('bookings')
    .select('id,nombre_clienta,telefono,fecha,hora,estado,incluye_kapping,incluye_spa,incluye_retiro,services(nombre,precio_desde)')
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

  const filaHtml = (b) => `
    <tr data-id="${b.id}">
      <td class="planilla-fecha">${escapeHtml(formatearFecha(b.fecha))}</td>
      <td>${escapeHtml(b.hora)}</td>
      <td>${escapeHtml(b.nombre_clienta)}</td>
      <td>${escapeHtml(b.telefono)}</td>
      <td>${escapeHtml(b.services?.nombre ?? '')}</td>
      <td class="planilla-valor">${escapeHtml(formatearValor(b.services?.precio_desde))}</td>
      <td>${escapeHtml(adicionalesTexto(b))}</td>
      <td class="estado-${b.estado}">${escapeHtml(b.estado)}</td>
      <td>${b.estado === 'pendiente_abono' ? '<button type="button" class="btn-primary confirm-planilla-btn">Confirmar pago</button>' : ''}</td>
    </tr>
  `;

  const root = document.getElementById('planilla-tabla');
  root.innerHTML = !reservas || reservas.length === 0
    ? '<p>Sin reservas todavía.</p>'
    : `
      <table class="planilla">
        <thead>
          <tr><th>Fecha</th><th>Hora</th><th>Clienta</th><th>Teléfono</th><th>Servicio</th><th>Valor</th><th>Adicionales</th><th>Estado</th><th></th></tr>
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
}
