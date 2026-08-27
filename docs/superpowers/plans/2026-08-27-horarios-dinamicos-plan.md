# Horarios Dinámicos, Planilla e Imagen para Redes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar el horario fijo semanal + bloqueos por gestión directa de horas por día desde el panel admin, agregar una planilla completa de reservas, y una imagen semanal descargable de disponibilidad.

**Architecture:** Una tabla nueva de Supabase (`horarios_disponibles`) se vuelve la única fuente de horas ofrecidas por fecha, reemplazando la función hardcodeada `getFixedSlotsForDate` y la tabla `bloqueos`. El resto del sistema (bookings, RLS de reservas, expiración, flujo de pago) no cambia.

**Tech Stack:** HTML/CSS/JS vanilla (sin build), Supabase (Postgres + RLS), `html2canvas` vía CDN (solo en `admin.html`).

**Spec:** `docs/superpowers/specs/2026-08-27-horarios-dinamicos-design.md`

## Global Constraints

- No usar Node.js/npm para tests — no está instalado en esta máquina. Verificar funciones puras ejecutándolas en un navegador real vía `preview_eval` (importando el módulo ES dinámicamente), igual que el resto del proyecto.
- Todo texto que venga de la base de datos (nombre_clienta, telefono, hora, fecha) que se inserte en el DOM debe pasar por `escapeHtml` de `src/js/domUtils.js`.
- No modificar el flujo de creación de reserva de la clienta (`handleSubmit`, adicionales, WhatsApp) — solo cambia de dónde sale la lista de horas disponibles.
- `bloqueos` no se borra de la base de datos, solo se deja de usar en el código.
- Confirmar que el rango horario admite cualquier hora/minuto — sin validar contra un set fijo.

---

### Task 1: Migración SQL — tabla `horarios_disponibles`

**Files:**
- Create: `supabase/migration-2026-08-27-horarios-dinamicos.sql`

**Interfaces:**
- Produces: tabla `horarios_disponibles(id uuid, fecha date, hora text, creada_en timestamptz)` con `unique(fecha, hora)`, políticas RLS: lectura pública, insert/delete solo `authenticated`.

- [ ] **Step 1: Escribir el archivo de migración**

```sql
-- Horarios dinámicos: Amalia agrega/quita horas explícitas por fecha,
-- reemplaza el horario fijo semanal (getFixedSlotsForDate) y la tabla bloqueos.
-- bloqueos NO se borra (evitar migración destructiva), solo se deja de usar en el código.

create table horarios_disponibles (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  hora text not null,
  creada_en timestamptz not null default now(),
  unique (fecha, hora)
);

alter table horarios_disponibles enable row level security;

create policy "horarios lectura publica" on horarios_disponibles
  for select using (true);

create policy "admin agrega horarios" on horarios_disponibles
  for insert with check (auth.role() = 'authenticated');

create policy "admin borra horarios" on horarios_disponibles
  for delete using (auth.role() = 'authenticated');
```

- [ ] **Step 2: Pedir al usuario que ejecute el archivo completo en el SQL Editor de Supabase (proyecto de producción), y confirmar en Table Editor que aparece la tabla `horarios_disponibles` con RLS activado.**

- [ ] **Step 3: Commit**

```bash
git add supabase/migration-2026-08-27-horarios-dinamicos.sql
git commit -m "feat: migración de horarios_disponibles (reemplaza horario fijo + bloqueos)"
```

---

### Task 2: `availability.js` — quitar horario fijo, simplificar `computeAvailableSlots`

**Files:**
- Modify: `src/js/availability.js` (completo, 33 líneas)

**Interfaces:**
- Consumes: nada (módulo puro, sin dependencias externas).
- Produces: `computeAvailableSlots(dateStr, allSlots, bookings)` — ya NO recibe `blocks`. `getFixedSlotsForDate` se elimina completamente (ninguna otra parte del código debe seguir importándola después de este task — se corrige en tasks 3 y 4).

- [ ] **Step 1: Reescribir el archivo completo**

