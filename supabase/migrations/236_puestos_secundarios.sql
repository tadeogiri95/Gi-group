-- 236: puesto secundario y terciario de cada operario (pedido de Tadeo, 10/12)
--
-- CONTEXTO: además de su puesto en la planta (empleados.puesto_planta,
-- migración 140), cada operario puede tener un 2° y un 3° puesto. Si en su
-- máquina sobra gente (por ejemplo 2 CNC y 3 operarios de CNC), uno pasa a su
-- puesto secundario y, si ahí tampoco hace falta, al terciario. Lo usan
-- Planificación, Gantt, Trello y Balanceo. Se elige en Gestión de personal →
-- editar. Vacío = no tiene.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella la ficha no
-- muestra los puestos nuevos y todo sigue como antes). Es idempotente. Va en
-- un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  alter table public.empleados add column if not exists puesto_planta_2 text;
  alter table public.empleados add column if not exists puesto_planta_3 text;
  alter table public.empleados drop constraint if exists empleados_puesto_planta_2_check;
  alter table public.empleados add constraint empleados_puesto_planta_2_check
    check (puesto_planta_2 is null or puesto_planta_2 ~ '^[a-z][a-z0-9_]{0,39}$');
  alter table public.empleados drop constraint if exists empleados_puesto_planta_3_check;
  alter table public.empleados add constraint empleados_puesto_planta_3_check
    check (puesto_planta_3 is null or puesto_planta_3 ~ '^[a-z][a-z0-9_]{0,39}$');
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
-- Debería devolver dos filas:
--   select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'empleados' and column_name in ('puesto_planta_2', 'puesto_planta_3');
