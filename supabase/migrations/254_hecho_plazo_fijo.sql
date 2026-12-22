-- 254: cada paso de un plazo fijo se guarda una sola vez (T1, auditoría del 22/12).
--
-- CONTEXTO: un plazo fijo puede entrar a Finanzas por el libro, por el extracto
-- del banco, por la planilla de plazos fijos o desde una orden de pago. Gypi
-- los unía comparando importe y fecha, y cada caso que se escapaba de esas
-- reglas quedaba cargado dos veces (descuadre de caja o interés doble).
-- Ahora cada paso tiene una marca única en la columna hecho:
--   pf<certificado>:c   constitución
--   pf<certificado>:r   vencimiento (devolución del capital)
--   pf<certificado>:i   interés
--   pf<certificado>:ij  interés que el banco devolvió junto con el capital
-- y la base no deja guardar dos operaciones vivas con la misma marca.
--
-- Lo que ya está cargado recibe su marca: lo del registro de plazos fijos por
-- su origen_id, y lo del libro, el extracto o una carga a mano por el número
-- de "Operacion" que trae el texto y la cuenta del plazo fijo (al debe =
-- constitución, al haber = vencimiento). Revisado el 22/12: en la base hay 110
-- y ninguno repetido. Si apareciera uno repetido, se marca solo el primero y
-- el aviso lo dice (no se borra ni se anula nada).
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin la columna, Gypi
-- graba como antes (sin la protección de la base). Es idempotente. Va en un
-- solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
declare
  sin_marca integer;
begin
  alter table public.fin_operaciones add column if not exists hecho text;

  with pf as (
    select empresa_id, cuenta from public.fin_tesoreria where tipo = 'plazo_fijo'
  ),
  candidatas as (
    select o.id, o.empresa_id,
      case
        when o.origen = 'plazo_fijo' and o.origen_id ~ '^pf[0-9]+:(c|r|i|ij)$' then o.origen_id
        when o.origen <> 'plazo_fijo'
          and coalesce(o.tipo, '') !~* 'rendimientos'
          and coalesce(o.descripcion, '') !~* 'inter[eé]s'
          and coalesce(o.descripcion, '') ~* 'plazo ?fijo'
          and substring(o.descripcion from '(?i)operaci[oó]n:? ?([0-9]{6,})') is not null then
          case
            when exists (select 1 from pf where pf.empresa_id = o.empresa_id and pf.cuenta = o.cuenta_debe)
             and not exists (select 1 from pf where pf.empresa_id = o.empresa_id and pf.cuenta = o.cuenta_haber)
              then 'pf' || substring(o.descripcion from '(?i)operaci[oó]n:? ?([0-9]{6,})') || ':c'
            when exists (select 1 from pf where pf.empresa_id = o.empresa_id and pf.cuenta = o.cuenta_haber)
             and not exists (select 1 from pf where pf.empresa_id = o.empresa_id and pf.cuenta = o.cuenta_debe)
              then 'pf' || substring(o.descripcion from '(?i)operaci[oó]n:? ?([0-9]{6,})') || ':r'
          end
      end as hecho
    from public.fin_operaciones o
    where o.anulada_at is null and o.hecho is null
  ),
  primeras as (
    select c.id, c.hecho,
      row_number() over (partition by c.empresa_id, c.hecho order by c.id) as n,
      exists (
        select 1 from public.fin_operaciones x
        where x.empresa_id = c.empresa_id and x.hecho = c.hecho and x.anulada_at is null
      ) as ya_estaba
    from candidatas c
    where c.hecho is not null
  )
  update public.fin_operaciones o
     set hecho = p.hecho
    from primeras p
   where o.id = p.id and p.n = 1 and not p.ya_estaba;

  create unique index if not exists fin_operaciones_hecho
    on public.fin_operaciones (empresa_id, hecho)
    where hecho is not null and anulada_at is null;

  select count(*) into sin_marca
    from (
      select empresa_id, origen_id from public.fin_operaciones
       where anulada_at is null and hecho is null and origen = 'plazo_fijo' and origen_id ~ '^pf[0-9]+:(c|r|i|ij)$'
    ) x;
  if sin_marca > 0 then
    raise notice '254: % operaciones del registro de plazos fijos quedaron sin marca porque su paso ya estaba cargado (revisar repetidos en Plazos fijos).', sin_marca;
  end if;
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.columns
--    where table_name = 'fin_operaciones' and column_name = 'hecho';   -- 1 fila
--   select indexname from pg_indexes where indexname = 'fin_operaciones_hecho';   -- 1 fila
--   select count(*) from fin_operaciones where hecho is not null;   -- 110 o más