```javascript
export function computeAvailableSlots(dateStr, allSlots, bookings) {
  const activos = ['pendiente_abono', 'confirmada'];
  const horasTomadas = new Set(
    bookings
      .filter((b) => b.fecha === dateStr && activos.includes(b.estado))
      .map((b) => b.hora)
  );
  return allSlots.filter((h) => !horasTomadas.has(h));
}

export function isExpired(booking, nowMs = Date.now()) {
  if (booking.estado !== 'pendiente_abono') return false;
  return new Date(booking.expira_en).getTime() < nowMs;
}

export function computeExpiryTimestamp(fromDate = new Date(), minutesFromNow = 30) {
  return new Date(fromDate.getTime() + minutesFromNow * 60000).toISOString();
}
```

- [ ] **Step 2: Verificar en navegador (no hay Node.js disponible)**

Con un servidor estático corriendo sobre `src/` (`amalia-beauty-static`, puerto 8420), usar `preview_eval` para importar el módulo y correr estas aserciones:

```javascript
import('/js/availability.js').then((m) => {
  const bookings = [
    { fecha: '2026-09-08', hora: '10:00', estado: 'confirmada' },
    { fecha: '2026-09-08', hora: '12:00', estado: 'cancelada' },
  ];
  const libres = m.computeAvailableSlots('2026-09-08', ['10:00', '12:00', '16:30'], bookings);
  console.log(JSON.stringify(libres) === JSON.stringify(['12:00', '16:30']) ? 'PASS' : 'FAIL: ' + JSON.stringify(libres));
});
```

Expected: `"PASS"` en consola (12:00 vuelve a estar libre porque su reserva está cancelada; 10:00 sigue tomado; 16:30 nunca tuvo reserva).

- [ ] **Step 3: Commit**

```bash
git add src/js/availability.js
git commit -m "feat: quitar horario fijo hardcodeado de availability.js"
```

---

### Task 3: `monthCalendar.js` — `computeDaySlots` recibe el mapa de horarios en vez de calcularlo

**Files:**
- Modify: `src/js/monthCalendar.js:1,22-28`

**Interfaces:**
- Consumes: `computeAvailableSlots(dateStr, allSlots, bookings)` de `availability.js` (Task 2, ya sin `blocks`).
- Produces: `computeDaySlots(dateStr, allSlotsPorFecha, bookings)` donde `allSlotsPorFecha` es un objeto plano `{ [fecha]: string[] }`. `getCalendarGrid` y `countActiveBookings` no cambian.

- [ ] **Step 1: Editar el import (línea 1) y `computeDaySlots` (líneas 22-28)**

```javascript
import { computeAvailableSlots } from './availability.js';
```

```javascript
export function computeDaySlots(dateStr, allSlotsPorFecha, bookings) {
  const allSlots = allSlotsPorFecha[dateStr] || [];
  const freeSlots = computeAvailableSlots(dateStr, allSlots, bookings);
  const freeSet = new Set(freeSlots);
  const takenSlots = allSlots.filter((h) => !freeSet.has(h));
  return { allSlots, freeSlots, takenSlots };
}
```

- [ ] **Step 2: Verificar en navegador**

```javascript
import('/js/monthCalendar.js').then((m) => {
  const allSlotsPorFecha = { '2026-09-08': ['10:00', '16:30'] };
  const bookings = [{ fecha: '2026-09-08', hora: '10:00', estado: 'confirmada' }];
  const r = m.computeDaySlots('2026-09-08', allSlotsPorFecha, bookings);
  const ok = JSON.stringify(r.freeSlots) === JSON.stringify(['16:30'])
    && JSON.stringify(r.takenSlots) === JSON.stringify(['10:00']);
  console.log(ok ? 'PASS' : 'FAIL: ' + JSON.stringify(r));

  const rVacio = m.computeDaySlots('2026-09-09', allSlotsPorFecha, bookings);
  console.log(rVacio.allSlots.length === 0 ? 'PASS vacio' : 'FAIL vacio: ' + JSON.stringify(rVacio));
});
```

Expected: `"PASS"` y `"PASS vacio"` (una fecha sin entrada en el mapa queda con `allSlots` vacío, es decir cerrada).

