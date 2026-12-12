-- 239: un viaje de Logística o una parada que se agrega se graba una sola vez
-- aunque llegue dos veces (D4, auditoría 12/12).
--
-- CONTEXTO: si el chofer toca "Salir" en su viaje (o la oficina "Guardar"),
-- la señal se corta antes de que llegue la respuesta y se toca de nuevo, el
-- servidor recibía dos veces lo mismo: dos viajes iguales, o la misma parada
-- dos veces. Ahora la pantalla manda un número de operación (op_id) que no
-- cambia en los reintentos; si ya hay un viaje o parada con ese número, no
-- se graba otro.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, Gypi
-- graba como antes (sin la protección). Es idempotente.

alter table public.logistica_viajes add column if not exists op_id text;
create unique index if not exists logistica_viajes_op_id
  on public.logistica_viajes (empresa_id, op_id) where op_id is not null;

alter table public.logistica_paradas add column if not exists op_id text;
create unique index if not exists logistica_paradas_op_id
  on public.logistica_paradas (empresa_id, op_id) where op_id is not null;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select table_name from information_schema.columns
--    where table_name in ('logistica_viajes', 'logistica_paradas') and column_name = 'op_id';   -- 2 filas
--   select indexname from pg_indexes where indexname in ('logistica_viajes_op_id', 'logistica_paradas_op_id');   -- 2 filas
