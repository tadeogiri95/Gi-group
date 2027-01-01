-- 269: límite a la foto diaria del stock (auditoría 01/01/2027, cambio 8)
--
-- CONTEXTO: la 196 saca todas las noches una foto del stock de cada artículo
-- (stock_fotos) para ver el inventario valorizado de un día pasado. Son unas
-- 2.900 filas por noche: al 01/01 ya eran 129 mil (21 MB) en 45 días y al
-- año serían más de un millón.
--
-- QUÉ HACE: guarda la foto de cada día de los últimos 90 días. De antes de
-- eso deja solo la del domingo y la del último día de cada mes (la del
-- cierre). Para un día viejo sin foto, Gypi ya usa la foto siguiente y
-- deshace los movimientos del medio (inventarioServidor.js), así que el
-- inventario de cualquier día se sigue viendo.
--
-- PARTE 1 crea la función que borra las fotos que sobran (no borra nada de
-- los últimos 90 días).
-- PARTE 2 la programa los lunes a las 00:15 de Argentina (03:15 UTC) con
-- pg_cron, después de la foto del domingo.
--
-- Es idempotente. La parte 1 va en un solo bloque (do $mig$ ... $mig$) por el
-- editor SQL de Supabase. Se puede unir el PR antes o después de correrla:
-- la app no cambia.

-- ─── PARTE 1 ────────────────────────────────────────────────────────────────
do $mig$
begin
  create or replace function public.gypi_podar_fotos_stock(p_dias integer default 90) returns integer
  language plpgsql security definer set search_path = public as $fn$
  declare
    hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
    n integer;
  begin
    -- Nunca menos de 90 días con todas las fotos
    delete from public.stock_fotos f
     where f.fecha < hoy - greatest(coalesce(p_dias, 90), 90)
       and extract(isodow from f.fecha) <> 7
       and f.fecha <> (date_trunc('month', f.fecha) + interval '1 month - 1 day')::date;
    get diagnostics n = row_count;
    return n;
  end
  $fn$;
  revoke all on function public.gypi_podar_fotos_stock(integer) from public, anon, authenticated;
  grant execute on function public.gypi_podar_fotos_stock(integer) to service_role;
end
$mig$;

-- ─── PARTE 2 ────────────────────────────────────────────────────────────────
create extension if not exists pg_cron;

select cron.unschedule(jobid) from cron.job where jobname = 'gypi-podar-fotos-stock';
select cron.schedule('gypi-podar-fotos-stock', '15 3 * * 1', $cron$ select public.gypi_podar_fotos_stock(); $cron$);

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select jobname, schedule from cron.job where jobname = 'gypi-podar-fotos-stock';  -- 15 3 * * 1
--   select count(distinct fecha), count(*) from public.stock_fotos;                  -- deja de crecer sin tope después de 90 días
