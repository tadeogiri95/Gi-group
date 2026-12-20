-- 247: 🎓 Inducción por puesto (sugerencia H1 del manual de gerencia, 20/12;
-- app/lib/induccion.js, /api/induccion)
--
-- CONTEXTO: no había un circuito de inducción: cada persona nueva aprendía
-- mirando. Ahora cada nuevo tiene un checklist según su puesto (operario,
-- chofer, instalador, diseño, mantenimiento, caja u oficina), con lo que tiene
-- que aprender en Gypi y la sección del manual del empleado. El jefe tilda lo
-- que ya sabe y lo firma en la primera semana.
--
-- Esta migración:
--   1. induccion_empleado: una fila por persona con su plantilla, los pasos
--      hechos ({ paso: { at, por } }) y la firma del jefe.
--   2. RLS: misma regla por empresa que el resto; la app escribe solo por
--      /api/induccion (Dueño y Administración).
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, Equipo →
-- Inducción avisa que falta la migración). Es idempotente y va en un solo
-- bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.induccion_empleado (
    empresa_id          uuid not null references public.empresa(id) on delete cascade,
    empleado_id         uuid not null references public.empleados(id) on delete cascade,
    plantilla           text not null check (plantilla in ('operario', 'chofer', 'instalador', 'diseno', 'mantenimiento', 'caja', 'oficina')),
    pasos               jsonb not null default '{}'::jsonb,
    firmada_por_nombre  text check (firmada_por_nombre is null or char_length(firmada_por_nombre) <= 120),
    firmada_at          timestamptz,
    updated_at          timestamptz not null default now(),
    primary key (empresa_id, empleado_id)
  );

  alter table public.induccion_empleado enable row level security;
  drop policy if exists tenant_isolation_auth_induccion_empleado on public.induccion_empleado;
  create policy tenant_isolation_auth_induccion_empleado on public.induccion_empleado for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  grant select, insert, update, delete on public.induccion_empleado to authenticated;
  grant select, insert, update, delete on public.induccion_empleado to service_role;
end
$mig$;

-- Que PostgREST vea la tabla nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relrowsecurity from pg_class where relname = 'induccion_empleado';  -- t
