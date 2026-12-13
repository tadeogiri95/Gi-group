-- 241 (13/12): el 2° y 3° puesto de planta (mig. 236) se agregaron después de
-- la 219, que dejó a los usuarios cambiar solo algunas columnas de empleados.
-- Sin este permiso, guardar el 2°/3° puesto en la ficha falla con "sin permiso".
do $mig$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'empleados' and column_name = 'puesto_planta_2') then
    execute 'grant update (puesto_planta_2, puesto_planta_3) on public.empleados to authenticated';
  end if;
end
$mig$;
