-- 216: Llave maestra fuera de Stock y Compras (S5, auditoría 28/11, primera
-- tanda de la serie).
--
-- CONTEXTO: con RLS_RUTAS=on (prendido desde el 13/10) las rutas que pasan
-- { sesion } a sbHelpers van a la base con el pase de cada usuario (rol
-- authenticated + claims eid y rol) y la base misma no deja ver ni tocar
-- filas de otra empresa. Compras, movimientos, artículos y canto ya iban así;
-- el ingreso por foto del remito (/api/stock/remitos) y las facturas sueltas
-- (/api/facturas-sueltas) todavía usaban la llave maestra (service_role).
--
-- Esta migración da los permisos justos para que esas dos rutas trabajen con
-- el pase del usuario:
--   1. remitos_stock: cualquiera de la empresa carga un remito o un ticket de
--      Mi caja; confirmar o descartar lo controla la ruta. Sin delete (un
--      remito se descarta, no se borra).
--   2. facturas_sueltas y sus renglones: solo Dueño y Administración (como la
--      ruta), ahora también para guardar, asociar, descartar y anular.
--   3. asociaciones_articulos (lo que Gypi recuerda de cada proveedor): la
--      leen todos los de la empresa (el remito por foto reconoce los
--      artículos para cualquiera que lo cargue); la guardan Dueño y
--      Administración.
-- Las demás tablas que tocan esas rutas (artículos, proveedores, órdenes de
-- compra, movimientos, recepciones, precios, empleados) ya tenían su policy.
--
-- ORDEN: correr ANTES de unir el PR de S5. Sin esta migración, con
-- RLS_RUTAS=on, Remitos por foto y Facturas sueltas darían error de permisos.
-- Es idempotente. Va en un solo bloque (do $mig$ ... $mig$) por el editor
-- SQL de Supabase.

do $mig$
begin
  -- ─── 1. remitos_stock: la empresa entera ────────────────────────────────
  drop policy if exists tenant_isolation_auth_remitos_stock on public.remitos_stock;
  create policy tenant_isolation_auth_remitos_stock on public.remitos_stock for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  grant select, insert, update on public.remitos_stock to authenticated;
  grant usage, select on sequence public.remitos_stock_id_seq to authenticated;

  -- ─── 2. facturas sueltas: Dueño y Administración ─────────────────────────
  drop policy if exists facturas_sueltas_gestion on public.facturas_sueltas;
  create policy facturas_sueltas_gestion on public.facturas_sueltas for all to authenticated
    using (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    )
    with check (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  drop policy if exists facturas_sueltas_renglones_gestion on public.facturas_sueltas_renglones;
  create policy facturas_sueltas_renglones_gestion on public.facturas_sueltas_renglones for all to authenticated
    using (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    )
    with check (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  -- Sin delete: una factura se anula, no se borra
  grant select, insert, update on public.facturas_sueltas, public.facturas_sueltas_renglones to authenticated;
  grant usage, select on sequence public.facturas_sueltas_id_seq, public.facturas_sueltas_renglones_id_seq to authenticated;

  -- ─── 3. asociaciones_articulos: leen todos, guarda la oficina ────────────
  drop policy if exists asociaciones_articulos_gestion on public.asociaciones_articulos;
  drop policy if exists asociaciones_articulos_leer on public.asociaciones_articulos;
  create policy asociaciones_articulos_leer on public.asociaciones_articulos for select to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  drop policy if exists asociaciones_articulos_guardar on public.asociaciones_articulos;
  create policy asociaciones_articulos_guardar on public.asociaciones_articulos for insert to authenticated
    with check (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  drop policy if exists asociaciones_articulos_cambiar on public.asociaciones_articulos;
  create policy asociaciones_articulos_cambiar on public.asociaciones_articulos for update to authenticated
    using (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    )
    with check (
      empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
      and (current_setting('request.jwt.claims', true)::json->>'rol') in ('gerencial', 'administrativo')
    );
  grant select, insert, update on public.asociaciones_articulos to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select tablename, policyname, cmd from pg_policies
--    where tablename in ('remitos_stock', 'facturas_sueltas', 'facturas_sueltas_renglones', 'asociaciones_articulos')
--    order by 1, 2;
--   -- 6 filas: asociaciones (cambiar, guardar, leer), facturas (2) y remitos (1)