- [ ] **Step 3: Commit**

```bash
git add src/js/monthCalendar.js
git commit -m "feat: computeDaySlots recibe horarios por fecha en vez de calcularlos"
```

---

### Task 4: `booking.js` — consumir `horarios_disponibles`, quitar caso especial de domingo

**Files:**
- Modify: `src/js/booking.js:34-42` (`fetchMonthData`), `60-135` (`renderMonth`), `137-177` (`renderDayDetail`)

**Interfaces:**
- Consumes: `computeDaySlots(dateStr, allSlotsPorFecha, bookings)` de Task 3.
- Produces: sin cambios de interfaz pública (sigue siendo un script de página, no exporta nada).

- [ ] **Step 1: Reemplazar `fetchMonthData` (líneas 34-42)**

```javascript
async function fetchMonthData(year, month) {
  const { first, last } = monthRange(year, month);
  const [{ data: bookings, error: bookingsError }, { data: horarios, error: horariosError }] = await Promise.all([
    supabaseClient.from('public_slots').select('fecha,hora,estado').gte('fecha', first).lte('fecha', last),
    supabaseClient.from('horarios_disponibles').select('fecha,hora').gte('fecha', first).lte('fecha', last),
  ]);
  if (bookingsError || horariosError) return { bookings: [], allSlotsPorFecha: {} };

  const allSlotsPorFecha = {};
  (horarios || []).forEach(({ fecha, hora }) => {
    if (!allSlotsPorFecha[fecha]) allSlotsPorFecha[fecha] = [];
    allSlotsPorFecha[fecha].push(hora);
  });
  Object.values(allSlotsPorFecha).forEach((horas) => horas.sort());

  return { bookings: bookings || [], allSlotsPorFecha };
}
```

- [ ] **Step 2: Actualizar `renderMonth` — destructuring (línea 66), `dayCell` (líneas 70-84), y las dos llamadas a `renderDayDetail` (líneas 132, y la de `irAOtroMes` no llama a renderDayDetail directamente, revisar solo la de línea 132)**

Reemplazar:
```javascript
  const { bookings, blocks } = await fetchMonthData(year, month);
```
por:
```javascript
  const { bookings, allSlotsPorFecha } = await fetchMonthData(year, month);
```

Reemplazar el bloque `dayCell` completo (líneas 70-84):
```javascript
  const dayCell = (dateStr) => {
    if (!dateStr) return '<div></div>';
    const isPast = dateStr < hoy;
    const dayNum = Number(dateStr.slice(-2));

    const { freeSlots, allSlots } = computeDaySlots(dateStr, allSlotsPorFecha, bookings);

    if (isPast || allSlots.length === 0) {
      return `<div class="cal-day cal-day-closed">${dayNum}</div>`;
    }

    const status = freeSlots.length > 0 ? 'free' : 'full';
    const selected = dateStr === state.fecha ? ' cal-day-selected' : '';
    return `<button type="button" class="cal-day cal-day-${status}${selected}" data-fecha="${dateStr}">${dayNum}<span class="cal-dot"></span></button>`;
  };
```

Reemplazar la llamada dentro del listener de click de día (línea 132):
```javascript
      renderDayDetail(bookings, allSlotsPorFecha);
```

- [ ] **Step 3: Actualizar `renderDayDetail` (líneas 137-177) — firma y llamada a `computeDaySlots`**

```javascript
function renderDayDetail(bookings, allSlotsPorFecha) {
  const root = document.getElementById('day-detail');
  if (!state.fecha) {
    root.innerHTML = '';
    return;
  }

  const { allSlots, freeSlots } = computeDaySlots(state.fecha, allSlotsPorFecha, bookings);
  const freeSet = new Set(freeSlots);

  if (allSlots.length === 0) {
```
(el resto del cuerpo de la función, desde `const whatsappUrl = ...` en adelante, no cambia — se mantiene tal cual está hoy).

- [ ] **Step 4: Verificar en navegador real (con datos de prueba insertados manualmente en Supabase, o usando la fecha de hoy si ya hay horarios cargados por el Task 6)**

