-- 242: 📊 Presupuesto del Estado de Resultados (pedido de Tadeo, 13/12;
-- app/lib/finanzasPresupuesto.js, /api/finanzas/presupuesto)
--
-- CONTEXTO: el libro "Budget Gi 2027" (Google Sheets) tiene en la hoja
-- BUDGET_EERR el Estado de Resultados presupuestado mes por mes, con los
-- mismos códigos de renglón que fin_cuentas.linea_eerr (CMV_MAT, GO_ADM,
-- IMP_DEB...). El Dueño sube el libro descargado en Excel y Gypi guarda cada
-- renglón de cada mes acá, para compararlo con el real (Real vs Presupuesto,
-- margen de contribución y punto de equilibrio, en los PR siguientes).
--
-- Esta migración:
--   1. fin_presupuesto: un renglón por mes, código y concepto, con su monto
--      (positivo, como en el libro). Importar un libro de nuevo reemplaza
--      los meses que trae.
--   2. RLS: como el resto de Finanzas, solo el rol gerencial de la empresa.
--
-- ORDEN: correrla ANTES de unir el PR que la usa. Es idempotente y va en un
-- solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.fin_presupuesto (
    id              bigserial primary key,
    empresa_id      uuid not null references public.empresa(id) on delete cascade,
    mes             text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    codigo          text not null check (char_length(codigo) between 1 and 40),
    concepto        text not null check (char_length(concepto) between 1 and 160),
    division        text check (division is null or char_length(division) <= 60),
    orden           integer not null default 0 check (orden between 0 and 10000),
    monto           numeric(18, 2) not null default 0,
    archivo         text check (archivo is null or char_length(archivo) <= 200),
    importado_nombre text check (importado_nombre is null or char_length(importado_nombre) <= 120),
    created_at      timestamptz not null default now()
  );
  create unique index if not exists fin_presupuesto_renglon on public.fin_presupuesto (empresa_id, mes, codigo, concepto);
  create index if not exists fin_presupuesto_empresa_mes on public.fin_presupuesto (empresa_id, mes, orden);

  alter table public.fin_presupuesto enable row level security;
  drop policy if exists tenant_isolation_auth_fin_presupuesto on public.fin_presupuesto;
  create policy tenant_isolation_auth_fin_presupuesto on public.fin_presupuesto for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
           and (current_setting('request.jwt.claims', true)::json->>'rol') = 'gerencial')
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid
           and (current_setting('request.jwt.claims', true)::json->>'rol') = 'gerencial');
  revoke all on public.fin_presupuesto from anon;
  grant select, insert, delete on public.fin_presupuesto to authenticated;
  grant select, insert, update, delete on public.fin_presupuesto to service_role;
  grant usage, select on sequence public.fin_presupuesto_id_seq to authenticated, service_role;
end
$mig$;

-- Que PostgREST vea la tabla sin esperar
notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relname, relrowsecurity from pg_class where relname = 'fin_presupuesto';  -- t
--   select count(*) from public.fin_presupuesto;  -- 0 hasta importar el libro
