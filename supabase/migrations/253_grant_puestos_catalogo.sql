-- 253: permiso para guardar el puesto del catálogo en la ficha (arreglo, 21/12)
--
-- CONTEXTO: la 219 dejó que la app cambie las columnas de empleados que
-- existían ese día (salvo claves, PIN y códigos). Las que se sumaron después
-- no quedaron con permiso: puesto_id (250), puesto_2_id y puesto_3_id (252).
-- Por eso, al elegir el puesto en Equipo → ✏ Editar, la ficha no se guarda
-- (permission denied). Pasó lo mismo con puesto_planta_2/_3 (arreglado en la 241).
--
-- Esta migración vuelve a dar permiso de cambio a todas las columnas de
-- empleados, con las mismas excepciones que la 219 (así también quedan las
-- que se sumen más adelante si se vuelve a correr). Es idempotente y va en
-- un solo bloque (do $mig$ ... $mig$).

do $mig$
declare
  columnas text;
begin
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

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.column_privileges
--   where table_name = 'empleados' and grantee = 'authenticated' and privilege_type = 'UPDATE'
--     and column_name in ('puesto_id', 'puesto_2_id', 'puesto_3_id');  -- 3 filas