Levantar `amalia-beauty-static`, abrir `index.html`, confirmar en consola: sin errores, el calendario carga, un día sin horarios se ve cerrado, un día con horarios cargados se ve libre/completo según corresponda. No hace falta un caso de prueba automatizado aquí — es un flujo que depende de datos reales en Supabase, se verifica visualmente.

- [ ] **Step 5: Commit**

```bash
git add src/js/booking.js
git commit -m "feat: booking.js consume horarios_disponibles en vez de horario fijo + bloqueos"
```

---

### Task 5: `adminCalendar.js` — quitar caso especial de domingo, sincronizar con el panel de horarios

**Files:**
- Modify: `src/js/adminCalendar.js:1-2` (imports), `20-23` (`renderAdminCalendar`), `42-51` (`dayCell` de `renderAdminMonth`), `136-140` (sync de fecha al final de `renderAdminDayDetail`)

**Interfaces:**
- Consumes: `computeDaySlots` de Task 3 (nuevo import).
- Produces: `renderAdminCalendar(container)` sin cambios de firma. El contenedor `admin-day-detail` ahora incluye también un contenedor `admin-horarios-root` (para Task 6).

- [ ] **Step 1: Agregar import de `computeDaySlots` (línea 2)**

```javascript
import { getCalendarGrid, countActiveBookings, computeDaySlots } from './monthCalendar.js';
```

- [ ] **Step 2: `renderAdminCalendar` (líneas 20-23) — agregar el contenedor del panel de horarios**

```javascript
export async function renderAdminCalendar(container) {
  container.innerHTML = '<div id="admin-cal-root"></div><div id="admin-day-detail"></div><div id="admin-horarios-root"></div>';
  await renderAdminMonth();
}
```

- [ ] **Step 3: `renderAdminMonth` — traer también `horarios_disponibles` del mes y usar `computeDaySlots` en `dayCell` (líneas 33-51)**

Reemplazar el bloque de consulta y `dayCell`:
```javascript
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
```

Nota: el `cal-day-closed` ahora sigue siendo clickeable (no `<div>`) para que Amalia pueda hacer clic en un día vacío y empezar a cargarle horarios desde cero — por eso se usa `<button>` en ambos casos, a diferencia del calendario público donde un día cerrado no es clickeable.

- [ ] **Step 4: `renderAdminDayDetail` — reemplazar el sync con `bloqueo-fecha` (líneas 136-140) por el sync con el panel de horarios**

```javascript
  setFechaHorarios(fecha);
```

Agregar el import correspondiente al inicio del archivo (se completa en Task 6, cuando exista `adminHorarios.js`):
```javascript
import { setFechaHorarios } from './adminHorarios.js';
```

- [ ] **Step 5: Commit**

```bash
git add src/js/adminCalendar.js
git commit -m "feat: adminCalendar usa horarios_disponibles, dias vacios quedan clickeables"
```

(Este commit puede fallar la verificación hasta que exista `adminHorarios.js` — Task 6 se hace inmediatamente después, en la misma sesión de trabajo, antes de considerar Task 5 "terminado". Si se prefiere, fusionar Tasks 5 y 6 en un solo commit.)

---

### Task 6: `adminHorarios.js` (nuevo) — panel "Horarios del día"

**Files:**
- Create: `src/js/adminHorarios.js`
- Modify: `src/js/admin.js` (quitar sección de bloqueos, montar el panel nuevo)

**Interfaces:**
- Consumes: `getCalendarGrid` de `monthCalendar.js`, `escapeHtml` de `domUtils.js`, `supabaseClient` de `supabaseClient.js`.
- Produces: `renderHorariosPanel(container)` (monta el panel, sin fecha seleccionada aún) y `setFechaHorarios(fecha)` (selecciona una fecha desde afuera — usado por `adminCalendar.js` Task 5).

- [ ] **Step 1: Crear `src/js/adminHorarios.js` completo**

