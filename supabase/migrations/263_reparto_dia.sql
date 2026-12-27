-- 263: Reparto del día — quién va a cada obra y en qué vehículo (pedido de
-- Tadeo, 27/12)
--
-- CONTEXTO: todos los días, en la reunión de Buenos Días, se decide qué
-- instaladores van a cada obra y qué vehículo de la Flota llevan. En
-- Logística → Reparto del día cada vehículo es una tarjeta (la cuadrilla del
-- día): se le pasan las personas y las obras (sus OT). Arranca con el plan de
-- instalación confirmado o con lo de ayer, y en la reunión se corrige.
--
-- Esta migración:
--   1. reparto_cuadrillas: una fila por vehículo y día, con quién maneja,
--      quiénes van y qué OT atienden. vehiculo_id vacío = la cuadrilla que va
--      sin vehículo de la empresa (por su cuenta o ya está en la obra); hay
--      una sola por día.
--   2. RLS: misma regla por empresa que el resto; la app escribe solo por
--      /api/reparto (se reescribe el día entero al guardar).
--
-- ORDEN: correrla ANTES de unir el PR que la usa (necesita la 126 de Flota).
-- Es idempotente y va en un solo bloque (do $mig$ ... $mig$) por el editor
-- SQL de Supabase.
do $mig$
begin
  create table if not exists public.reparto_cuadrillas (
    id               bigserial primary key,
    empresa_id       uuid not null references public.empresa(id) on delete cascade,
    fecha            date not null,
    vehiculo_id      bigint references public.vehiculos(id) on delete set null,
    chofer_id        uuid references public.empleados(id) on delete set null,
    personas         uuid[] not null default '{}' check (cardinality(personas) <= 30),
    ots              text[] not null default '{}' check (cardinality(ots) <= 50),
    notas            text check (notas is null or char_length(notas) <= 300),
    orden            integer not null default 0 check (orden between 0 and 1000),
    guardado_por     uuid references public.empleados(id) on delete set null,
    guardado_nombre  text check (guardado_nombre is null or char_length(guardado_nombre) <= 120),
    created_at       timestamptz not null default now()
  );
  create index if not exists reparto_cuadrillas_fecha on public.reparto_cuadrillas (empresa_id, fecha desc);
  -- Un vehículo va una sola vez por día; y una sola cuadrilla "sin vehículo"
  create unique index if not exists reparto_cuadrillas_vehiculo_dia on public.reparto_cuadrillas (empresa_id, fecha, vehiculo_id) where vehiculo_id is not null;
  create unique index if not exists reparto_cuadrillas_sin_vehiculo_dia on public.reparto_cuadrillas (empresa_id, fecha) where vehiculo_id is null;

  alter table public.reparto_cuadrillas enable row level security;
  drop policy if exists tenant_isolation_auth_reparto_cuadrillas on public.reparto_cuadrillas;
  create policy tenant_isolation_auth_reparto_cuadrillas on public.reparto_cuadrillas for all to authenticated
    using (empresa_id = ((select current_setting('request.jwt.claims', true))::json->>'eid')::uuid)
    with check (empresa_id = ((select current_setting('request.jwt.claims', true))::json->>'eid')::uuid);
  -- Con delete: al guardar se reescribe el día entero
  grant select, insert, delete on public.reparto_cuadrillas to authenticated;
  grant usage, select on sequence public.reparto_cuadrillas_id_seq to authenticated;
end
$mig$;

-- Que PostgREST vea la tabla nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relname, relrowsecurity from pg_class where relname = 'reparto_cuadrillas';  -- t
--
-- ─── REVERTIR ───────────────────────────────────────────────────────────────
--   drop table if exists public.reparto_cuadrillas;
