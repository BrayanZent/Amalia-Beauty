import { supabaseClient } from './supabaseClient.js';
import { escapeHtml } from './domUtils.js';

const DIAS_SEMANA = [
  { valor: 1, letra: 'L' },
  { valor: 2, letra: 'M' },
  { valor: 3, letra: 'M' },
  { valor: 4, letra: 'J' },
  { valor: 5, letra: 'V' },
  { valor: 6, letra: 'S' },
  { valor: 0, letra: 'D' },
];

const state = { fecha: null };

function toISODate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function renderHorariosPanel(container) {
  container.innerHTML = `
    <h2>Horarios del día</h2>
    <label for="horarios-fecha">Fecha</label>
    <input id="horarios-fecha" type="date" required>
    <div id="horarios-lista"></div>
    <form id="horarios-form">
      <label for="horarios-hora">Agregar hora</label>
      <input id="horarios-hora" type="time" required>
      <button type="submit" class="btn-primary">Agregar hora</button>
    </form>
    <button type="button" id="horarios-vaciar" class="btn-primary btn-vaciar">Vaciar día</button>
    <div id="horarios-copiar"></div>
  `;

  document.getElementById('horarios-fecha').addEventListener('change', (e) => {
    seleccionarFecha(e.target.value);
  });

  document.getElementById('horarios-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const horaInput = document.getElementById('horarios-hora');
    const hora = horaInput.value;
    if (!state.fecha || !hora) return;
    await supabaseClient.from('horarios_disponibles').insert({ fecha: state.fecha, hora });
    horaInput.value = '';
    await listarHorarios();
  });

  document.getElementById('horarios-vaciar').addEventListener('click', async () => {
    if (!state.fecha) return;
    if (!confirm(`¿Vaciar todas las horas del ${state.fecha}?`)) return;
    await supabaseClient.from('horarios_disponibles').delete().eq('fecha', state.fecha);
    await listarHorarios();
  });
}

export function setFechaHorarios(fecha) {
  const input = document.getElementById('horarios-fecha');
  if (!input) return;
  input.value = fecha;
  seleccionarFecha(fecha);
}

async function seleccionarFecha(fecha) {
  state.fecha = fecha;
  await listarHorarios();
  renderCopiar();
}

async function listarHorarios() {
  const root = document.getElementById('horarios-lista');
  if (!state.fecha) {
    root.innerHTML = '';
    return;
  }
  root.innerHTML = '<p>Cargando…</p>';

  const { data } = await supabaseClient
    .from('horarios_disponibles')
    .select('id,hora')
    .eq('fecha', state.fecha)
    .order('hora', { ascending: true });

  root.innerHTML = data && data.length > 0
    ? data
        .map(
          (h) => `
        <span class="chip" data-id="${h.id}">
          ${escapeHtml(h.hora)}
          <button type="button" class="chip-quitar" aria-label="Quitar hora ${escapeHtml(h.hora)}">×</button>
        </span>
      `
        )
        .join('')
    : '<p>Sin horas cargadas ese día.</p>';

  root.querySelectorAll('.chip-quitar').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const chip = btn.closest('.chip');
      await supabaseClient.from('horarios_disponibles').delete().eq('id', chip.dataset.id);
      await listarHorarios();
    });
  });
}

function renderCopiar() {
  const root = document.getElementById('horarios-copiar');
  if (!state.fecha) {
    root.innerHTML = '';
    return;
  }

  const [y, m] = state.fecha.split('-').map(Number);
  const primerDia = `${y}-${String(m).padStart(2, '0')}-01`;
  const ultimoDiaNum = new Date(y, m, 0).getDate();
  const ultimoDia = `${y}-${String(m).padStart(2, '0')}-${String(ultimoDiaNum).padStart(2, '0')}`;

  root.innerHTML = `
    <p class="label">Copiar estas horas a otros días</p>
    <div class="copiar-dias-semana">
      ${DIAS_SEMANA.map(
        (d) => `
        <label class="dia-semana-chip">
          <input type="checkbox" value="${d.valor}">
          <span>${d.letra}</span>
        </label>
      `
      ).join('')}
    </div>
    <div class="copiar-rango">
      <label for="copiar-desde">Desde</label>
      <input type="date" id="copiar-desde" value="${primerDia}">
      <label for="copiar-hasta">Hasta</label>
      <input type="date" id="copiar-hasta" value="${ultimoDia}">
    </div>
    <button type="button" id="horarios-copiar-btn" class="btn-primary">Copiar horas a los días marcados</button>
  `;

  document.getElementById('horarios-copiar-btn').addEventListener('click', copiarHoras);
}

async function copiarHoras() {
  const diasSemana = Array.from(document.querySelectorAll('.copiar-dias-semana input:checked')).map((i) => Number(i.value));
  const desde = document.getElementById('copiar-desde').value;
  const hasta = document.getElementById('copiar-hasta').value;
  if (diasSemana.length === 0 || !desde || !hasta || !state.fecha) return;

  const { data: horas } = await supabaseClient.from('horarios_disponibles').select('hora').eq('fecha', state.fecha);
  if (!horas || horas.length === 0) return;

  const fechas = [];
  const cursor = new Date(`${desde}T00:00:00`);
  const fin = new Date(`${hasta}T00:00:00`);
  while (cursor <= fin) {
    const fechaStr = toISODate(cursor);
    if (fechaStr !== state.fecha && diasSemana.includes(cursor.getDay())) {
      fechas.push(fechaStr);
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  if (fechas.length === 0) return;

  const filas = fechas.flatMap((fecha) => horas.map((h) => ({ fecha, hora: h.hora })));
  await supabaseClient.from('horarios_disponibles').upsert(filas, { onConflict: 'fecha,hora', ignoreDuplicates: true });

  document.querySelectorAll('.copiar-dias-semana input:checked').forEach((i) => {
    i.checked = false;
  });
}