```javascript
import { supabaseClient } from './supabaseClient.js';
import { escapeHtml } from './domUtils.js';
import { getCalendarGrid } from './monthCalendar.js';

const state = { fecha: null };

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
  const weeks = getCalendarGrid(y, m - 1);
  const dias = weeks.flat().filter((d) => d && d !== state.fecha);

  root.innerHTML = `
    <p class="label">Copiar estas horas a otros días</p>
    <div id="horarios-copiar-dias">
      ${dias
        .map(
          (d) => `
        <label class="dia-check">
          <input type="checkbox" value="${d}">
          ${Number(d.slice(-2))}
        </label>
      `
        )
        .join('')}
    </div>
    <button type="button" id="horarios-copiar-btn" class="btn-primary">Copiar horas a los días marcados</button>
  `;

  document.getElementById('horarios-copiar-btn').addEventListener('click', copiarHoras);
}

async function copiarHoras() {
  const marcados = Array.from(document.querySelectorAll('#horarios-copiar-dias input:checked')).map((i) => i.value);
  if (marcados.length === 0 || !state.fecha) return;

  const { data: horas } = await supabaseClient.from('horarios_disponibles').select('hora').eq('fecha', state.fecha);
  if (!horas || horas.length === 0) return;

  const filas = marcados.flatMap((fecha) => horas.map((h) => ({ fecha, hora: h.hora })));
  await supabaseClient.from('horarios_disponibles').upsert(filas, { onConflict: 'fecha,hora', ignoreDuplicates: true });

  document.querySelectorAll('#horarios-copiar-dias input:checked').forEach((i) => {
    i.checked = false;
  });
}
```

- [ ] **Step 2: Editar `src/js/admin.js` — quitar toda la sección de bloqueos, montar el panel de horarios**

Reemplazar el import de la línea 4:
```javascript
import { renderHorariosPanel } from './adminHorarios.js';
```

Reemplazar `renderBookings` (líneas 50-56):
```javascript
async function renderBookings() {
  const dashboard = document.getElementById('admin-dashboard');
  dashboard.innerHTML = '<h2>Agenda</h2><div id="admin-calendar-container"></div>';

  await renderAdminCalendar(document.getElementById('admin-calendar-container'));
  renderHorariosPanel(document.getElementById('admin-horarios-root'));
}
```

Eliminar por completo las funciones `actualizarHorasBloqueo`, `renderBloqueos`, `listBloqueos` (líneas 58-119 del archivo original) y el import de `getFixedSlotsForDate` (línea 4 original, ya eliminada del archivo en Task 2 de todas formas).

- [ ] **Step 3: Verificar en navegador real**

Levantar `amalia-beauty-static`, ir a `admin.html`, iniciar sesión, y en la consola del navegador confirmar sin errores. Luego, con `preview_eval`, simular: seleccionar una fecha en `#horarios-fecha`, agregar una hora `16:30` vía el formulario, confirmar que aparece como chip en `#horarios-lista`, quitarla con el botón `×` y confirmar que desaparece.

- [ ] **Step 4: Commit**

```bash
git add src/js/adminHorarios.js src/js/admin.js src/js/adminCalendar.js
git commit -m "feat: panel Horarios del dia reemplaza Bloquear dia u horario"
```

---

### Task 7: `adminPlanilla.js` (nuevo) — planilla de reservas con confirmar pago

**Files:**
- Create: `src/js/adminPlanilla.js`
- Modify: `src/js/adminCalendar.js` (extraer lógica de confirmar pago a una función exportada reusable)
- Modify: `src/js/admin.js` (montar la planilla)

**Interfaces:**
- Consumes: `escapeHtml` de `domUtils.js`, `supabaseClient` de `supabaseClient.js`.
- Produces: `renderPlanilla(container)`. También expone (desde `adminCalendar.js`) `confirmarPago(id)` reusable.

- [ ] **Step 1: En `adminCalendar.js`, extraer la confirmación de pago a una función exportada**

Reemplazar el listener de `.confirm-btn` dentro de `renderAdminDayDetail` (líneas 126-134 del archivo original):
```javascript
  root.querySelectorAll('.confirm-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = btn.closest('.booking-item');
      await confirmarPago(item.dataset.id);
      item.querySelector('.estado').textContent = 'confirmada';
      btn.remove();
    });
  });
```

