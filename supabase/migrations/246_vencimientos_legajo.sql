-- 246: 📅 Vencimientos en el legajo (sugerencia H2 del manual de gerencia, 20/12;
-- app/lib/vencimientosLegajo.js, /api/documentos/vencimiento)
--
-- CONTEXTO: los documentos del empleado (058) se suben pero sin fecha de
-- vencimiento. Licencia de conducir, apto médico, ART, cursos o la entrega de
-- ropa y elementos de seguridad vencen, y nadie se entera hasta que pasa.
--
-- Esta migración:
--   1. tipos_documento_requerido.vence: el tipo de documento tiene
--      vencimiento (se tilda al crearlo o editarlo).
--   2. documentos_empleado.vence_el: la fecha en que vence ese documento.
--      La carga la oficina en Documentos → Cumplimiento.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella la pantalla
-- avisa que falta para tildar o cargar vencimientos y todo sigue como antes).
-- Es idempotente y va en un solo bloque (do $mig$ ... $mig$) por el editor
-- SQL de Supabase.

do $mig$
begin
  alter table public.tipos_documento_requerido add column if not exists vence boolean not null default false;
  alter table public.documentos_empleado add column if not exists vence_el date;
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
-- Debería devolver dos filas:
--   select table_name, column_name from information_schema.columns
--   where table_schema = 'public' and (
--     (table_name = 'tipos_documento_requerido' and column_name = 'vence') or
--     (table_name = 'documentos_empleado' and column_name = 'vence_el'));
