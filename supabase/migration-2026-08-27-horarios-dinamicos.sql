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