Agregar al final del archivo (fuera de cualquier función), como export nuevo:
```javascript
export async function confirmarPago(id) {
  await supabaseClient.from('bookings').update({ estado: 'confirmada' }).eq('id', id);
}
```

- [ ] **Step 2: Crear `src/js/adminPlanilla.js` completo**

```javascript
import { supabaseClient } from './supabaseClient.js';
import { escapeHtml } from './domUtils.js';
import { confirmarPago } from './adminCalendar.js';

export async function renderPlanilla(container) {
  container.innerHTML = '<h2>Planilla de reservas</h2><div id="planilla-tabla">Cargando…</div>';

  const { data: reservas } = await supabaseClient
    .from('bookings')
    .select('id,nombre_clienta,telefono,fecha,hora,estado,incluye_kapping,incluye_spa,incluye_retiro,services(nombre)')
    .order('fecha', { ascending: true })
    .order('hora', { ascending: true });

  const adicionalesTexto = (b) => {
    const items = [];
    if (b.incluye_kapping) items.push('Kapping');
    if (b.incluye_spa) items.push('Spa de manos');
    if (b.incluye_retiro) items.push('Retiro de trabajo');
    return items.length ? items.join(', ') : '—';
  };

  const filaHtml = (b) => `
    <tr data-id="${b.id}">
      <td>${escapeHtml(b.fecha)}</td>
      <td>${escapeHtml(b.hora)}</td>
      <td>${escapeHtml(b.nombre_clienta)}</td>
      <td>${escapeHtml(b.telefono)}</td>
      <td>${escapeHtml(b.services?.nombre ?? '')}</td>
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
          <tr><th>Fecha</th><th>Hora</th><th>Clienta</th><th>Teléfono</th><th>Servicio</th><th>Adicionales</th><th>Estado</th><th></th></tr>
        </thead>
        <tbody>${reservas.map(filaHtml).join('')}</tbody>
      </table>
    `;

  root.querySelectorAll('.confirm-planilla-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fila = btn.closest('tr');
      await confirmarPago(fila.dataset.id);
      fila.querySelector('[class^="estado-"]').textContent = 'confirmada';
      fila.querySelector('[class^="estado-"]').className = 'estado-confirmada';
      btn.remove();
    });
  });
}
```

- [ ] **Step 3: En `admin.js`, montar la planilla junto al resto del dashboard**

En `renderBookings` (ya editada en Task 6), agregar el contenedor y la llamada:
```javascript
async function renderBookings() {
  const dashboard = document.getElementById('admin-dashboard');
  dashboard.innerHTML = '<h2>Agenda</h2><div id="admin-calendar-container"></div><div id="admin-horarios-root"></div><div id="admin-planilla-root"></div>';

  await renderAdminCalendar(document.getElementById('admin-calendar-container'));
  renderHorariosPanel(document.getElementById('admin-horarios-root'));
  await renderPlanilla(document.getElementById('admin-planilla-root'));
}
```

Nota: como `renderAdminCalendar` ya crea su propio `admin-horarios-root` internamente (Task 5, Step 2) dentro de `admin-calendar-container`, no crear un segundo `<div id="admin-horarios-root">` acá — dejar que `renderHorariosPanel` monte sobre el que ya existe dentro de `admin-calendar-container`. Ajustar el `dashboard.innerHTML` de arriba para NO incluir `<div id="admin-horarios-root"></div>` (ya viene de adentro):
```javascript
  dashboard.innerHTML = '<h2>Agenda</h2><div id="admin-calendar-container"></div><div id="admin-planilla-root"></div>';
```

Agregar el import correspondiente al inicio de `admin.js`:
```javascript
import { renderPlanilla } from './adminPlanilla.js';
```

- [ ] **Step 4: Verificar en navegador real**

Con al menos una reserva de prueba en la base (o creando una desde el flujo público), confirmar que la planilla la muestra en la fila correcta, ordenada, y que el botón "Confirmar pago" cambia el estado tanto en la planilla como (al recargar) en el detalle del calendario admin.

