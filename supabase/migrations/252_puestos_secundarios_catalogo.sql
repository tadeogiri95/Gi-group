-- 252: 🪪 Puesto secundario y terciario del catálogo (pedido de Tadeo, 21/12;
-- plan "puestos del catálogo en la planta", parte 1; app/lib/puestosTrabajo.js)
--
-- CONTEXTO: hasta ahora, en la ficha de cada persona, el puesto 1°, 2° y 3° de
-- la planta (empleados.puesto_planta, _2 y _3; migraciones 140 y 236) se
-- elegía entre las etapas de Configuración → Etapas. Ahora se eligen entre
-- TODOS los puestos de trabajo (Más → Configuración → Puestos de trabajo) y
-- la etapa sale sola del puesto, para no cargar dos veces lo mismo. El 1° ya
-- existe (empleados.puesto_id, migración 250).
--
-- Esta migración:
--   1. empleados.puesto_2_id y puesto_3_id: el puesto secundario y terciario
--      del catálogo (si se borra el puesto, quedan vacíos).
--   Lo que ya estaba cargado en puesto_planta_2/_3 se pasa desde la app
--   (Puestos de trabajo → "Pasar los puestos de la planta"), porque la etapa
--   de cada puesto se calcula ahí.
--
-- ORDEN: correr DESPUÉS de la 249 y la 250. Sin ella todo sigue como antes.
-- Es idempotente y va en un solo bloque (do $mig$ ... $mig$).

do $mig$
begin
  alter table public.empleados add column if not exists puesto_2_id uuid references public.puestos_trabajo(id) on delete set null;
  alter table public.empleados add column if not exists puesto_3_id uuid references public.puestos_trabajo(id) on delete set null;
  create index if not exists empleados_puesto_2_idx on public.empleados (empresa_id, puesto_2_id);
  create index if not exists empleados_puesto_3_idx on public.empleados (empresa_id, puesto_3_id);
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select count(*) from information_schema.columns
--   where table_name = 'empleados' and column_name in ('puesto_2_id', 'puesto_3_id');  -- 2
