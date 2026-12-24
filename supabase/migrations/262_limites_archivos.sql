-- 262 — S4 (auditoría 24/12): la base también controla el tipo y el tamaño de
-- los archivos que se suben a las carpetas públicas de Gypi.
--
-- Hoy Gypi ya revisa cada archivo antes de subirlo (tipo declarado, contenido
-- real y tamaño). Pero las carpetas "reportes-obra" (fotos, comprobantes,
-- firmas de remito) y "logos" no tenían límite propio: si algún día una parte
-- del código se olvida de revisar, la base aceptaría cualquier cosa (un
-- archivo enorme o una página web disfrazada) y quedaría a la vista de todos.
-- Con esto la carpeta misma rechaza lo que no es una imagen o un PDF, o pesa
-- más de lo que Gypi permite. Las otras dos carpetas (documentos del personal
-- y de la flota) ya tenían su límite.
--
-- Al 24/12 lo subido cumple: reportes-obra 109 archivos (jpeg, png y pdf, el
-- más grande 0,7 MB) y logos 1 (jpeg, 1,9 MB). No toca ningún archivo ya subido.
-- Se puede correr dos veces. Un solo bloque para el editor de Supabase.
do $mig$
begin
  -- Fotos y comprobantes: los mismos tipos y los mismos 5 MB que /api/upload
  update storage.buckets
     set file_size_limit = 5242880,
         allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf']
   where id = 'reportes-obra';
  -- Logo de la empresa: PNG, JPG o WebP de hasta 2 MB, como /api/upload-logo
  update storage.buckets
     set file_size_limit = 2097152,
         allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
   where id = 'logos';
end
$mig$;

-- ─── VERIFICACIÓN (solo lectura) ────────────────────────────────────────────
--   select id, file_size_limit, allowed_mime_types from storage.buckets order by id;
--   (reportes-obra 5242880 con 5 tipos; logos 2097152 con 3 tipos)
--
-- ─── REVERTIR ───────────────────────────────────────────────────────────────
--   update storage.buckets set file_size_limit = null, allowed_mime_types = null
--    where id in ('reportes-obra', 'logos');
