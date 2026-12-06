-- 229: el precio de la OT y los datos de los artículos corregidos en Gypi no
-- los pisa la planilla (Tadeo, 06/12; misma regla que la OT, migración 228,
-- app/lib/otCorregida.js)
--
--   precios_ot.correccion_app        { valor, planilla, at, por } del PRECIO
--   articulos_stock.correcciones_app { campo: { valor, planilla, at, por } }
--                                    (nombre, familia, tipo, unidad, marca, color)
-- La sincronización respeta lo de Gypi mientras la planilla no cambie ese
-- dato. "Volver a la planilla" lo borra.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin las columnas,
-- la corrección se guarda igual pero la planilla la vuelve a pisar, y Gypi
-- avisa). Es idempotente. Va en un solo bloque por el editor SQL de Supabase.

do $mig$
begin
  alter table public.precios_ot add column if not exists correccion_app jsonb;
  alter table public.articulos_stock add column if not exists correcciones_app jsonb;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
-- Debería devolver dos filas:
--   select table_name, column_name from information_schema.columns
--   where table_schema = 'public'
--     and ((table_name = 'precios_ot' and column_name = 'correccion_app')
--       or (table_name = 'articulos_stock' and column_name = 'correcciones_app'));
