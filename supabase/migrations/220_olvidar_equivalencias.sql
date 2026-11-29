-- 220: Lo que Gypi recuerda de cada proveedor (O1, auditoría 28/11).
--
-- CONTEXTO: desde la 168 Gypi recuerda que un nombre o código de artículo de
-- un proveedor es uno de nuestros artículos (asociaciones_articulos) y lo
-- reconoce solo en facturas, listas y remitos por foto. Ahora se pueden ver
-- y corregir en Compras → Facturas y listas → 🧠 Lo que Gypi recuerda.
-- Ver, cambiar y agregar ya tenían permiso (216). Falta poder OLVIDAR una
-- equivalencia mal elegida: borrarla, solo Dueño y Administración.
--
-- ORDEN: correr ANTES de unir el PR de O1. Sin esta migración, con
-- RLS_RUTAS=on, "Olvidar" no borraría nada. Es idempotente. Va en un solo
-- bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  drop policy if exists asociaciones_articulos_olvidar on public.asociaciones_articulos;
  create policy asociaciones_articulos_olvidar on public.asociaciones_articulos for delete to authenticated
    using (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  grant delete on public.asociaciones_articulos to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select policyname, cmd from pg_policies where tablename = 'asociaciones_articulos' order by 1;
--   -- 4 filas: asociaciones_articulos_cambiar (UPDATE), _guardar (INSERT), _leer (SELECT), _olvidar (DELETE)
