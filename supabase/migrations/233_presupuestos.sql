-- 233: 🧮 Presupuestero, parte 1 (pedido de Tadeo, 10/12; app/lib/presupuestos.js)
--
-- CONTEXTO: los presupuestos se arman hoy en un Excel por cliente (hojas
-- RESUMEN y Computo). El módulo Presupuestero los pasa a Gypi: código
-- correlativo (P-2026-226; versiones P-2026-225-1), ítems ("Cocina",
-- "Vestidor suite"…) y, en cada ítem, los materiales del MRP agrupados por
-- familia con cantidad, precio unitario (el último cargado, editable) y total.
--
-- Esta migración:
--   1. modulos: suma "presupuestos" (viene con las OT y se apaga aparte).
--   2. presupuestos: un renglón por presupuesto (y por versión). Los ítems y
--      sus renglones van juntos en `items` (jsonb): siempre se leen y se
--      guardan enteros. `ajustes` queda para la parte 2 (mano de obra,
--      rentabilidad, descuento, IVA).
--   3. RLS prendida y sin políticas: con el pase del usuario no se ve nada.
--      Se lee y escribe solo por /api/presupuestos, que deja entrar a la
--      oficina y a las personas del área Diseño (que pueden ser operarios).
--
-- ORDEN: correrla ANTES de unir el PR que la usa. Es idempotente y va en un
-- solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  insert into public.modulos (id, nombre, descripcion, disponible, orden) values
    ('presupuestos', 'Presupuestero', 'Presupuestos con código correlativo, cómputo de materiales por ítem y exportes para el cliente.', true, 71)
  on conflict (id) do update
    set nombre = excluded.nombre, descripcion = excluded.descripcion,
        disponible = excluded.disponible, orden = excluded.orden;

  create table if not exists public.presupuestos (
    id                 bigserial primary key,
    empresa_id         uuid not null references public.empresa(id) on delete cascade,
    anio               integer not null check (anio between 2000 and 2100),
    numero             integer not null check (numero between 1 and 999999),
    version            integer not null default 0 check (version between 0 and 999),
    codigo             text not null check (char_length(codigo) between 1 and 30),
    cliente            text check (cliente is null or char_length(cliente) <= 120),
    fecha              date not null default current_date,
    estado             text not null default 'borrador' check (estado in ('borrador', 'enviado', 'aprobado', 'rechazado')),
    items              jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
    ajustes            jsonb not null default '{}'::jsonb check (jsonb_typeof(ajustes) = 'object'),
    total              numeric(16, 2) not null default 0,
    creado_por         uuid references public.empleados(id) on delete set null,
    creado_nombre      text check (creado_nombre is null or char_length(creado_nombre) <= 120),
    actualizado_nombre text check (actualizado_nombre is null or char_length(actualizado_nombre) <= 120),
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now()
  );
  create unique index if not exists presupuestos_codigo on public.presupuestos (empresa_id, codigo);
  create unique index if not exists presupuestos_numero on public.presupuestos (empresa_id, anio, numero, version);
  create index if not exists presupuestos_empresa_fecha on public.presupuestos (empresa_id, fecha desc, id desc);

  alter table public.presupuestos enable row level security;
  revoke all on public.presupuestos from anon, authenticated;
  grant select, insert, update, delete on public.presupuestos to service_role;
  grant usage, select on sequence public.presupuestos_id_seq to service_role;
end
$mig$;

-- Que PostgREST vea la tabla sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relname, relrowsecurity from pg_class where relname = 'presupuestos';  -- t
--   select disponible from public.modulos where id = 'presupuestos';  -- t
