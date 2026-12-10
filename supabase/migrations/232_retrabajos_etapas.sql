-- 232_retrabajos_etapas.sql — Etapas configurables, parte 5 (09/12).
--
-- El retrabajo de una OT (retrabajos_ot, migración 147) solo aceptaba
-- corte/canteado/mecanizado/armado. Con las etapas de Configuración → Etapas
-- que tienen "Se planifica", el retrabajo también se carga en las etapas
-- nuevas ("e" + código, por ejemplo e7). Igual que la 231 con las otras
-- tablas: se saca el control viejo y queda uno que acepta un identificador
-- corto en minúsculas.
--
-- No cambia ningún dato. Va en un solo bloque por el editor SQL de Supabase.

do $mig$
declare
  r record;
begin
  if to_regclass('public.retrabajos_ot') is null then
    return;
  end if;
  for r in
    select c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid = 'public.retrabajos_ot'::regclass
       and pg_get_constraintdef(c.oid) ilike '%canteado%'
  loop
    execute format('alter table public.retrabajos_ot drop constraint %I', r.conname);
  end loop;
  alter table public.retrabajos_ot drop constraint if exists retrabajos_ot_etapa_id_check;
  alter table public.retrabajos_ot add constraint retrabajos_ot_etapa_id_check
    check (etapa ~ '^[a-z][a-z0-9_]{0,39}$');
end
$mig$;

notify pgrst, 'reload schema';

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select conname from pg_constraint where conname = 'retrabajos_ot_etapa_id_check';   -- 1 fila
