# Horarios dinámicos, planilla de reservas e imagen para redes

**Fecha:** 2026-08-27
**Estado:** Diseño aprobado por el usuario en chat, pendiente de plan de implementación.

## 1. Contexto y objetivo

Hoy los horarios disponibles del sitio están hardcodeados por día de la semana (`getFixedSlotsForDate` en `src/js/availability.js`: Lunes a viernes 10:00/15:00/18:00, Sábado 9:00/12:00/15:00/18:00, Domingo cerrado), y el panel admin solo puede *bloquear* horas de ese set fijo (tabla `bloqueos`). En la práctica el horario real de Amalia cambia mes a mes y no calza con ese patrón fijo — hoy ella lo resuelve subiendo una foto armada a mano con los días/horas disponibles a sus redes, y sus clientas agendan mirando esa foto y escribiéndole.

Objetivo de este cambio: que Amalia controle 100% qué horas existen cada día desde el panel admin (sin patrón fijo de base), que el sitio público refleje eso en tiempo real, y que se le facilite seguir comunicando su disponibilidad por redes sociales con una imagen generada automáticamente desde los mismos datos (en vez de armarla a mano).

Tres piezas, todas dentro de este mismo spec porque comparten el mismo cambio de modelo de datos:
1. **Horarios dinámicos** — reemplaza el horario fijo + bloqueos por una gestión directa de horas por día.
2. **Planilla de reservas** — tabla completa y ordenada de todas las reservas, con acción de confirmar pago.
3. **Imagen para redes** — genera una imagen descargable (estilo historia de Instagram) con la disponibilidad de un rango de fechas, para que Amalia la suba a sus redes sin armarla a mano.

## 2. Alcance ya decidido con el usuario

- Se **elimina** el concepto de horario fijo por día de la semana y la tabla `bloqueos` — reemplazados por una tabla nueva donde Amalia agrega/quita horas explícitas por fecha.
- Las horas admiten **minutos libres** (ej. 16:30), no solo horas en punto.
- El botón de **"Confirmar pago"** (cambia una reserva de `pendiente_abono` a `confirmada`) ya existe hoy en `src/js/adminCalendar.js` y **no se toca** — sigue siendo el mecanismo para aceptar la hora de una clienta una vez comprobada la transferencia. Se agrega también, como acceso directo, en la nueva planilla de reservas (mismo comportamiento, no una lógica nueva).
- **Sin precarga de horarios**: el lanzamiento real del sitio es en septiembre 2026, y agosto usaba "su sistema antiguo" (no el sitio). Sale a producción con `horarios_disponibles` completamente vacía — Amalia carga septiembre desde cero, a propósito, para aprender a usar el panel.
- La imagen para redes vive **dentro del panel admin**, protegida por el login existente — no es una página pública.

## 3. Modelo de datos

### 3.1 Tabla nueva: `horarios_disponibles`

```sql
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

- `hora` sigue siendo `text` en formato `"HH:MM"` (24 horas, con cero a la izquierda — ej. `"09:00"`, `"16:30"`), igual formato que ya usa `bookings.hora` hoy. Ordenar por `hora` como texto ya da orden cronológico correcto porque el formato es de ancho fijo.
- El `unique(fecha, hora)` evita duplicar la misma hora dos veces el mismo día — importante para que "copiar horas a otros días" pueda insertar sin chocar (usar `upsert` con `onConflict: 'fecha,hora', ignoreDuplicates: true` o `insert` con `on conflict do nothing` vía SQL si se hace RPC).
- Si un día no tiene ninguna fila en esta tabla, ese día está cerrado — no hace falta ningún flag explícito de "cerrado".

### 3.2 Tabla `bloqueos`: se deja de usar, no se borra

No se elimina la tabla de la base de datos (evitar una migración destructiva innecesaria), pero:
- Se quita toda referencia a `bloqueos` del código: `src/js/admin.js` (formulario "Bloquear día u horario"), `src/js/booking.js` (`fetchMonthData` deja de consultarla), `src/js/availability.js` (`computeAvailableSlots` deja de recibir/usar el parámetro `blocks`).
- Su política RLS de lectura pública puede quedar como está (no hace daño, simplemente nadie la consulta más).

### 3.3 Cambios en `src/js/availability.js`

- **Se elimina** `getFixedSlotsForDate(dateStr)` — ya no hay patrón fijo por día de la semana.
- `computeAvailableSlots(dateStr, allSlots, bookings)` — pierde el parámetro `blocks`. `allSlots` ahora se obtiene consultando `horarios_disponibles` para esa fecha, no de una función pura hardcodeada.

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
```

