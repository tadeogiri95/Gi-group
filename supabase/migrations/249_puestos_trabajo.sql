-- 249: 🪪 Puestos de trabajo por área y nivel (pedido de Tadeo, 21/12;
-- app/lib/puestosTrabajo.js, /api/puestos, Más → Configuración → Puestos)
--
-- CONTEXTO: el área de cada persona era una lista fija de 4 opciones en el
-- código, no había niveles (solo el rol, que es un permiso) y solo la planta
-- tenía puestos (las etapas). Ahora cada empresa arma su catálogo: áreas,
-- niveles y puestos con su ficha (misión, tareas, requisitos, a quién reporta,
-- etapa o máquina en Producción). Es la parte 1: todavía no cambia la ficha
-- de las personas ni la planificación.
--
-- Esta migración:
--   1. areas_trabajo: nombre, ícono, color, orden, responsable y activa.
--   2. niveles_puesto: nombre, orden (1 = el más bajo) y rol de Gypi sugerido.
--   3. puestos_trabajo: la ficha de cada puesto, con su área, nivel, a qué
--      puesto reporta, etapa (código de Configuración → Etapas) y máquina.
--   4. RLS: misma regla por empresa que el resto; la app escribe solo por
--      /api/puestos (quien puede configurar).
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, la pantalla
-- avisa que falta la migración). Es idempotente y va en un solo bloque
-- (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
declare
  t text;
begin
  create table if not exists public.areas_trabajo (
    id              uuid primary key default gen_random_uuid(),
    empresa_id      uuid not null references public.empresa(id) on delete cascade,
    nombre          text not null check (char_length(nombre) between 1 and 80),
    icono           text check (icono is null or char_length(icono) <= 16),
    color           text check (color is null or char_length(color) <= 40),
    descripcion     text check (descripcion is null or char_length(descripcion) <= 300),
    orden           integer not null default 0,
    responsable_id  uuid references public.empleados(id) on delete set null,
    activa          boolean not null default true,
    created_at      timestamptz not null default now()
  );
  create index if not exists areas_trabajo_empresa_idx on public.areas_trabajo (empresa_id, orden);

  create table if not exists public.niveles_puesto (
    id              uuid primary key default gen_random_uuid(),
    empresa_id      uuid not null references public.empresa(id) on delete cascade,
    nombre          text not null check (char_length(nombre) between 1 and 80),
    descripcion     text check (descripcion is null or char_length(descripcion) <= 300),
    orden           integer not null default 0,
    rol_sugerido    text check (rol_sugerido is null or rol_sugerido in ('operativo', 'administrativo', 'supervisor', 'gerencial')),
    activo          boolean not null default true,
    created_at      timestamptz not null default now()
  );
  create index if not exists niveles_puesto_empresa_idx on public.niveles_puesto (empresa_id, orden);

  create table if not exists public.puestos_trabajo (
    id              uuid primary key default gen_random_uuid(),
    empresa_id      uuid not null references public.empresa(id) on delete cascade,
    nombre          text not null check (char_length(nombre) between 1 and 100),
    area_id         uuid references public.areas_trabajo(id) on delete set null,
    nivel_id        uuid references public.niveles_puesto(id) on delete set null,
    reporta_a       uuid references public.puestos_trabajo(id) on delete set null,
    mision          text check (mision is null or char_length(mision) <= 500),
    tareas          jsonb not null default '[]'::jsonb,
    requisitos      jsonb not null default '[]'::jsonb,
    competencias    jsonb not null default '[]'::jsonb,
    seguridad       jsonb not null default '[]'::jsonb,
    induccion       jsonb not null default '[]'::jsonb,
    dotacion        integer check (dotacion is null or dotacion between 0 and 999),
    etapa_codigo    text check (etapa_codigo is null or char_length(etapa_codigo) <= 40),
    maquina_id      bigint references public.maquinas(id) on delete set null,
    orden           integer not null default 0,
    activo          boolean not null default true,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
  );
  create index if not exists puestos_trabajo_empresa_idx on public.puestos_trabajo (empresa_id, area_id);

  foreach t in array array['areas_trabajo', 'niveles_puesto', 'puestos_trabajo'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation_auth_%s on public.%I', t, t);
    execute format($p$create policy tenant_isolation_auth_%s on public.%I for all to authenticated
      using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
      with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)$p$, t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$mig$;

-- Que PostgREST vea las tablas nuevas sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relname, relrowsecurity from pg_class
--   where relname in ('areas_trabajo', 'niveles_puesto', 'puestos_trabajo');  -- las 3 con t
