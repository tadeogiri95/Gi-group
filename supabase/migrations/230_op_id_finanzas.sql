-- 230: un pago, un cobro o un gasto se graba una sola vez en Finanzas aunque
-- llegue dos veces (H1, plan de canales únicos del 07/12).
--
-- CONTEXTO: todas las cargas de Finanzas pasan ahora por un motor único
-- (app/lib/finanzasMotor.js). Si la pantalla manda la carga, se corta la señal
-- antes de que llegue la respuesta y se toca de nuevo, el servidor recibía dos
-- veces lo mismo y lo grababa dos veces. Ahora la pantalla manda un número de
-- operación (op_id) que no cambia en los reintentos; si ya hay una operación
-- con ese número, no se graba otra. Es lo mismo que la 227 hizo con el stock.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, Gypi
-- graba como antes (sin la protección). Es idempotente. Va en un solo bloque
-- (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  alter table public.fin_operaciones add column if not exists op_id text;
  create unique index if not exists fin_operaciones_op_id
    on public.fin_operaciones (empresa_id, op_id) where op_id is not null;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.columns
--    where table_name = 'fin_operaciones' and column_name = 'op_id';   -- 1 fila
--   select indexname from pg_indexes where indexname = 'fin_operaciones_op_id';   -- 1 fila
