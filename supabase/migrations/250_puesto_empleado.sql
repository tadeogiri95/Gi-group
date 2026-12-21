-- 250: 🪪 Puesto principal de cada persona (parte 2 de puestos de trabajo,
-- pedido de Tadeo, 21/12; app/lib/puestosTrabajo.js, Equipo → ficha)
--
-- CONTEXTO: con la 249 la empresa arma su catálogo de áreas, niveles y
-- puestos. Ahora cada persona tiene su puesto principal: al elegirlo en la
-- ficha, el área sale del puesto y, en Producción, el puesto de la planta (1°)
-- sale de la etapa del puesto. El nivel también sale del puesto.
--
-- Esta migración:
--   1. empleados.puesto_id: el puesto del catálogo (si se borra el puesto,
--      queda vacío; el área de la persona no se toca).
--
-- ORDEN: correr DESPUÉS de la 249 (necesita puestos_trabajo). Se puede correr
-- antes o después de unir el PR: sin ella la ficha no muestra "Puesto". Es
-- idempotente y va en un solo bloque (do $mig$ ... $mig$).

do $mig$
begin
  alter table public.empleados add column if not exists puesto_id uuid references public.puestos_trabajo(id) on delete set null;
  create index if not exists empleados_puesto_idx on public.empleados (empresa_id, puesto_id);
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select count(*) from information_schema.columns
--   where table_name = 'empleados' and column_name = 'puesto_id';  -- 1
