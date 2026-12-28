-- 265: Perfil base según el nivel del puesto (28/12, cambio 12 del plan de
-- integración; reglas en app/lib/perfilNivel.js).
--
-- CONTEXTO: cada nivel del puesto (Ayudante… Dirección, migración 249) trae
-- su perfil: qué puede hacer en Gypi ("si", "area", "permiso" o "no") para
-- cada cosa (ver OT, aprobar, cargar, Finanzas, sueldos, configurar…). Vacío
-- = la matriz base por el orden del nivel. Se edita en Más → Configuración →
-- Puestos de trabajo → Perfiles.
--
-- Esta migración:
--   1. niveles_puesto.perfil: jsonb (un objeto), vacío por defecto.
--   2. El permiso de la tabla ya es para todas sus columnas (249): no hace
--      falta grant nuevo.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, la
-- pestaña Perfiles muestra la base y avisa al guardar). Es idempotente y va
-- en un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.
do $mig$
begin
  alter table public.niveles_puesto add column if not exists perfil jsonb not null default '{}'::jsonb;
  alter table public.niveles_puesto drop constraint if exists niveles_puesto_perfil_objeto;
  alter table public.niveles_puesto add constraint niveles_puesto_perfil_objeto check (jsonb_typeof(perfil) = 'object');
end
$mig$;

-- Que PostgREST vea la columna nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name, data_type from information_schema.columns
--    where table_name = 'niveles_puesto' and column_name = 'perfil';  -- 1 fila, jsonb
