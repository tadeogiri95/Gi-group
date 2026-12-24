-- 257 — S8 (auditoría 24/12): dirección de búsqueda fija en 8 funciones.
-- El control de seguridad de Supabase avisa que estas funciones no dicen en qué
-- "carpeta" de la base buscan las tablas (search_path mutable). Se la fijamos
-- para que nadie pueda hacerlas usar otra tabla con el mismo nombre.
-- crear_sesion usa gen_random_bytes, que vive en "extensions": se la sumamos.
-- Solo cambia la configuración de las funciones: no toca datos ni permisos.
do $mig$
begin
  alter function public.crear_sesion(uuid, uuid, text, text) set search_path = public, extensions, pg_temp;
  alter function public.validar_sesion(text) set search_path = public, pg_temp;
  alter function public.fichadas_hoy() set search_path = public, pg_temp;
  alter function public.fichadas_semana(integer) set search_path = public, pg_temp;
  alter function public.fn_calcular_duracion() set search_path = public, pg_temp;
  alter function public.fn_cerrar_tarea_previa() set search_path = public, pg_temp;
  alter function public.set_updated_at() set search_path = public, pg_temp;
  alter function public.trg_susc_updated() set search_path = public, pg_temp;
end
$mig$;