- `isExpired` y `computeExpiryTimestamp` no cambian.

### 3.4 Cambios en `src/js/monthCalendar.js`

- `computeDaySlots(dateStr, bookings, blocks)` → `computeDaySlots(dateStr, allSlotsPorFecha, bookings)`, donde `allSlotsPorFecha` es un `Map<fecha, string[]>` (o un objeto plano) ya cargado desde `horarios_disponibles` para el mes visible — reemplaza la llamada interna a `getFixedSlotsForDate`.

```javascript
export function computeDaySlots(dateStr, allSlotsPorFecha, bookings) {
  const allSlots = allSlotsPorFecha[dateStr] || [];
  const freeSlots = computeAvailableSlots(dateStr, allSlots, bookings);
  const freeSet = new Set(freeSlots);
  const takenSlots = allSlots.filter((h) => !freeSet.has(h));
  return { allSlots, freeSlots, takenSlots };
}
```

### 3.5 Cambios en `src/js/booking.js`

- `fetchMonthData(year, month)` agrega una tercera consulta a `horarios_disponibles` (select `fecha,hora`, filtrado por rango de fechas del mes) y deja de consultar `bloqueos`.
- El render del calendario público (`dayCell`) deja de tratar el domingo como cerrado por regla especial (`dow === 0`) — ahora un día está cerrado únicamente si `computeDaySlots(...).allSlots` viene vacío. Esto abre la posibilidad natural de que Amalia agregue horas un domingo si quiere, sin cambios de código.

### 3.6 Cambios en `src/js/admin.js` y `src/js/adminCalendar.js`

- Se elimina la sección "Bloquear día u horario" (`renderBloqueos`, `actualizarHorasBloqueo`, `listBloqueos`) de `admin.js`.
- Se agrega una sección nueva "Horarios del día" (ver sección 4).
- `adminCalendar.js` sigue mostrando el calendario mensual con el conteo de reservas por día; al seleccionar un día, además de la lista de reservas de ese día, se conecta con la nueva sección de horarios (mismo patrón que hoy usa para sincronizar la fecha del formulario de bloqueos: dispara el cambio de fecha hacia el panel de horarios).
- El indicador visual del día en el calendario admin puede seguir mostrando el conteo de reservas; opcionalmente se agrega un indicador de "sin horarios cargados" para que Amalia vea de un vistazo qué días de un mes nuevo todavía no ha configurado (mejora útil, no crítica).

## 4. Panel admin — "Horarios del día"

Reemplaza la sección "Bloquear día u horario" existente en `admin.html`/`admin.js`.

**UI:**
- Input de fecha (se sincroniza con el día seleccionado en el calendario admin, igual que hace hoy el formulario de bloqueos).
- Lista de horas ya cargadas para esa fecha, cada una como chip con botón "Quitar" (borra la fila de `horarios_disponibles`).
- Formulario para agregar: `<input type="time">` (sin restricción de `step`, para permitir cualquier minuto) + botón "Agregar hora" → `insert` en `horarios_disponibles` con esa `fecha`+`hora`. Si ya existe (choca con el `unique`), se ignora el error de duplicado silenciosamente (no rompe la UI) y simplemente se refresca la lista.
- Botón **"Vaciar día"** — borra todas las filas de `horarios_disponibles` para esa fecha (con una confirmación simple tipo `confirm()` del navegador, porque es una acción destructiva sobre datos que ella cargó).
- Sección **"Copiar a otros días"**: checkboxes de los días del mes actualmente visible en el calendario admin (reutiliza la grilla que ya existe), botón "Copiar horas a los días marcados" → inserta el mismo set de horas de la fecha actual en cada fecha marcada (usando `upsert`/`on conflict do nothing` para no chocar con horas que esos días ya pudieran tener).

**Validación:** no se valida contra ningún horario "permitido" — Amalia puede agregar cualquier hora, es la dueña del negocio y el sistema confía en su criterio (no hay reglas de negocio que lo restrinjan).

## 5. Panel admin — Planilla de reservas

Sección nueva (puede vivir en su propio bloque dentro de `admin.html`, debajo o al lado del calendario admin — no reemplaza el calendario, lo complementa).

**Consulta:** todas las filas de `bookings` (tabla completa, con PII — solo accesible porque el admin está autenticado, misma política RLS `"reservas lectura solo admin"` que ya existe), con join a `services(nombre)`, ordenadas por `fecha` ascendente y luego `hora` ascendente.

**Columnas de la tabla:**

| Fecha | Hora | Clienta | Teléfono | Servicio | Adicionales | Estado | Acción |
|---|---|---|---|---|---|---|---|

