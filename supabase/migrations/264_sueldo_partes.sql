-- 264: ligar a la liquidación los pagos de sueldo que entraron por otro lado
-- (27/12, cambio 3 del plan de integración).
--
-- CONTEXTO: un sueldo pagado desde Mi caja ("Pago de sueldos"), con una
-- transferencia del extracto o con un asiento baja Sueldos A Pagar en el libro,
-- pero no dice de qué empleado es: Finanzas → Sueldos lo seguía mostrando "a
-- pagar". Ahora el Dueño lo liga desde la bandeja "Pagos a empleados sin
-- ligar" y el movimiento guarda a quién pagó: [{ liq, emp, importe }] (puede
-- ser a varios). El movimiento no cambia de origen: el extracto lo sigue
-- reconociendo como suyo.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, la
-- bandeja avisa que falta esta migración y todo lo demás anda como antes. Es
-- idempotente. Va en un solo bloque (do $mig$ ... $mig$) por el editor SQL de
-- Supabase.

do $mig$
begin
  alter table public.fin_operaciones add column if not exists sueldo_partes jsonb;
  create index if not exists fin_operaciones_sueldo_partes
    on public.fin_operaciones (empresa_id) where sueldo_partes is not null;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.columns
--    where table_name = 'fin_operaciones' and column_name = 'sueldo_partes';   -- 1 fila
--   select indexname from pg_indexes where indexname = 'fin_operaciones_sueldo_partes';   -- 1 fila
