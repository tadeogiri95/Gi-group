-- 256: las funciones internas de la base no se pueden llamar desde afuera
-- (S7, auditoría del 24/12).
--
-- CONTEXTO: el control de seguridad de Supabase avisa (desde el 17/12) que
-- 4 funciones "security definer" se pueden llamar por la API sin pasar por
-- Gypi:
--   - anotar_cierre_ot, asignar_planta_principal y fin_agenda_copiar: son
--     disparadores (proyectos, empleados/geo_zonas, proveedores/fin_clientes/
--     empleados). Cualquiera, aun sin entrar a Gypi, podía pedir
--     /rest/v1/rpc/<nombre>. No hace falta ese permiso para que se disparen:
--     la base no lo mira al disparar.
--   - fin_mes_cerrado(empresa, fecha): la usa el disparador que no deja tocar
--     un mes cerrado (190). Como ese disparador corría con el usuario, el
--     usuario necesitaba poder llamarla, y así podía preguntar por el mes de
--     cualquier empresa. Ahora el disparador corre como dueño de la base
--     (security definer, con search_path fijo) y la función queda cerrada.
--
-- Nada cambia para Gypi: los disparadores siguen andando igual y el freno de
-- mes cerrado sigue frenando (probado en PostgreSQL 16).
--
-- ORDEN: se puede correr cuando quieras, antes o después de unir el PR. Es
-- idempotente. Va en un solo bloque (do $mig$ ... $mig$).

do $mig$
begin
  revoke execute on function public.anotar_cierre_ot() from public, anon, authenticated;
  revoke execute on function public.asignar_planta_principal() from public, anon, authenticated;
  revoke execute on function public.fin_agenda_copiar() from public, anon, authenticated;

  alter function public.fin_operaciones_mes_cerrado() security definer;
  alter function public.fin_operaciones_mes_cerrado() set search_path = public, pg_temp;
  revoke execute on function public.fin_operaciones_mes_cerrado() from public, anon, authenticated;
  revoke execute on function public.fin_mes_cerrado(uuid, date) from public, anon, authenticated;
end
$mig$;
