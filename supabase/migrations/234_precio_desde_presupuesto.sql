-- 234: el precio confirmado en un presupuesto queda en el historial del
-- artículo (🧮 Presupuestero, parte 2; pedido de Tadeo, 10/12).
--
-- CONTEXTO: al presupuestar, el precio de un artículo se puede cambiar. Si
-- quien presupuesta lo confirma, ese precio pasa a ser el más reciente del
-- artículo (lo ven Stock, la ficha, el costo de las OT nuevas y el próximo
-- presupuesto). Se guarda en precios_articulos con origen 'presupuesto' y el
-- código del presupuesto como comprobante. La OT que tome ese precio lo deja
-- fijo en precios_fijos_ot con el mismo origen.
--
-- Esta migración solo amplía la regla de los orígenes en las dos tablas. No
-- toca datos. Es idempotente y va en un solo bloque (do $mig$ ... $mig$).
-- Se puede correr antes o después de unir el PR: sin ella, "Confirmar precio"
-- avisa que falta y lo demás anda igual.

do $mig$
declare
  c record;
begin
  -- Saca la regla vieja del origen (sea cual sea su nombre) y pone la nueva
  for c in
    select conrelid::regclass::text as tabla, conname
    from pg_constraint
    where contype = 'c'
      and conrelid in ('public.precios_articulos'::regclass, 'public.precios_fijos_ot'::regclass)
      and pg_get_constraintdef(oid) ilike '%origen%'
  loop
    execute format('alter table %s drop constraint %I', c.tabla, c.conname);
  end loop;
  alter table public.precios_articulos
    add constraint precios_articulos_origen_check check (origen in ('mrp', 'factura', 'presupuesto'));
  alter table public.precios_fijos_ot
    add constraint precios_fijos_ot_origen_check check (origen in ('mrp', 'oc', 'factura', 'presupuesto'));
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--   where conname in ('precios_articulos_origen_check', 'precios_fijos_ot_origen_check');  -- 2 filas con 'presupuesto'