- [ ] **Step 5: Commit**

```bash
git add src/js/adminPlanilla.js src/js/adminCalendar.js src/js/admin.js
git commit -m "feat: planilla de reservas con confirmar pago"
```

---

### Task 8: `adminImagenRedes.js` (nuevo) — imagen semanal descargable

**Files:**
- Create: `src/js/adminImagenRedes.js`
- Modify: `src/admin.html` (agregar script CDN de `html2canvas` y contenedor)
- Modify: `src/js/admin.js` (montar la sección)

**Interfaces:**
- Consumes: `getCalendarGrid`, `computeDaySlots` de `monthCalendar.js`, `escapeHtml` de `domUtils.js`, `supabaseClient`, y el global `html2canvas` (cargado por `<script>` en `admin.html`, no por import ES).
- Produces: `renderImagenRedes(container)`.

- [ ] **Step 1: En `src/admin.html`, agregar el script de `html2canvas` (después del script de Supabase, antes del script de módulo)**

```html
  <script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"></script>
```

- [ ] **Step 2: Crear `src/js/adminImagenRedes.js` completo**

```javascript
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
```

- [ ] **Step 3: En `admin.js`, montar la sección**

Ajustar `renderBookings` (última vez, agregando el contenedor e import):
```javascript
async function renderBookings() {
  const dashboard = document.getElementById('admin-dashboard');
  dashboard.innerHTML = '<h2>Agenda</h2><div id="admin-calendar-container"></div><div id="admin-planilla-root"></div><div id="admin-imagen-root"></div>';

  await renderAdminCalendar(document.getElementById('admin-calendar-container'));
  renderHorariosPanel(document.getElementById('admin-horarios-root'));
  await renderPlanilla(document.getElementById('admin-planilla-root'));
  renderImagenRedes(document.getElementById('admin-imagen-root'));
}
```

Agregar el import:
```javascript
import { renderImagenRedes } from './adminImagenRedes.js';
```

- [ ] **Step 4: Verificar en navegador real**

Con horas cargadas (del Task 6) en al menos un día de la semana visible, confirmar que la vista previa muestra los bloques por día con horas libres/ocupadas diferenciadas visualmente, que navegar semana anterior/siguiente actualiza la vista, y que "Descargar imagen" efectivamente dispara una descarga de PNG (revisar en `preview_network` o el listado de descargas del navegador).

- [ ] **Step 5: Commit**

```bash
git add src/js/adminImagenRedes.js src/js/admin.js src/admin.html
git commit -m "feat: imagen semanal de disponibilidad descargable para redes"
```

---

### Task 9: CSS — estilos nuevos en `src/css/styles.css`

**Files:**
- Modify: `src/css/styles.css` (agregar al final, `admin.html` no carga `theme.css`)

**Interfaces:**
- Consumes: variables ya definidas en `:root` (`--color-primary`, `--color-primary-dark`, `--color-gold`, `--color-bg-alt`, `--radius`).
- Produces: clases nuevas usadas por Tasks 6, 7, 8: `.chip`, `.chip-quitar`, `.dia-check`, `.btn-vaciar`, `.planilla` (+ `.estado-*`), `.semana-nav`, `#imagen-preview-wrap`, `.imagen-header`, `.imagen-dia` (+ `-cerrado`), `.imagen-horas`, `.imagen-hora` (+ `-libre`/`-ocupada`), `.imagen-leyenda`.

- [ ] **Step 1: Agregar al final de `src/css/styles.css`**

