-- 219: Llave maestra fuera de Empleados (S5, auditoría 28/11, última tanda).
--
-- CONTEXTO: con RLS_RUTAS=on las rutas que pasan { sesion } a sbHelpers van a
-- la base con el pase de cada usuario y la base misma separa por empresa.
-- En esta tanda pasan al pase el alta, la edición y la baja de empleados
-- (/api/empleados), la carga por CSV y las tarjetas por email. La tabla ya
-- tenía su policy por empresa y permisos para leer y cambiar (089).
--
-- Esta migración:
--   1. Deja dar de alta empleados, solo a Dueño y Administración (policy
--      restrictiva: se suma a la de la empresa, no la reemplaza).
--   2. Cuida las claves: con el pase de un usuario ya no se pueden cambiar
--      la contraseña, el PIN, sus intentos y bloqueo, los códigos de
--      activación y de recuperación, el enlace con Google, ni la empresa.
--      Eso lo siguen haciendo solo las rutas del servidor (login, PIN,
--      activación, recuperar contraseña), con la llave del servidor.
--      Todas las demás columnas se pueden cambiar como hasta ahora.
-- Sin delete: un empleado se da de baja, no se borra.
--
-- ORDEN: correr ANTES de unir el PR de S5 Empleados. Sin esta migración,
-- con RLS_RUTAS=on, dar de alta un empleado daría error de permisos. Es
-- idempotente. Va en un solo bloque (do $mig$ ... $mig$) por el editor SQL
-- de Supabase.

do $mig$
declare
  columnas text;
begin
  -- ─── 1. alta: solo Dueño y Administración ─────────────────────────────
  grant insert on public.empleados to authenticated;
  drop policy if exists empleados_alta_gestion on public.empleados;
  create policy empleados_alta_gestion on public.empleados as restrictive for insert to authenticated
    with check ((current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo'));

  -- ─── 2. cambios: todo menos claves, PIN y códigos ───────────────────────
  revoke update on public.empleados from authenticated;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into columnas
    from information_schema.columns
   where table_schema = 'public' and table_name = 'empleados'
     and column_name not in (
       'id', 'empresa_id', 'password', 'password_reset_jti', 'activacion_codigo_hash', 'activacion_expira',
       'pin_hash', 'pin_intentos', 'pin_bloqueado_hasta', 'google_id'
     );
  execute format('grant update (%s) on public.empleados to authenticated', columnas);
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select policyname, permissive, cmd from pg_policies where tablename = 'empleados' order by 1;
--   -- empleados_alta_gestion (RESTRICTIVE, INSERT) y la de la empresa
--   select column_name from information_schema.column_privileges
--    where grantee = 'authenticated' and table_name = 'empleados' and privilege_type = 'UPDATE'
--      and column_name in ('password', 'pin_hash');
--   -- 0 filas
