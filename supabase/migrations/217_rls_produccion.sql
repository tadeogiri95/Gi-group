-- 217: Llave maestra fuera de Producción (S5, auditoría 28/11, segunda tanda).
--
-- CONTEXTO: con RLS_RUTAS=on las rutas que pasan { sesion } a sbHelpers van a
-- la base con el pase de cada usuario y la base misma separa por empresa.
-- En esta tanda pasan al pase el historial de una OT (salvo audit_log, que
-- sigue cerrado a los usuarios), el inicio de una tarea (empleado y zona
-- horaria) y las horas presupuestadas contra reales de una OT (/api/horas-ot).
-- Todas esas tablas ya tenían su policy y sus permisos de lectura; lo único
-- que falta es que Dueño y Administración puedan escribir las horas a mano
-- (horas_ot: la 166 la dejó solo para leer).
--
-- ORDEN: correr ANTES de unir el PR de S5 Producción. Sin esta migración,
-- con RLS_RUTAS=on, escribir una hora a mano en el costo de la OT daría error
-- de permisos. Es idempotente. Va en un solo bloque (do $mig$ ... $mig$) por
-- el editor SQL de Supabase.

do $mig$
begin
  drop policy if exists horas_ot_gestion_guardar on public.horas_ot;
  create policy horas_ot_gestion_guardar on public.horas_ot for insert to authenticated
    with check (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  drop policy if exists horas_ot_gestion_cambiar on public.horas_ot;
  create policy horas_ot_gestion_cambiar on public.horas_ot for update to authenticated
    using (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    )
    with check (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  -- Sin delete: volver al automático es poner el número en null
  grant select, insert, update on public.horas_ot to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select policyname, cmd from pg_policies where tablename = 'horas_ot' order by 1;
--   -- 3 filas: horas_ot_gestion_cambiar (UPDATE), horas_ot_gestion_guardar (INSERT), tenant_isolation_auth_horas_ot (SELECT)
