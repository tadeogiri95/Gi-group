-- 222: el lustrador como lugar de Logística (Tadeo, 29/11; lustrado tercerizado, parte 3)
--
-- CONTEXTO: las partes lustradas de algunas OT van a un lustrador de afuera
-- (uno solo) y vuelven (migración 221). Para armar los viajes de ida y vuelta
-- en Logística, el lustrador se carga en Lugares y obras con el tipo nuevo
-- "Lustrador". Una parada en el lustrador lleva las OT que se llevan o se
-- traen, y al cumplirla el chofer, la OT queda "Salió al lustrador" o
-- "Volvió" sola.
--
-- Esta migración solo agrega 'lustrador' a los tipos de lugar permitidos.
--
-- ORDEN: correr ANTES de unir el PR (sin esto, guardar un lugar de tipo
-- Lustrador da error; el resto anda igual). Es idempotente. Va en un solo
-- bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  alter table public.logistica_lugares drop constraint if exists logistica_lugares_tipo_check;
  alter table public.logistica_lugares add constraint logistica_lugares_tipo_check
    check (tipo in ('planta', 'deposito', 'proveedor', 'cliente', 'lustrador', 'otro'));
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'logistica_lugares_tipo_check';
--   -- debe nombrar 'lustrador'
