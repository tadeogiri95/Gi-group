-- 259 — R2 (auditoría 24/12): reglas de acceso repetidas e índices duplicados.
-- El control de rendimiento de Supabase marca:
-- * 42 reglas repetidas (multiple_permissive_policies): 14 tablas viejas tienen,
--   además de la regla "tenant_isolation_auth_<tabla>" (todo, para authenticated,
--   misma empresa), otras 3 viejas "empresa_isolation_insert/select/update" para
--   public que piden exactamente lo mismo. Postgres evalúa las dos en cada fila.
--   anon no tiene permisos en esas tablas y service_role saltea las reglas, así que
--   las viejas no agregan nada: se borran y nadie gana ni pierde acceso.
-- * 2 índices idénticos: proyectos (uq_proyectos_emp_ot = la restricción
--   uq_proyectos) y solicitudes (idx_solicitudes_empleado = idx_solicitudes_legajo,
--   los dos sobre legajo). Se borra la copia; cada escritura deja de mantener dos.
-- * Las 2 reglas que todavía leen el usuario fila por fila (auth_rls_initplan):
--   el canal en vivo (realtime) y avance_piezas_resumen, que se reescriben igual
--   pero con (select ...).
do $mig$
declare
  t text;
begin
  foreach t in array array['divisiones', 'empleados', 'etapas', 'fichadas', 'notas_calendario',
    'notificaciones', 'pagos', 'proyectos', 'push_tokens', 'registro_actividades', 'reglas_bot',
    'reportes_obra', 'solicitudes', 'suscripciones']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists empresa_isolation_insert on public.%I', t);
      execute format('drop policy if exists empresa_isolation_select on public.%I', t);
      execute format('drop policy if exists empresa_isolation_update on public.%I', t);
    end if;
  end loop;

  drop index if exists public.uq_proyectos_emp_ot;
  drop index if exists public.idx_solicitudes_empleado;

  if to_regclass('public.avance_piezas_resumen') is not null then
    alter policy tenant_isolation_auth_avance_piezas_resumen on public.avance_piezas_resumen
      using (empresa_id = (((select current_setting('request.jwt.claims', true))::json ->> 'eid'))::uuid);
  end if;

  if to_regclass('realtime.messages') is not null
     and exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages'
                 and policyname = 'gypi_empresa_escucha_su_canal') then
    alter policy gypi_empresa_escucha_su_canal on realtime.messages
      using (
        realtime.messages.extension = 'broadcast'
        and (select realtime.topic()) = 'empresa_' || ((select auth.jwt()) ->> 'eid')
      );
  end if;
end
$mig$;
