-- 240: toda función con permisos especiales (SECURITY DEFINER) de la base
-- tiene su search_path fijo (S2, auditoría 12/12).
--
-- CONTEXTO: una función SECURITY DEFINER corre con los permisos de su dueño.
-- Si no fija dónde busca las tablas (search_path), alguien que pudiera crear
-- objetos en otro esquema podría hacer que use los suyos. La migración 066
-- ya lo fijó en todas las que había; la auditoría marcó cuatro
-- (empresa_publica, refresh_scores_empleados, rpc_health_score_empresas,
-- rpc_email_engagement) por si la 066 no llegó a correr o alguna se volvió a
-- crear sin él. Esto repite el arreglo SOLO en las que lo tengan suelto.
--
-- Riesgo hoy: bajo (anon y authenticated no pueden ejecutarlas). Es la
-- recomendación de Supabase ("Function Search Path Mutable").
--
-- ANTES DE CORRER, podés ver si hace falta (solo lectura):
--   select p.oid::regprocedure as funcion
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.prosecdef
--      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
-- Si no devuelve filas, ya está todo bien y no hace falta correrla.
--
-- ORDEN: no depende del PR. Es idempotente.

do $mig$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public, extensions, pg_temp', f.firma);
    raise notice 'search_path fijado: %', f.firma;
  end loop;
end
$mig$;
