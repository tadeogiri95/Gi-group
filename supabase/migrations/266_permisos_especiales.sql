-- 266: Permisos especiales por persona (28/12, cambio 13 del plan de
-- integración; reglas en app/lib/permisosEspeciales.js).
--
-- CONTEXTO: el perfil de cada nivel del puesto (265) marca algunas cosas como
-- "Permiso": solo las puede hacer quien tenga ese permiso tildado. Los
-- tildes son por persona y los da el titular de la cuenta en Más →
-- Configuración → Accesos. Se guardan en accesos_personas (181), que solo usa
-- el servidor con la service key.
--
-- Esta migración:
--   1. accesos_personas.permisos: la lista de permisos tildados (ids del
--      perfil: costos, finanzas_ver, sueldos, mi_caja…), vacía por defecto.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, la
-- pantalla avisa al guardar un tilde). Es idempotente y va en un solo bloque
-- (do $mig$ ... $mig$) por el editor SQL de Supabase.
do $mig$
begin
  alter table public.accesos_personas add column if not exists permisos text[] not null default '{}';
  alter table public.accesos_personas drop constraint if exists accesos_personas_permisos_max;
  alter table public.accesos_personas add constraint accesos_personas_permisos_max check (cardinality(permisos) <= 30);
end
$mig$;

-- Que PostgREST vea la columna nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name, data_type from information_schema.columns
--    where table_name = 'accesos_personas' and column_name = 'permisos';  -- 1 fila, ARRAY
