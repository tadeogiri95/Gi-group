-- 218: Llave maestra fuera de Configuración (S5, auditoría 28/11, tercera tanda).
--
-- CONTEXTO: con RLS_RUTAS=on las rutas que pasan { sesion } a sbHelpers van a
-- la base con el pase de cada usuario y la base misma separa por empresa.
-- En esta tanda pasa al pase /api/config-empresa (Configuración: datos de la
-- empresa, logo, divisiones, etapas, plantas, zonas y parámetros).
-- Empresa, config_sistema, geo_zonas y empleados ya tenían su policy y sus
-- permisos. Falta:
--   1. divisiones y etapas: la 050 las dejó solo para leer; ahora también
--      se crean y se cambian (la ruta ya controla que sea Dueño o
--      Administración). Sin delete: se dan de baja, no se borran.
--   2. plantas: la 084 la cerró a los usuarios. Lleva su policy por empresa
--      y permisos para leer, crear y cambiar (dar de baja es un cambio).
-- /api/data no cambia: sigue dejando solo leer divisiones y etapas.
--
-- ORDEN: correr ANTES de unir el PR de S5 Configuración. Sin esta migración,
-- con RLS_RUTAS=on, la lista de plantas saldría vacía y crear o cambiar
-- divisiones, etapas o plantas daría error de permisos. Es idempotente. Va en
-- un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  -- ─── 1. divisiones y etapas: crear y cambiar ─────────────────────────────
  grant select, insert, update on public.divisiones, public.etapas to authenticated;

  -- ─── 2. plantas: la empresa entera ───────────────────────────────────────
  drop policy if exists tenant_isolation_auth_plantas on public.plantas;
  create policy tenant_isolation_auth_plantas on public.plantas for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  grant select, insert, update on public.plantas to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select policyname, cmd from pg_policies where tablename = 'plantas';
--   -- 1 fila: tenant_isolation_auth_plantas (ALL)
--   select table_name, privilege_type from information_schema.role_table_grants
--    where grantee = 'authenticated' and table_name in ('divisiones', 'etapas', 'plantas') order by 1, 2;
