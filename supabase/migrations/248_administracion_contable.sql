-- 248: Rol "Administración contable" (P1 del manual de gerencia, 20/12)
--
-- CONTEXTO: Finanzas era solo del rol Dueño (RLS de la 171): la misma persona
-- cargaba facturas, armaba los pagos y los registraba. Tadeo pidió poder
-- delegar la carga sin perder el control: una persona de Administración carga
-- facturas, cobros y extractos y arma órdenes de pago, pero no las paga; el
-- Dueño las aprueba con un toque.
--
-- Esta migración:
--   1. accesos_personas.finanzas_carga: el titular la tilda en Más → 🔐 Accesos
--      para una persona de Administración.
--   2. Las 14 tablas fin_*: además del Dueño, dejan entrar el pase que arma el
--      servidor con fin = "carga" (rol administrativo). Ese pase lo firma solo
--      el servidor, y solo en las pantallas y acciones de carga: el navegador
--      nunca lo ve, y /api/data no lo usa (Finanzas sigue cerrada ahí).
--
-- ORDEN: correr ANTES de unir el PR. Es idempotente. Un solo bloque.

do $mig$
declare
  t text;
  regla text := $r$(empresa_id = (((current_setting('request.jwt.claims', true))::json ->> 'eid'))::uuid)
    and ((((current_setting('request.jwt.claims', true))::json ->> 'rol') = 'gerencial')
      or ((((current_setting('request.jwt.claims', true))::json ->> 'rol') = 'administrativo')
        and (((current_setting('request.jwt.claims', true))::json ->> 'fin') = 'carga')))$r$;
begin
  alter table public.accesos_personas add column if not exists finanzas_carga boolean not null default false;

  foreach t in array array[
    'fin_cargas_banco', 'fin_centros_costo', 'fin_cheques', 'fin_clientes', 'fin_cuentas', 'fin_liquidaciones',
    'fin_meses_cerrados', 'fin_operaciones', 'fin_ordenes_pago', 'fin_personas', 'fin_presupuesto',
    'fin_resumenes_pago', 'fin_tesoreria', 'fin_tipos_operacion'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', 'tenant_isolation_auth_' || t, t);
      execute format('create policy %I on public.%I for all to authenticated using (%s) with check (%s)',
        'tenant_isolation_auth_' || t, t, regla, regla);
    end if;
  end loop;
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select tablename, qual from pg_policies where tablename like 'fin\_%' and qual like '%carga%';
--   (tienen que ser 14)
