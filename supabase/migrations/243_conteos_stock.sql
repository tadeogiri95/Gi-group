-- 243: 🔢 Contar stock (plan de control de inventario del 15/12, parte 2;
-- app/lib/conteoStock.js, /api/stock/conteo)
--
-- CONTEXTO: en Gypi nunca se cargó un conteo físico (0 ajustes) y hay 60
-- artículos en negativo. Ahora cualquiera de la empresa escanea un artículo,
-- cuenta lo que hay en el estante y lo anota; Gypi compara con lo que tenía y,
-- si no coincide, carga solo el ajuste (movimientos_stock tipo 'ajuste', que
-- la planilla MRP trae como cualquier otro movimiento).
--
-- Esta migración:
--   1. conteos_stock: un renglón por cada vez que se contó un artículo, con
--      lo contado, lo que tenía Gypi, la diferencia, el ajuste que se cargó
--      (si hubo) y quién contó. Aunque coincida queda anotado: sirve para
--      saber qué tan exacto es el inventario.
--   2. RLS: misma regla por empresa que movimientos_stock (107); la app
--      escribe solo por /api/stock/conteo.
--
-- ORDEN: correrla ANTES de unir el PR que la usa. Es idempotente y va en un
-- solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.conteos_stock (
    id               bigserial primary key,
    empresa_id       uuid not null references public.empresa(id) on delete cascade,
    sku              text not null check (char_length(sku) between 1 and 60),
    nombre           text check (nombre is null or char_length(nombre) <= 200),
    unidad           text check (unidad is null or char_length(unidad) <= 20),
    -- Lo que había en el estante
    contado          numeric(14, 3) not null check (contado >= 0 and contado < 10000000000),
    -- Lo que tenía Gypi al contar (planilla + lo cargado después)
    sistema          numeric(14, 3) not null,
    -- contado − sistema (lo que se ajustó)
    diferencia       numeric(14, 3) not null,
    movimiento_id    bigint references public.movimientos_stock(id) on delete set null,
    notas            text check (notas is null or char_length(notas) <= 300),
    empleado_id      uuid references public.empleados(id) on delete set null,
    empleado_nombre  text check (empleado_nombre is null or char_length(empleado_nombre) <= 120),
    fecha            date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
    created_at       timestamptz not null default now()
  );
  create index if not exists conteos_stock_empresa_fecha on public.conteos_stock (empresa_id, created_at desc);
  create index if not exists conteos_stock_empresa_sku on public.conteos_stock (empresa_id, sku, created_at desc);

  alter table public.conteos_stock enable row level security;
  drop policy if exists tenant_isolation_auth_conteos_stock on public.conteos_stock;
  create policy tenant_isolation_auth_conteos_stock on public.conteos_stock for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  -- Un conteo no se borra ni se cambia: si estuvo mal, se cuenta de nuevo
  grant select, insert on public.conteos_stock to authenticated;
  grant usage, select on sequence public.conteos_stock_id_seq to authenticated;
  grant select, insert on public.conteos_stock to service_role;
  grant usage, select on sequence public.conteos_stock_id_seq to service_role;
end
$mig$;

-- Que PostgREST vea la tabla nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relrowsecurity from pg_class where relname = 'conteos_stock';  -- t