```css
/* Horarios dinámicos */
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-bg-alt);
  border: 1px solid var(--color-primary);
  border-radius: var(--radius);
  padding: 6px 10px;
  margin: 4px 6px 4px 0;
  font-size: 14px;
}

.chip-quitar {
  background: none;
  border: none;
  color: var(--color-primary-dark);
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  padding: 0;
}

.btn-vaciar {
  background: #b00020;
  margin-top: 8px;
}

.dia-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 4px 8px 4px 0;
  font-size: 14px;
}

/* Planilla de reservas */
.planilla {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 12px;
}

.planilla th, .planilla td {
  text-align: left;
  padding: 8px 6px;
  border-bottom: 1px solid var(--color-bg-alt);
}

.planilla .estado-pendiente_abono { color: #a67c00; font-weight: 600; }
.planilla .estado-confirmada { color: #1a7d3a; font-weight: 600; }
.planilla .estado-cancelada, .planilla .estado-expirada { color: #999; }

/* Imagen para redes */
.semana-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

#imagen-preview-wrap {
  max-width: 340px;
  overflow: hidden;
  border: 1px solid var(--color-bg-alt);
  border-radius: var(--radius);
  margin-bottom: 12px;
}

#imagen-canvas {
  width: 340px;
  padding: 20px 16px;
  background: #fff9f7;
  box-sizing: border-box;
}

.imagen-header {
  text-align: center;
  margin-bottom: 16px;
}

.imagen-header img {
  height: 70px;
}

.imagen-dia {
  border-bottom: 1px solid var(--color-bg-alt);
  padding: 8px 0;
}

.imagen-dia-cerrado {
  opacity: 0.5;
}

.imagen-horas {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.imagen-hora {
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 10px;
}

.imagen-hora-libre {
  background: var(--color-gold);
  color: #fff;
}

.imagen-hora-ocupada {
  background: #e0e0e0;
  color: #888;
  text-decoration: line-through;
}

.imagen-leyenda {
  display: flex;
  gap: 10px;
  justify-content: center;
  margin-top: 12px;
}
```

- [ ] **Step 2: Verificar visualmente en navegador (screenshot de la sección "Imagen para redes" en el panel admin)**

- [ ] **Step 3: Commit**

```bash
git add src/css/styles.css
git commit -m "style: estilos de horarios, planilla e imagen para redes"
```

---

### Task 10: Verificación end-to-end y despliegue

**Files:** ninguno nuevo — solo verificación y merge.

- [ ] **Step 1: Con el servidor `amalia-beauty-static` (puerto 8420, sirve `src/`), flujo completo en `admin.html`:**
  1. Login.
  2. Seleccionar el 8 de septiembre de 2026 en el calendario admin.
  3. Agregar 4 horas distintas (ej. `10:00`, `12:30`, `15:00`, `16:30`) desde el panel de horarios.
  4. Confirmar que las 4 aparecen como chips.
  5. Marcar 2 días más del mes y copiar las horas — confirmar que quedan cargadas ahí también (revisar seleccionando esos días).
  6. Quitar una hora con el botón `×` y confirmar que desaparece.
  7. Abrir "Imagen para redes", confirmar que el 8 de septiembre aparece con las horas cargadas, descargar la imagen y confirmar que el archivo se genera.
  8. Revisar la planilla de reservas (vacía si no hay reservas de prueba, o con datos si se crea una).

- [ ] **Step 2: Flujo público — con el mismo servidor, abrir `index.html`:**
  1. Ir al 8 de septiembre en el calendario — debe verse como día con cupos.
  2. Seleccionar una de las 4 horas cargadas, elegir un servicio, completar el formulario (sin enviar de verdad, o completar sabiendo que crea una reserva real de prueba a borrar después).
  3. Confirmar que un día sin horarios cargados (cualquier otro día de septiembre) se ve cerrado.

- [ ] **Step 3: Revisar consola y network del navegador en ambas páginas — sin errores, sin requests fallidos.**

- [ ] **Step 4: Si se creó alguna reserva de prueba en el paso 2, borrarla desde Supabase (Table Editor) o dejar registrado que hay que borrarla.**

- [ ] **Step 5: Merge y despliegue**

```bash
git checkout main
git merge <rama-de-trabajo-si-se-uso> --no-edit
git push origin main
```

(Si todo el trabajo se hizo directo en `main`, este paso es solo el `push`.)

- [ ] **Step 6: Confirmar con el usuario que `horarios_disponibles` fue creada en el Supabase de producción (Task 1) — sin eso, el sitio en Vercel mostrará todo cerrado aunque el código esté bien.**
