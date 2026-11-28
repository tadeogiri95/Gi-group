-- 215_realtime_privado.sql — Canal de avisos en vivo privado por empresa
-- (S4, auditoría 28/11).
--
-- Gypi avisa por Supabase Realtime (broadcast) "cambió la tabla X" en el
-- canal empresa_<id>. Hasta ahora era un canal público: con la anon key (que
-- está en la página) cualquiera que supiera el id podía escucharlo o mandar
-- avisos falsos. Con esta migración el canal privado solo lo puede escuchar
-- quien tiene un pase de Supabase de ESA empresa (claim eid, el mismo de la
-- RLS de /api/data, ver app/lib/supabaseUsuario.js). Los avisos los manda
-- solo el servidor (service_role), así que nadie más puede escribir.
--
-- Después de correrla: en Vercel poner REALTIME_PRIVADO=on y volver a
-- publicar. Sin esa variable Gypi sigue con el canal de antes.

-- realtime.messages ya viene con RLS prendida en Supabase (y su dueño es
-- supabase_realtime_admin: un "alter table" desde el editor da 42501).

drop policy if exists gypi_empresa_escucha_su_canal on realtime.messages;
create policy gypi_empresa_escucha_su_canal
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'empresa_' || (auth.jwt() ->> 'eid')
  );

-- ─── VERIFICACIÓN ───────────────────────────────────────────────────────────
--   select policyname from pg_policies
--    where schemaname = 'realtime' and tablename = 'messages'
--      and policyname = 'gypi_empresa_escucha_su_canal';   -- 1 fila
