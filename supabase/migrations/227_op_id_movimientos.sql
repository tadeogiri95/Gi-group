-- 227: un retiro, una placa cortada o una tanda de movimientos se graba una
-- sola vez aunque llegue dos veces (B3, auditoría 04/12).
--
-- CONTEXTO: si el celular manda el retiro, la señal se corta antes de que
-- llegue la respuesta y el operario toca de nuevo, el servidor recibía dos
-- veces lo mismo y lo grababa dos veces (stock y MRP con el doble). Ahora el
-- celular manda un número de operación (op_id) que no cambia en los
-- reintentos; si ya hay un movimiento con ese número, no se graba otro.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, Gypi
-- graba como antes (sin la protección). Es idempotente. Va en un solo bloque
-- (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  alter table public.movimientos_stock add column if not exists op_id text;
  create unique index if not exists movimientos_stock_op_id
    on public.movimientos_stock (empresa_id, op_id) where op_id is not null;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.columns
--    where table_name = 'movimientos_stock' and column_name = 'op_id';   -- 1 fila
--   select indexname from pg_indexes where indexname = 'movimientos_stock_op_id';   -- 1 fila
