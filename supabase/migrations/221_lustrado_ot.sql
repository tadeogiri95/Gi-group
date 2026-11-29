-- 221: lustrado tercerizado de una OT (Tadeo, 29/11; app/lib/lustradoOt.js)
--
-- CONTEXTO: algunas OT llevan partes lustradas que se mandan a un lustrador
-- de afuera (uno solo). La OT queda esperando que vuelvan para poder
-- entregarse o instalarse. Según la OT, el lustrado va antes o después del
-- armado; si va antes, se arma igual lo que no va al lustrador.
--
-- Esta migración crea lustrados_ot: un renglón por cada tanda que va al
-- lustrador, con cuándo (antes o después del armado), qué se lustra, los días
-- que suele tardar, cuándo salió y cuándo volvió (y quién lo marcó). Una OT
-- tiene una sola tanda sin volver a la vez; si después hace falta mandar otra,
-- se agrega otro renglón. "Ya no lleva lustrado" la anula (no se borra).
--
-- ORDEN: correr ANTES de unir el PR (sin la tabla, el lustrado no se puede
-- guardar; el resto anda igual). Es idempotente. Va en un solo bloque
-- (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.lustrados_ot (
    id              bigserial primary key,
    empresa_id      uuid not null references public.empresa(id) on delete cascade,
    ot              text not null check (char_length(ot) between 1 and 40),
    momento         text not null check (momento in ('antes_armado', 'despues_armado')),
    que             text check (que is null or char_length(que) <= 300),
    dias_previstos  integer not null default 7 check (dias_previstos between 1 and 90),
    enviado_at      timestamptz,
    enviado_nombre  text check (enviado_nombre is null or char_length(enviado_nombre) <= 120),
    vuelto_at       timestamptz,
    vuelto_nombre   text check (vuelto_nombre is null or char_length(vuelto_nombre) <= 120),
    anulado_at      timestamptz,
    anulado_nombre  text check (anulado_nombre is null or char_length(anulado_nombre) <= 120),
    creado_por      uuid references public.empleados(id) on delete set null,
    creado_nombre   text check (creado_nombre is null or char_length(creado_nombre) <= 120),
    created_at      timestamptz not null default now(),
    check (vuelto_at is null or (enviado_at is not null and vuelto_at >= enviado_at)),
    check (anulado_at is null or enviado_at is null)
  );
  create index if not exists idx_lustrados_ot_empresa_ot on public.lustrados_ot (empresa_id, ot, created_at);
  -- Una sola tanda sin volver por OT
  create unique index if not exists uq_lustrados_ot_abierto on public.lustrados_ot (empresa_id, ot)
    where vuelto_at is null and anulado_at is null;

  alter table public.lustrados_ot enable row level security;
  drop policy if exists tenant_isolation_auth_lustrados_ot on public.lustrados_ot;
  create policy tenant_isolation_auth_lustrados_ot on public.lustrados_ot for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  grant select, insert, update on public.lustrados_ot to authenticated;
  grant usage, select on sequence public.lustrados_ot_id_seq to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relname, relrowsecurity from pg_class where relname = 'lustrados_ot';  -- t
