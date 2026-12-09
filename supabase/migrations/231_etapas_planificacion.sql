-- 231: etapas de producción configurables (pedido de Tadeo, 09/12; parte 1 de 6)
--
-- CONTEXTO: las etapas que compiten por horas en Planificación, Gantt,
-- Balanceo, Panel de control y Trello estaban fijas en el código (Corte,
-- Canteado, Mecanizado y Armado). Ahora cada etapa de Configuración → Etapas
-- dice si se planifica y cómo: con qué se calculan sus horas (paneles, placas,
-- metros de canto, mecanizados, gabinetes o un tiempo por OT), cuánto tarda
-- por unidad y cuántas máquinas o personas tiene.
--
-- Esta migración:
--   1. etapas.plan (jsonb): cómo se planifica la etapa. Vacío = no se
--      planifica. Mientras ninguna etapa lo tenga, Gypi sigue con las 4 de
--      siempre y los Parámetros de planificación.
--   2. Afloja los controles que solo aceptaban corte/canteado/mecanizado/
--      armado en el plan (plan_produccion_items), las horas por OT (horas_ot),
--      los ajustes de tiempo (ajustes_tiempo_ot), los avisos de fin de proceso
--      (avisos_fin_proceso) y el puesto del operario (empleados.puesto_planta):
--      ahora aceptan también las etapas nuevas ("e" + código, ej. e7). Lo ya
--      guardado no cambia.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, la
-- pantalla avisa que falta la 231 al tildar "Se planifica". Es idempotente.
-- Va en un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
declare
  r record;
  t text;
begin
  -- 1. Cómo se planifica cada etapa
  alter table public.etapas add column if not exists plan jsonb;
  alter table public.etapas drop constraint if exists etapas_plan_check;
  alter table public.etapas add constraint etapas_plan_check
    check (plan is null or (jsonb_typeof(plan) = 'object' and length(plan::text) <= 2000));

  -- 2. Sacar los controles viejos (los que nombran 'canteado') de cada tabla que exista
  for r in
    select c.conname, c.conrelid::regclass::text as tabla
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid in (
         select to_regclass(x) from unnest(array[
           'public.plan_produccion_items', 'public.horas_ot', 'public.ajustes_tiempo_ot',
           'public.avisos_fin_proceso', 'public.empleados']) as x
       )
       and pg_get_constraintdef(c.oid) ilike '%canteado%'
  loop
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
  end loop;

  -- Controles nuevos: un identificador corto en minúsculas (corte, armado, e7, total…)
  foreach t in array array['plan_produccion_items', 'horas_ot', 'ajustes_tiempo_ot', 'avisos_fin_proceso'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I drop constraint if exists %I', t, t || '_etapa_id_check');
      execute format($f$alter table public.%I add constraint %I check (etapa ~ '^[a-z][a-z0-9_]{0,39}$')$f$, t, t || '_etapa_id_check');
    end if;
  end loop;

  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'empleados' and column_name = 'puesto_planta') then
    alter table public.empleados drop constraint if exists empleados_puesto_planta_id_check;
    alter table public.empleados add constraint empleados_puesto_planta_id_check
      check (puesto_planta is null or puesto_planta ~ '^[a-z][a-z0-9_]{0,39}$');
  end if;
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.columns
--    where table_name = 'etapas' and column_name = 'plan';   -- 1 fila
--   select conname from pg_constraint where conname like '%_etapa_id_check';   -- hasta 4 filas
