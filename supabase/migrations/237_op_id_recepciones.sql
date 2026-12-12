-- 237: recibir una orden de compra se graba una sola vez aunque llegue dos
-- veces (D1, auditoría 12/12).
--
-- CONTEXTO: si se toca "Registrar lo que llegó", la señal se corta antes de
-- que llegue la respuesta y se toca de nuevo, el servidor recibía dos veces lo
-- mismo: dos recepciones, el stock con el doble y la OC con más recibido.
-- Ahora la pantalla manda un número de operación (op_id) que no cambia en los
-- reintentos; si ya hay una recepción de esa OC con ese número, la función
-- devuelve la que estaba (ya: true) y no graba nada.
--
-- Esta migración:
--   1. recepciones_compra.op_id + índice único por empresa (solo los que lo tienen).
--   2. compras_recibir (la de la 152) igual, más el chequeo del número. Las
--      recepciones viejas y las que llegan sin número se graban como siempre.
--
-- ORDEN: se puede correr antes o después de unir el PR. Sin correrla, Gypi
-- graba como antes (sin la protección). Es idempotente: se puede correr más
-- de una vez. Necesita la 152.

alter table public.recepciones_compra add column if not exists op_id text;
create unique index if not exists recepciones_compra_op_id
  on public.recepciones_compra (empresa_id, op_id) where op_id is not null;

create or replace function public.compras_recibir(
  p_empresa    uuid,
  p_orden      bigint,
  p_recepcion  jsonb,  -- { remito, foto_url, notas, empleado_id, empleado_nombre, op_id? }
  p_lineas     jsonb   -- [{ item_id, cantidad, ingreso: null | { sku, nombre, unidad, division, ot, proveedor, comprobante, precio_unitario, notas, empleado_id, legajo, empleado_nombre } }]
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_oc        ordenes_compra;
  v_rec       recepciones_compra;
  v_linea     jsonb;
  v_cantidad  numeric;
  v_mov       bigint;
  v_factor    numeric;
  v_ingresos  integer := 0;
  v_op        text := nullif(p_recepcion->>'op_id', '');
begin
  perform pg_advisory_xact_lock(hashtextextended('compras_oc:' || p_orden::text, 0));

  -- 237: la misma recepción que llega dos veces (se cortó la señal y se tocó
  -- de nuevo) no se graba otra vez: devuelve la que ya estaba
  if v_op is not null then
    select * into v_rec from recepciones_compra
     where empresa_id = p_empresa and orden_id = p_orden and op_id = v_op
     limit 1;
    if found then
      return jsonb_build_object('ok', true, 'ya', true, 'recepcion', to_jsonb(v_rec),
                                'estado', compras_estado_orden(p_empresa, p_orden), 'ingresos', 0);
    end if;
  end if;

  select * into v_oc from ordenes_compra where id = p_orden and empresa_id = p_empresa;
  if not found then
    return jsonb_build_object('ok', false, 'tipo', 'sin_orden');
  end if;
  if v_oc.estado not in ('borrador', 'enviada', 'recibida_parcial') then
    return jsonb_build_object('ok', false, 'tipo', 'estado', 'estado', v_oc.estado);
  end if;
  if v_oc.estado = 'borrador' and v_oc.proveedor_id is null then
    return jsonb_build_object('ok', false, 'tipo', 'a_cotizar');
  end if;
  if exists (select 1 from jsonb_array_elements(p_lineas) l
              where not exists (select 1 from ordenes_compra_items i
                                 where i.id = (l->>'item_id')::bigint and i.orden_id = p_orden and i.empresa_id = p_empresa)) then
    return jsonb_build_object('ok', false, 'tipo', 'renglon');
  end if;

  insert into recepciones_compra (empresa_id, orden_id, remito, foto_url, notas, empleado_id, empleado_nombre, op_id)
  values (p_empresa, p_orden, p_recepcion->>'remito', p_recepcion->>'foto_url', p_recepcion->>'notas',
          nullif(p_recepcion->>'empleado_id', '')::uuid, p_recepcion->>'empleado_nombre', v_op)
  returning * into v_rec;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_cantidad := (v_linea->>'cantidad')::numeric;
    v_mov := null;
    -- Lo recibido está en la unidad de compra; al stock entra en la del artículo (152)
    select coalesce(nullif(factor, 0), 1) into v_factor
      from ordenes_compra_items where id = (v_linea->>'item_id')::bigint and empresa_id = p_empresa;
    -- Ingreso de stock solo para los renglones que son artículos de la planilla
    if jsonb_typeof(v_linea->'ingreso') = 'object' then
      insert into movimientos_stock (empresa_id, tipo, sku, nombre, unidad, division, cantidad, ot, proveedor,
                                     comprobante, precio_unitario, notas, empleado_id, legajo, empleado_nombre)
      select p_empresa, 'ingreso', r.sku, r.nombre, r.unidad, r.division, round(v_cantidad * v_factor, 3), r.ot, r.proveedor,
             r.comprobante, r.precio_unitario, r.notas, r.empleado_id, r.legajo, r.empleado_nombre
        from jsonb_populate_record(null::movimientos_stock, v_linea->'ingreso') r
      returning id into v_mov;
      v_ingresos := v_ingresos + 1;
    end if;

    insert into recepciones_compra_items (empresa_id, recepcion_id, item_id, cantidad, movimiento_id)
    values (p_empresa, v_rec.id, (v_linea->>'item_id')::bigint, v_cantidad, v_mov);

    -- Suma sobre lo que ya está guardado (no sobre lo que leyó la pantalla)
    update ordenes_compra_items
       set cantidad_recibida = cantidad_recibida + v_cantidad
     where id = (v_linea->>'item_id')::bigint and empresa_id = p_empresa;
  end loop;

  return jsonb_build_object('ok', true, 'recepcion', to_jsonb(v_rec),
                            'estado', compras_estado_orden(p_empresa, p_orden), 'ingresos', v_ingresos);
end;
$$;

-- Mismos permisos que en 130 y 152: solo el servidor
revoke all on function public.compras_recibir(uuid, bigint, jsonb, jsonb) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.compras_recibir(uuid, bigint, jsonb, jsonb) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.compras_recibir(uuid, bigint, jsonb, jsonb) to service_role;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select column_name from information_schema.columns
--    where table_name = 'recepciones_compra' and column_name = 'op_id';   -- 1 fila
--   select indexname from pg_indexes where indexname = 'recepciones_compra_op_id';   -- 1 fila
--   select prosrc like '%op_id%' from pg_proc where proname = 'compras_recibir';   -- true
