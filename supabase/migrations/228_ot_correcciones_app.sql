-- 228: correcciones de OT hechas en Gypi que la planilla no pisa
-- (Tadeo, 06/12: "Gypi recuerda tu corrección"; app/lib/otCorregida.js)
--
-- CONTEXTO: la OT viene del Plan de trabajo y la sincronización la vuelve a
-- escribir cada mañana. Si en Gypi se corrige un dato (cliente, obra, fecha de
-- entrega, cantidad, si está terminada…), queda anotado acá:
--   correcciones_app = { campo: { valor, planilla, at, por } }
-- y la sincronización lo respeta mientras la planilla no cambie ese dato
-- (como la SEMANA, migración 144). "Volver a la planilla" lo borra.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin la columna, la
-- corrección se guarda igual pero la planilla la vuelve a pisar, y Gypi
-- avisa). Es idempotente. Va en un solo bloque por el editor SQL de Supabase.

do $mig$
begin
  alter table public.proyectos add column if not exists correcciones_app jsonb;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
-- Debería devolver una fila:
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'proyectos'
--     and column_name = 'correcciones_app';
