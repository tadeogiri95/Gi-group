-- 267: Tema de colores por persona (28/12, cambio 16 del plan de
-- integración; reglas en app/lib/theme.js → conTemaPersonal; /api/mi-tema).
--
-- CONTEXTO: los colores los elige la empresa (theme_preset y colores en la
-- tabla empresa). Ahora cada persona puede elegir uno de los temas de Gypi
-- para verlo solo ella (por ejemplo Oscuro en el celular de la planta). Si no
-- elige, sigue con el de la empresa. El color de la marca no cambia.
--
-- Esta migración:
--   1. empleados.tema: el tema elegido (clave de THEME_PRESETS) o vacío.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, Mi cuenta
-- avisa al elegir). Es idempotente y va en un solo bloque (do $mig$ ... $mig$)
-- por el editor SQL de Supabase.
do $mig$
begin
  alter table public.empleados add column if not exists tema text;
  alter table public.empleados drop constraint if exists empleados_tema_largo;
  alter table public.empleados add constraint empleados_tema_largo check (tema is null or char_length(tema) between 1 and 30);
end
$mig$;

-- Que PostgREST vea la columna nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name, data_type from information_schema.columns
--    where table_name = 'empleados' and column_name = 'tema';  -- 1 fila, text
