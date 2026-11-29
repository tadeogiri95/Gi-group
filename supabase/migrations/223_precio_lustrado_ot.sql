-- 223: precio acordado con el lustrador por OT (Tadeo, 29/11; parte 4 del
-- lustrado tercerizado; app/lib/costoReal.js lustradoCostoOt)
--
-- CONTEXTO: el lustrado de una OT tiene un precio acordado con el lustrador.
-- Va como "previsto" en el costo de la OT, al lado de la factura real del
-- lustrador que se carga en Finanzas con la OT (tipo TRABAJOS TERCERIZADOS).
-- El precio NO va en lustrados_ot porque esa tabla la leen todos (los
-- operarios ven si la OT está en el lustrador). Va en una tabla aparte que
-- solo se lee y escribe por /api/costo-real, que deja entrar solo al Dueño y
-- al Supervisor. Con el pase del usuario no se puede leer ni escribir.
--
-- ORDEN: se puede correr antes o después de unir el PR (mientras no se corra,
-- el precio no se puede guardar; el resto anda igual). Es idempotente. Va en
-- un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.precios_lustrado_ot (
    empresa_id         uuid not null references public.empresa(id) on delete cascade,
    ot                 text not null check (char_length(ot) between 1 and 40),
    precio             numeric(16, 2) check (precio is null or precio >= 0),
    actualizado_nombre text check (actualizado_nombre is null or char_length(actualizado_nombre) <= 120),
    updated_at         timestamptz not null default now(),
    primary key (empresa_id, ot)
  );

  -- RLS prendida y sin políticas: con el pase del usuario no se ve nada.
  alter table public.precios_lustrado_ot enable row level security;
  revoke all on public.precios_lustrado_ot from anon, authenticated;
  grant select, insert, update on public.precios_lustrado_ot to service_role;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relname, relrowsecurity from pg_class where relname = 'precios_lustrado_ot';  -- t
