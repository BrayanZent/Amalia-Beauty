import { supabaseClient } from './supabaseClient.js';
import { computeDaySlots } from './monthCalendar.js';
import { escapeHtml } from './domUtils.js';

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

const state = { inicioSemana: lunesDeEstaSemanaISO() };

function lunesDeEstaSemanaISO() {
  const hoy = new Date();
  const dow = (hoy.getDay() + 6) % 7; // 0=lunes
  const lunes = new Date(hoy);
  lunes.setDate(hoy.getDate() - dow);
  return toISODate(lunes);
}

function toISODate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function sumarDias(fechaISO, dias) {
  const [y, m, d] = fechaISO.split('-').map(Number);
  const fecha = new Date(y, m - 1, d);
  fecha.setDate(fecha.getDate() + dias);
  return toISODate(fecha);
}

export function renderImagenRedes(container) {
  container.innerHTML = `
    <h2>Imagen para redes</h2>
    <div class="semana-nav">
      <button type="button" id="semana-prev" class="cal-nav-btn" aria-label="Semana anterior">‹</button>
      <span id="semana-label"></span>
      <button type="button" id="semana-next" class="cal-nav-btn" aria-label="Semana siguiente">›</button>
    </div>
    <div id="imagen-preview-wrap">
      <div id="imagen-preview"></div>
    </div>
    <button type="button" id="descargar-imagen-btn" class="btn-primary">Descargar imagen</button>
  `;

  document.getElementById('semana-prev').addEventListener('click', () => {
    state.inicioSemana = sumarDias(state.inicioSemana, -7);
    renderPreview();
  });
  document.getElementById('semana-next').addEventListener('click', () => {
    state.inicioSemana = sumarDias(state.inicioSemana, 7);
    renderPreview();
  });
  document.getElementById('descargar-imagen-btn').addEventListener('click', descargarImagen);

  renderPreview();
}

async function renderPreview() {
  const fin = sumarDias(state.inicioSemana, 6);
  document.getElementById('semana-label').textContent = `${state.inicioSemana} al ${fin}`;

  const preview = document.getElementById('imagen-preview');
  preview.innerHTML = '<p>Cargando…</p>';

  const [{ data: horarios }, { data: bookings }] = await Promise.all([
    supabaseClient.from('horarios_disponibles').select('fecha,hora').gte('fecha', state.inicioSemana).lte('fecha', fin),
    supabaseClient.from('public_slots').select('fecha,hora,estado').gte('fecha', state.inicioSemana).lte('fecha', fin),
  ]);

  const allSlotsPorFecha = {};
  (horarios || []).forEach(({ fecha, hora }) => {
    if (!allSlotsPorFecha[fecha]) allSlotsPorFecha[fecha] = [];
    allSlotsPorFecha[fecha].push(hora);
  });
  Object.values(allSlotsPorFecha).forEach((horas) => horas.sort());

  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(state.inicioSemana, i));

  const bloqueDia = (fecha, i) => {
    const { allSlots, freeSlots } = computeDaySlots(fecha, allSlotsPorFecha, bookings || []);
    const freeSet = new Set(freeSlots);

    if (allSlots.length === 0) {
      return `<div class="imagen-dia imagen-dia-cerrado"><strong>${DIAS[i]} ${fecha.slice(-2)}</strong><span>Sin atención</span></div>`;
    }

    const horasHtml = allSlots
      .map((h) => `<span class="imagen-hora ${freeSet.has(h) ? 'imagen-hora-libre' : 'imagen-hora-ocupada'}">${escapeHtml(h)}</span>`)
      .join('');

    return `<div class="imagen-dia"><strong>${DIAS[i]} ${fecha.slice(-2)}</strong><div class="imagen-horas">${horasHtml}</div></div>`;
  };

  preview.innerHTML = `
    <div id="imagen-canvas">
      <div class="imagen-header">
        <img src="assets/logo.png" alt="Amalia Beauty">
        <p>Disponibilidad ${state.inicioSemana} al ${fin}</p>
      </div>
      ${dias.map((fecha, i) => bloqueDia(fecha, i)).join('')}
      <div class="imagen-leyenda">
        <span class="imagen-hora imagen-hora-libre">Libre</span>
        <span class="imagen-hora imagen-hora-ocupada">Ocupado</span>
      </div>
    </div>
  `;
}

async function descargarImagen() {
  const nodo = document.getElementById('imagen-canvas');
  const canvas = await html2canvas(nodo, { backgroundColor: '#fff9f7', scale: 2 });
  const link = document.createElement('a');
  link.download = `amalia-beauty-disponibilidad-${state.inicioSemana}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
