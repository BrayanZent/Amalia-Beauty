import { supabaseClient } from './supabaseClient.js';
import { computeDaySlots } from './monthCalendar.js';
import { escapeHtml } from './domUtils.js';

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const ACTIVOS = ['pendiente_abono', 'confirmada'];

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

function formatearFechaCorta(fechaISO) {
  const [y, m, d] = fechaISO.split('-');
  return `${d}/${m}/${y.slice(2)}`;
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
  // Una hora reservada debe seguir viéndose en la imagen aunque el admin ya
  // no la tenga cargada en "Horarios del día" (ej. la vació después de tomarse).
  (bookings || [])
    .filter((b) => ACTIVOS.includes(b.estado))
    .forEach(({ fecha, hora }) => {
      if (!allSlotsPorFecha[fecha]) allSlotsPorFecha[fecha] = [];
      if (!allSlotsPorFecha[fecha].includes(hora)) allSlotsPorFecha[fecha].push(hora);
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
      <div class="imagen-hero">
        <svg class="imagen-hero-line" viewBox="0 0 1200 300" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0,60 C300,180 500,20 700,120 C900,220 1050,40 1200,140" fill="none" stroke="#e0c9a8" stroke-width="4" opacity="0.5"/>
        </svg>
        <svg class="imagen-hero-line" viewBox="0 0 1200 300" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0,100 C280,20 520,200 760,90 C960,10 1080,150 1200,80" fill="none" stroke="#b8933f" stroke-width="2" opacity="0.6"/>
        </svg>
        <div class="imagen-hero-inner">
          <p class="imagen-eyebrow">Disponibilidad</p>
          <img src="assets/logo.png" alt="Amalia Beauty" class="imagen-logo">
          <p class="imagen-semana">${formatearFechaCorta(state.inicioSemana)} al ${formatearFechaCorta(fin)}</p>
          <svg class="imagen-swash" width="90" height="14" viewBox="0 0 90 14" aria-hidden="true">
            <path d="M2,7 C25,-2 40,16 65,7 C75,3 82,10 88,7" fill="none" stroke="#b8933f" stroke-width="1.2"/>
          </svg>
        </div>
        <svg class="imagen-hero-curve" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0,10 C300,70 500,-10 600,15 C700,40 960,-10 1200,15 L1200,40 L0,40 Z" fill="#fff9f7"/>
        </svg>
      </div>
      <div class="imagen-body">
        ${dias.map((fecha, i) => bloqueDia(fecha, i)).join('')}
        <p class="imagen-footer">Agenda tu hora en el link de la bio 🌸</p>
      </div>
    </div>
  `;
}

async function descargarImagen() {
  const nodo = document.getElementById('imagen-canvas');
  // scale 3: el canvas mide 360x640 (proporción 9:16), así que el PNG final
  // sale en 1080x1920 — la resolución exacta que recomienda Instagram para
  // historias, sin que quede recortada al subirla.
  const canvas = await html2canvas(nodo, { backgroundColor: '#fff9f7', scale: 3 });
  const link = document.createElement('a');
  link.download = `amalia-beauty-disponibilidad-${state.inicioSemana}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