- **Adicionales**: texto derivado de `incluye_kapping`/`incluye_spa`/`incluye_retiro` (mismo patrón que ya usa `adminCalendar.js` para listar adicionales en el detalle del día — reutilizar esa función, no reescribirla).
- **Estado**: texto + color (pendiente de abono / confirmada / cancelada / expirada), mismo criterio visual que ya existe en `booking-item`.
- **Acción**: botón "Confirmar pago" visible solo si el estado es `pendiente_abono` — dispara exactamente la misma lógica que ya existe en `adminCalendar.js` para confirmar una reserva (se extrae a una función compartida si hace falta, no se duplica código).
- Todo el texto de clienta/teléfono pasa por `escapeHtml` (ya existe en `src/js/domUtils.js`), igual que en el resto del panel admin — es dato de terceros, no confiar en él al insertar en el DOM.

## 6. Panel admin — Imagen para redes

Sección nueva en `admin.html`, con:

- Selector de semana (por defecto: la semana actual, hoy + 6 días; con flechas para ir a la semana anterior/siguiente — igual patrón de navegación que ya usa el calendario mensual).
- Vista previa en pantalla: un contenedor de proporción vertical (formato historia de Instagram, 1080×1920 lógico, escalado a la pantalla) con el logo de Amalia Beauty, el rango de la semana, y un bloque por cada uno de los 7 días mostrando **todas** las horas de ese día (viene de `horarios_disponibles`), cada una marcada como **libre** u **ocupada** (usa el mismo cálculo que ya hace `computeDaySlots`: `freeSlots` vs `takenSlots`) con un estilo visual distinto para cada estado (ej. color relleno vs. tachado/atenuado — mismo lenguaje visual que ya usan `.cal-day-free`/`.cal-day-full` en el sitio). Días sin ninguna hora cargada se muestran como cerrados, igual que en el calendario público.
- Botón **"Descargar imagen"** — usa `html2canvas` (CDN, MIT license) para capturar ese contenedor y descargarlo como PNG (`<a download>` con el resultado de `canvas.toDataURL()`).

**Dependencia nueva:** `html2canvas` vía CDN (`<script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"></script>`) — se carga solo en `admin.html`, no en el sitio público, así que no afecta el rendimiento de la página que ven las clientas.

**Fuera de alcance de esta primera versión:** publicar automáticamente a Instagram (requeriría API de Meta Business, verificación de la cuenta, permisos — mucho más grande que esto). Amalia sigue subiendo la imagen manualmente a sus redes, solo que ahora la genera el sistema en vez de armarla ella en un editor de fotos.

## 7. Migración y lanzamiento

- Migración SQL crea `horarios_disponibles` con sus políticas RLS (sección 3.1). No inserta ninguna fila — la tabla queda vacía a propósito.
- No hay script de "poblar con el horario fijo anterior" — se decidió explícitamente no hacerlo (ver sección 2).
- Antes de publicar, Amalia necesita cargar manualmente al menos algunos días de septiembre con horas (usando el panel nuevo) para que el sitio no aparezca 100% cerrado el día del lanzamiento — esto es un paso operativo suyo, no de código, pero vale la pena recordárselo explícitamente al entregar.

## 8. Fuera de alcance

- Publicación automática a redes sociales (ver sección 6).
- Reglas de negocio que limiten qué horas puede agregar Amalia (ej. horario mínimo de apertura/cierre) — total libertad, sin validación.
- Cambios al flujo de creación de reserva de la clienta (`booking.js` formulario, adicionales, WhatsApp) — no se tocan, solo cambia de dónde sale la lista de horas disponibles.
- Cambios al sistema de expiración de reservas sin comprobante (`expireBookings.js`) — no se toca.

## 9. Testing

- Funciones puras (`computeAvailableSlots`, `computeDaySlots` con la nueva firma) se prueban igual que hoy (verificación en navegador real vía `preview_eval`, ya que no hay Node.js disponible en este entorno — mismo método usado en todo el proyecto hasta ahora).
- Verificación manual en navegador real antes de mergear a producción: agregar horas a un día desde el panel admin, confirmar que aparecen en el calendario público; copiar horas a varios días; vaciar un día; generar y descargar la imagen para redes; confirmar pago desde la planilla nueva y verificar que el estado cambia también en el calendario admin.
- Pasar el checklist del agente `qa-tecnico` antes de dar por lista la entrega (según CLAUDE.md del proyecto), con foco en las políticas RLS nuevas de `horarios_disponibles` (que un usuario anónimo no pueda insertar/borrar horarios, solo leer).
