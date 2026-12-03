-- 226: cartelera de avisos de la empresa para el equipo
--
-- CONTEXTO (03/12): Tadeo pidió que el operario sienta la app como parte de la
-- empresa (hilo "Mejorar la experiencia del operario en el celular", parte 4).
-- La oficina publica avisos cortos (una capacitación, el horario de las
-- fiestas, una felicitación) y el equipo los ve en su Inicio.
--
-- Esta migración crea avisos_empresa: título, texto, quién lo publicó, si va
-- fijado arriba y hasta qué día se muestra (vacío = hasta que se borre).
--
-- Sin la migración no hay cartelera: el Inicio sigue igual y la oficina ve
-- un aviso de que falta correr la 226.
--
-- ORDEN: se puede correr antes o después de unir el PR. Es idempotente. Va
-- en un solo bloque (do $mig$ ... $mig$) por el editor SQL de Supabase.

do $mig$
begin
  create table if not exists public.avisos_empresa (
    id          bigserial primary key,
    empresa_id  uuid not null references public.empresa(id) on delete cascade,
    titulo      text not null check (char_length(titulo) between 1 and 80),
    texto       text check (texto is null or char_length(texto) <= 600),
    autor       text check (autor is null or char_length(autor) <= 80),
    creado_por  uuid,
    fijado      boolean not null default false,
    hasta       date,
    created_at  timestamptz not null default now()
  );
  create index if not exists avisos_empresa_empresa_idx on public.avisos_empresa (empresa_id, created_at desc);

  alter table public.avisos_empresa enable row level security;
  drop policy if exists tenant_isolation_auth_avisos_empresa on public.avisos_empresa;
  create policy tenant_isolation_auth_avisos_empresa on public.avisos_empresa for all to authenticated
    using (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid)
    with check (empresa_id = (current_setting('request.jwt.claims', true)::json->>'eid')::uuid);
  revoke all on public.avisos_empresa from anon;
  grant select, insert, update, delete on public.avisos_empresa to authenticated;
  grant usage, select on sequence public.avisos_empresa_id_seq to authenticated;
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select relrowsecurity from pg_class where relname = 'avisos_empresa';  -- t
