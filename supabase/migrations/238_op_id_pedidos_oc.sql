-- 238: un pedido de material o una orden de compra se graba una sola vez
-- aunque llegue dos veces (D2, auditoría 12/12).
--
-- CONTEXTO: si se toca "Pedir" o "Armar órdenes de compra", la señal se corta
-- antes de que llegue la respuesta y se toca de nuevo, el servidor recibía dos
-- veces lo mismo: dos pedidos iguales o dos OC para el mismo proveedor. Ahora
-- la pantalla manda un número de operación (op_id) que no cambia en los
-- reintentos; si ya hay un pedido u OC con ese número, no se graba otro.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, Gypi
-- graba como antes (sin la protección). Es idempotente.

alter table public.pedidos_compra add column if not exists op_id text;
create unique index if not exists pedidos_compra_op_id
  on public.pedidos_compra (empresa_id, op_id) where op_id is not null;

alter table public.ordenes_compra add column if not exists op_id text;
create unique index if not exists ordenes_compra_op_id
  on public.ordenes_compra (empresa_id, op_id) where op_id is not null;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select table_name from information_schema.columns
--    where table_name in ('pedidos_compra', 'ordenes_compra') and column_name = 'op_id';   -- 2 filas
--   select indexname from pg_indexes where indexname in ('pedidos_compra_op_id', 'ordenes_compra_op_id');   -- 2 filas
