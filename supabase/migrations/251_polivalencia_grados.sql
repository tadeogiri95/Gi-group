-- 251: 🧩 Polivalencia con grados (parte 3 de puestos de trabajo, pedido de
-- Tadeo, 21/12; app/lib/polivalencia.js, /api/polivalencia, Equipo → matriz)
--
-- CONTEXTO: la matriz de polivalencia solo decía 1°, 2° y 3° puesto de la
-- planta. Ahora dice qué tan bien sabe cada persona cada puesto del catálogo
-- (de cualquier área), con la escala de 4 grados que aprobó Tadeo:
--   0 no lo hace · 1 en formación · 2 lo hace solo · 3 lo domina y enseña.
-- Cada evaluación guarda cuándo y quién la hizo (se avisa al año).
--
-- Esta migración:
--   1. polivalencia: una fila por persona y puesto con su grado (sin fila = 0).
--   2. puestos_trabajo.meta_polivalencia: cuántas personas con grado 2 o más
--      debería tener el puesto (vacío = 2).
--   3. RLS: misma regla por empresa que el resto; la app escribe solo por
--      /api/polivalencia (Dueño y Administración).
--
-- ORDEN: correr DESPUÉS de la 249 y la 250. Se puede correr antes o después de
-- unir el PR (sin ella, sigue la matriz de antes). Idempotente, un solo bloque.

do $mig$
begin
  create table if not exists public.polivalencia (
    empresa_id    uuid not null references public.empresa(id) on delete cascade,
    empleado_id   uuid not null references public.empleados(id) on delete cascade,
    puesto_id     uuid not null references public.puestos_trabajo(id) on delete cascade,
    grado         smallint not null check (grado between 0 and 3),
    evaluado_at   timestamptz not null default now(),
    evaluado_por  text check (evaluado_por is null or char_length(evaluado_por) <= 120),
    primary key (empresa_id, empleado_id, puesto_id)
  );
  create index if not exists polivalencia_puesto_idx on public.polivalencia (empresa_id, puesto_id);

  alter table public.puestos_trabajo add column if not exists meta_polivalencia integer
    check (meta_polivalencia is null or meta_polivalencia between 0 and 99);

  alter table public.polivalencia enable row level security;
  drop policy if exists tenant_isolation_auth_polivalencia on public.polivalencia;
  create policy tenant_isolation_auth_polivalencia on public.polivalencia for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  grant select, insert, update, delete on public.polivalencia to authenticated;
  grant select, insert, update, delete on public.polivalencia to service_role;
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relrowsecurity from pg_class where relname = 'polivalencia';  -- t
