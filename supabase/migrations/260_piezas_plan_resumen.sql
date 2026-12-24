-- 260: las piezas para planificar se guardan ya sumadas (R3, auditoría del 24/12).
--
-- CONTEXTO: Planificación (③ Carga), el Gantt, Balanceo y el informe de
-- producción leían TODAS las piezas de la empresa (unas 89.000, de todas las
-- OT, también las cerradas) de a 1.000 por vez para contar, por OT, cuántos
-- paneles pasan por cada etapa, cuántos van a un módulo, cuántos llevan canto
-- y cuántos módulos distintos hay. Según las estadísticas de la base fueron
-- ~380.000 lecturas y más de 2 horas de trabajo: lo más pesado de Gypi.
--
-- AHORA: la tabla piezas_plan_resumen guarda una fila por empresa, OT, juego
-- de etapas y "va a módulo sí/no", con la cantidad de piezas (n), las que
-- llevan canto (n_lados), las que tienen el dato de canto (con_lados) y los
-- módulos distintos de la OT (modulos, repetido en cada fila de esa OT).
-- Son ~3.000 filas. Cada vez que se cargan, cambian o borran piezas, la base
-- vuelve a sumar SOLO las OT tocadas (igual que la 255 con el avance).
-- Gypi lee esta tabla; si no está, sigue leyendo las piezas como antes.
--
-- ORDEN: se puede correr cuando quieras. Es idempotente: si se corre de
-- nuevo, vuelve a sumar todo desde cero. Un solo bloque (do $mig$ ... $mig$).

do $mig$
begin
  create table if not exists public.piezas_plan_resumen (
    empresa_id uuid    not null,
    ot         text    not null,
    etapas_k   text    not null,   -- etapas de la pieza sin repetir, en orden de texto, separadas por coma
    en_modulo  boolean not null,
    n          integer not null default 0,
    n_lados    integer not null default 0,
    con_lados  integer not null default 0,
    modulos    integer not null default 0,
    primary key (empresa_id, ot, etapas_k, en_modulo)
  );

  alter table public.piezas_plan_resumen enable row level security;
  drop policy if exists tenant_isolation_auth_piezas_plan_resumen on public.piezas_plan_resumen;
  create policy tenant_isolation_auth_piezas_plan_resumen on public.piezas_plan_resumen
    for select to authenticated
    using (empresa_id = (((select current_setting('request.jwt.claims', true))::json ->> 'eid'))::uuid);
  revoke all on table public.piezas_plan_resumen from public, anon, authenticated;
  grant select on table public.piezas_plan_resumen to authenticated;
  grant all on table public.piezas_plan_resumen to service_role;

  create or replace function public.piezas_plan_recalcular(p_empresa uuid, p_ots text[])
  returns void
  language plpgsql
  security definer
  set search_path = public, pg_temp
  as $f$
  declare
    lista text[];
    o text;
  begin
    if p_empresa is null then return; end if;
    select coalesce(array_agg(distinct x order by x), '{}') into lista
      from unnest(coalesce(p_ots, '{}')) as x where x is not null;
    if cardinality(lista) = 0 then return; end if;
    foreach o in array lista loop
      perform pg_advisory_xact_lock(hashtextextended('piezas_plan:' || p_empresa::text || ':' || o, 0));
    end loop;

    with base as (
      select p.empresa_id, p.ot,
             coalesce((select string_agg(x, ',' order by x collate "C")
                         from (select distinct e::text as x from unnest(p.etapas) as e where e is not null) d), '') as etapas_k,
             coalesce(btrim(p.modulo), '') <> '' as en_modulo,
             nullif(lower(btrim(p.modulo)), '') as mod_k,
             p.lados
        from public.piezas_ot p
       where p.empresa_id = p_empresa and p.ot = any(lista)
    ),
    mods as (
      select ot, count(distinct mod_k)::integer as modulos from base group by ot
    ),
    calc as (
      select b.empresa_id, b.ot, b.etapas_k, b.en_modulo,
             count(*)::integer as n,
             count(*) filter (where b.lados > 0)::integer as n_lados,
             count(b.lados)::integer as con_lados,
             max(m.modulos) as modulos
        from base b join mods m on m.ot = b.ot
       group by b.empresa_id, b.ot, b.etapas_k, b.en_modulo
    ),
    guardadas as (
      insert into public.piezas_plan_resumen as r (empresa_id, ot, etapas_k, en_modulo, n, n_lados, con_lados, modulos)
      select empresa_id, ot, etapas_k, en_modulo, n, n_lados, con_lados, modulos from calc
      on conflict (empresa_id, ot, etapas_k, en_modulo) do update
        set n = excluded.n, n_lados = excluded.n_lados, con_lados = excluded.con_lados, modulos = excluded.modulos
      returning r.ot
    )
    delete from public.piezas_plan_resumen r
     where r.empresa_id = p_empresa and r.ot = any(lista)
       and not exists (select 1 from calc c where c.ot = r.ot and c.etapas_k = r.etapas_k and c.en_modulo = r.en_modulo);
  end
  $f$;

  create or replace function public.trg_piezas_plan()
  returns trigger
  language plpgsql
  security definer
  set search_path = public, pg_temp
  as $f$
  declare
    r record;
  begin
    if tg_op = 'INSERT' then
      for r in select empresa_id, array_agg(distinct ot) as ots from nuevas group by empresa_id loop
        perform public.piezas_plan_recalcular(r.empresa_id, r.ots);
      end loop;
    elsif tg_op = 'DELETE' then
      for r in select empresa_id, array_agg(distinct ot) as ots from viejas group by empresa_id loop
        perform public.piezas_plan_recalcular(r.empresa_id, r.ots);
      end loop;
    else
      for r in
        select empresa_id, array_agg(distinct ot) as ots
          from (select empresa_id, ot from nuevas union select empresa_id, ot from viejas) t
         group by empresa_id
      loop
        perform public.piezas_plan_recalcular(r.empresa_id, r.ots);
      end loop;
    end if;
    return null;
  end
  $f$;

  revoke all on function public.piezas_plan_recalcular(uuid, text[]) from public, anon, authenticated;
  revoke all on function public.trg_piezas_plan() from public, anon, authenticated;

  drop trigger if exists piezas_plan_ins on public.piezas_ot;
  drop trigger if exists piezas_plan_upd on public.piezas_ot;
  drop trigger if exists piezas_plan_del on public.piezas_ot;
  create trigger piezas_plan_ins after insert on public.piezas_ot
    referencing new table as nuevas for each statement execute function public.trg_piezas_plan();
  create trigger piezas_plan_upd after update on public.piezas_ot
    referencing old table as viejas new table as nuevas for each statement execute function public.trg_piezas_plan();
  create trigger piezas_plan_del after delete on public.piezas_ot
    referencing old table as viejas for each statement execute function public.trg_piezas_plan();

  -- Suma todo una vez, desde cero.
  delete from public.piezas_plan_resumen;
  perform public.piezas_plan_recalcular(x.empresa_id, x.ots)
     from (select empresa_id, array_agg(distinct ot) as ots from public.piezas_ot group by empresa_id) x;
end
$mig$;
