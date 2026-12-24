-- 255: el avance de piezas por etapa se guarda ya sumado (E2, auditoría del 24/12).
--
-- CONTEXTO: la vista v_avance_piezas (migración 118) contaba, cada vez que
-- alguien la pedía, las ~89.000 piezas de todas las OT con cada una de sus
-- etapas. El Gantt, el Trello, el Panel, el Tablero y los informes la piden
-- unas 40.000 veces; tardaba 0,35 s en promedio y hasta 8 s, y la base cortó
-- 12 lecturas por tiempo ("canceling statement due to statement timeout").
--
-- AHORA: la tabla avance_piezas_resumen guarda una fila por empresa, OT y
-- etapa con lo mismo que daba la vista (total, pasaron, primer y último paso).
-- Cada vez que se cargan, cambian o borran piezas (piezas_ot) o se escanea o
-- borra un paso (pasos_pieza), la base vuelve a sumar SOLO las OT tocadas.
-- La vista v_avance_piezas sigue existiendo con las mismas columnas y ahora
-- lee de la tabla: Gypi no cambia nada y todo lo que la usa anda igual.
--
-- ORDEN: se puede correr cuando quieras. Sin correrla, todo sigue como hoy
-- (más lento). Es idempotente: si se corre de nuevo, vuelve a sumar todo
-- desde cero. Va en un solo bloque (do $mig$ ... $mig$) por el editor SQL de
-- Supabase.

do $mig$
begin
  create table if not exists public.avance_piezas_resumen (
    empresa_id  uuid    not null,
    ot          text    not null,
    etapa       integer not null,
    total       integer not null default 0,
    pasaron     integer not null default 0,
    primer_paso timestamptz,
    ultimo_paso timestamptz,
    primary key (empresa_id, ot, etapa)
  );

  -- Cada empresa ve solo lo suyo (igual que piezas_ot y pasos_pieza). La
  -- escriben solo los disparadores de abajo: los usuarios solo leen.
  alter table public.avance_piezas_resumen enable row level security;
  drop policy if exists tenant_isolation_auth_avance_piezas_resumen on public.avance_piezas_resumen;
  create policy tenant_isolation_auth_avance_piezas_resumen on public.avance_piezas_resumen
    for select to authenticated
    using (empresa_id = (select ((current_setting('request.jwt.claims', true))::json ->> 'eid')::uuid));
  revoke all on table public.avance_piezas_resumen from public, anon, authenticated;
  grant select on table public.avance_piezas_resumen to authenticated;
  grant all on table public.avance_piezas_resumen to service_role;

  -- Vuelve a sumar las OT pedidas de una empresa. Un candado por OT (en orden)
  -- evita que dos escaneos a la vez de la misma OT se pisen.
  create or replace function public.avance_piezas_recalcular(p_empresa uuid, p_ots text[])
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
      perform pg_advisory_xact_lock(hashtextextended('avance_piezas:' || p_empresa::text || ':' || o, 0));
    end loop;

    with calc as (
      select p.empresa_id, p.ot, e.etapa,
             count(*)::integer as total,
             count(s.id)::integer as pasaron,
             min(s.created_at) as primer_paso,
             max(s.created_at) as ultimo_paso
        from public.piezas_ot p
        cross join lateral unnest(p.etapas) as e(etapa)
        left join public.pasos_pieza s on s.pieza_id = p.id and s.etapa = e.etapa
       where p.empresa_id = p_empresa and p.ot = any(lista)
       group by p.empresa_id, p.ot, e.etapa
    ),
    guardadas as (
      insert into public.avance_piezas_resumen as r (empresa_id, ot, etapa, total, pasaron, primer_paso, ultimo_paso)
      select empresa_id, ot, etapa, total, pasaron, primer_paso, ultimo_paso from calc
      on conflict (empresa_id, ot, etapa) do update
        set total = excluded.total, pasaron = excluded.pasaron,
            primer_paso = excluded.primer_paso, ultimo_paso = excluded.ultimo_paso
      returning r.ot
    )
    delete from public.avance_piezas_resumen r
     where r.empresa_id = p_empresa and r.ot = any(lista)
       and not exists (select 1 from calc c where c.ot = r.ot and c.etapa = r.etapa);
  end
  $f$;

  -- Un disparador por tabla y por operación (la base no deja juntar las tres
  -- cuando se miran las filas tocadas). Suma una vez por sentencia, no por fila:
  -- cargar 2.000 piezas de una OT la suma una sola vez.
  create or replace function public.trg_avance_piezas()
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
        perform public.avance_piezas_recalcular(r.empresa_id, r.ots);
      end loop;
    elsif tg_op = 'DELETE' then
      for r in select empresa_id, array_agg(distinct ot) as ots from viejas group by empresa_id loop
        perform public.avance_piezas_recalcular(r.empresa_id, r.ots);
      end loop;
    else
      for r in
        select empresa_id, array_agg(distinct ot) as ots
          from (select empresa_id, ot from nuevas union select empresa_id, ot from viejas) t
         group by empresa_id
      loop
        perform public.avance_piezas_recalcular(r.empresa_id, r.ots);
      end loop;
    end if;
    return null;
  end
  $f$;

  revoke all on function public.avance_piezas_recalcular(uuid, text[]) from public, anon, authenticated;
  revoke all on function public.trg_avance_piezas() from public, anon, authenticated;

  drop trigger if exists avance_piezas_ins on public.piezas_ot;
  drop trigger if exists avance_piezas_upd on public.piezas_ot;
  drop trigger if exists avance_piezas_del on public.piezas_ot;
  create trigger avance_piezas_ins after insert on public.piezas_ot
    referencing new table as nuevas for each statement execute function public.trg_avance_piezas();
  create trigger avance_piezas_upd after update on public.piezas_ot
    referencing old table as viejas new table as nuevas for each statement execute function public.trg_avance_piezas();
  create trigger avance_piezas_del after delete on public.piezas_ot
    referencing old table as viejas for each statement execute function public.trg_avance_piezas();

  drop trigger if exists avance_piezas_ins on public.pasos_pieza;
  drop trigger if exists avance_piezas_upd on public.pasos_pieza;
  drop trigger if exists avance_piezas_del on public.pasos_pieza;
  create trigger avance_piezas_ins after insert on public.pasos_pieza
    referencing new table as nuevas for each statement execute function public.trg_avance_piezas();
  create trigger avance_piezas_upd after update on public.pasos_pieza
    referencing old table as viejas new table as nuevas for each statement execute function public.trg_avance_piezas();
  create trigger avance_piezas_del after delete on public.pasos_pieza
    referencing old table as viejas for each statement execute function public.trg_avance_piezas();

  -- Suma todo una vez, desde cero (lo mismo que contaba la vista).
  delete from public.avance_piezas_resumen;
  insert into public.avance_piezas_resumen (empresa_id, ot, etapa, total, pasaron, primer_paso, ultimo_paso)
  select p.empresa_id, p.ot, e.etapa,
         count(*)::integer, count(s.id)::integer, min(s.created_at), max(s.created_at)
    from public.piezas_ot p
    cross join lateral unnest(p.etapas) as e(etapa)
    left join public.pasos_pieza s on s.pieza_id = p.id and s.etapa = e.etapa
   group by p.empresa_id, p.ot, e.etapa;

  -- La vista de siempre, ahora leyendo lo ya sumado (mismas columnas y tipos).
  create or replace view public.v_avance_piezas with (security_invoker = true) as
    select empresa_id, ot, etapa, total, pasaron, primer_paso, ultimo_paso
      from public.avance_piezas_resumen;
end
$mig$;
