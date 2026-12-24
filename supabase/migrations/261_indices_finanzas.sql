-- 261 — R3b (auditoría 24/12): índices para las lecturas de Finanzas que más tardan.
-- Según las estadísticas de la base (pg_stat_statements):
-- * "operaciones vivas de un origen, por fecha" (saldo inicial del libro, Mi caja,
--   pagos de sueldo, libro): ~7.700 lecturas de 63 a 188 ms; hoy recorre las
--   ~10.000 operaciones por fecha y descarta 9.800 para quedarse con una.
-- * "operaciones para revisar" (estado = para_revisar, son 17): ~1.000 lecturas
--   de 150 ms que recorren toda la tabla.
-- * proyecto_id (operaciones de una OT) es la única relación de fin_operaciones
--   sin índice.
-- Son índices chicos (la tabla tiene ~10.000 filas): se crean en un instante y
-- no cambian ningún dato. Se puede correr dos veces.
do $mig$
begin
  create index if not exists fin_operaciones_origen_fecha
    on public.fin_operaciones (empresa_id, origen, fecha desc)
    where anulada_at is null;
  create index if not exists fin_operaciones_para_revisar
    on public.fin_operaciones (empresa_id, fecha)
    where anulada_at is null and estado = 'para_revisar';
  create index if not exists fin_operaciones_proyecto
    on public.fin_operaciones (empresa_id, proyecto_id)
    where proyecto_id is not null;
end
$mig$;
