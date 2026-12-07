-- Amalia decidió dejar de ofrecer el "spa de manos", tanto como servicio propio
-- ("Spa y arreglo de uñas") como adicional de otro servicio. No se borra la fila
-- de `services` porque reservas ya existentes (activas o históricas) tienen
-- `service_id` apuntando a ella — borrarla rompería esa referencia (o fallaría
-- por la foreign key). En su lugar se agrega una columna `activo` para poder
-- "apagar" servicios sin perder el historial, siguiendo el mismo patrón que ya
-- se usó con la tabla `bloqueos` al migrar a horarios dinámicos.

alter table services add column activo boolean not null default true;

update services set activo = false where nombre = 'Spa y arreglo de uñas';
