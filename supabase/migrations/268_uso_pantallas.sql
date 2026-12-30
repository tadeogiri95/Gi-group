-- 268: Qué pantallas abre cada persona de la oficina (29/12, punto 4 del plan
-- para simplificar Gypi; reglas en app/lib/usoPantallas.js; /api/uso-pantallas).
--
-- CONTEXTO: Tadeo quiere saber qué pantallas usa la gente para esconder o
-- sacar las que nadie abre, con datos y no a ojo. Gypi anota una fila por
-- persona, pantalla y día (no cada vez que entra): alcanza para saber cuántos
-- días la usó cada uno y queda chica.
--
-- Esta migración:
--   1. tabla uso_pantallas (empresa, persona, día, pantalla), sin repetidos.
--   2. RLS prendido y sin políticas: solo la lee y escribe el servidor.
--
-- ORDEN: se puede correr antes o después de unir el PR (sin ella, Gypi no
-- anota nada y Equipo → Uso de Gypi avisa que falta). Es idempotente y va en
-- un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.
do $mig$
begin
  create table if not exists public.uso_pantallas (
    id          bigserial primary key,
    empresa_id  uuid not null references public.empresa(id) on delete cascade,
    empleado_id uuid not null references public.empleados(id) on delete cascade,
    fecha       date not null,
    pantalla    text not null check (char_length(pantalla) between 1 and 60),
    unique (empresa_id, empleado_id, fecha, pantalla)
  );
  create index if not exists uso_pantallas_empresa_fecha on public.uso_pantallas (empresa_id, fecha);
  alter table public.uso_pantallas enable row level security;
end
$mig$;

-- Que PostgREST vea la tabla nueva sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select count(*) from public.uso_pantallas;  -- 0 al principio, después crece
