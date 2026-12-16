-- 244: 📏 Unidad de compra de cada artículo (plan de control de inventario
-- del 15/12, parte 8; app/lib/unidadesCompra.js, /api/stock/unidades)
--
-- CONTEXTO: hay artículos que se compran en una unidad y se consumen en otra
-- (perfiles por tira de 6 MT, tornillos en cajas de 50 PZ). Si el ingreso se
-- carga en tiras en un artículo que va en metros, el stock queda corto y al
-- retirar da negativo. Gypi ya saca la tira del nombre ("... 6MT"); esta
-- tabla guarda la que pone la oficina para los demás (cajas, rollos) o para
-- corregir la del nombre.
--
-- Esta migración:
--   1. unidades_compra: un renglón por artículo con la unidad de compra y
--      cuántas unidades del stock trae cada una (factor 1 = se compra en la
--      misma unidad, apaga la que Gypi saca del nombre).
--   2. RLS: misma regla por empresa que movimientos_stock (107); la app
--      escribe solo por /api/stock/unidades (Dueño y Administración).
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, Gypi usa
-- solo la del nombre y avisa al querer guardar otra). Es idempotente y va en
-- un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.unidades_compra (
    empresa_id       uuid not null references public.empresa(id) on delete cascade,
    sku              text not null check (char_length(sku) between 1 and 60),
    -- La unidad en que se compra: tira, caja, rollo…
    unidad           text not null check (char_length(unidad) between 1 and 20),
    -- Cuántas unidades del stock trae cada una (1 = la misma unidad)
    factor           numeric(14, 4) not null check (factor > 0 and factor <= 1000000),
    empleado_nombre  text check (empleado_nombre is null or char_length(empleado_nombre) <= 120),
    updated_at       timestamptz not null default now(),
    primary key (empresa_id, sku)
  );

  alter table public.unidades_compra enable row level security;
  drop policy if exists tenant_isolation_auth_unidades_compra on public.unidades_compra;
  create policy tenant_isolation_auth_unidades_compra on public.unidades_compra for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  grant select, insert, update, delete on public.unidades_compra to authenticated;
  grant select, insert, update, delete on public.unidades_compra to service_role;
end
$mig$;

-- Que PostgREST vea la tabla nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relrowsecurity from pg_class where relname = 'unidades_compra';  -- t
