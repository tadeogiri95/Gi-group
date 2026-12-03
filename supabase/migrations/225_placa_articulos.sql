-- 225: Placas cortadas sin OT (pedido de Tadeo, 03/12)
--
-- CONTEXTO: el operario registra las placas que cortó sin elegir OT (quedan
-- "por asignar"). La oficina, en Materiales → Placas por asignar, las reparte
-- entre las OT según las piezas escaneadas en Corte. Para eso Gypi tiene que
-- saber qué placa del MRP es el material de cada pieza ("MDF 18 BLANCO").
-- Casi siempre lo deduce de las necesidades de la OT; cuando no puede, la
-- oficina la elige una vez y Gypi la recuerda.
--
-- Esta migración:
--   1. placa_articulos: la placa del MRP elegida para cada material de pieza
--      (material sin tildes y en mayúsculas). RLS por empresa.
--
-- Sin ella todo funciona igual, pero la placa elegida a mano no se recuerda.
-- Es idempotente y va en un solo bloque (do $mig$ ... $mig$) por el editor
-- SQL de Supabase.
do $mig$
begin
  create table if not exists public.placa_articulos (
    id          bigserial primary key,
    empresa_id  uuid not null references public.empresa(id) on delete cascade,
    material    text not null check (char_length(material) between 1 and 120),
    sku         text not null check (char_length(sku) between 1 and 60),
    updated_at  timestamptz not null default now(),
    unique (empresa_id, material)
  );

  alter table public.placa_articulos enable row level security;
  drop policy if exists tenant_isolation_auth_placa_articulos on public.placa_articulos;
  create policy tenant_isolation_auth_placa_articulos on public.placa_articulos for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  revoke all on public.placa_articulos from anon;
  grant select, insert, update, delete on public.placa_articulos to authenticated;
  grant usage, select on sequence public.placa_articulos_id_seq to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relrowsecurity from pg_class where relname = 'placa_articulos';  -- t
