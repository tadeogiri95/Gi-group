-- 258 — R1 (auditoría 24/12): las reglas de acceso (RLS) leen el usuario UNA vez
-- por consulta y no una vez por fila.
-- El control de rendimiento de Supabase (auth_rls_initplan) marca 165 reglas que
-- llaman current_setting('request.jwt.claims') suelto: Postgres lo vuelve a
-- calcular en cada fila. Envuelto en (select ...) lo calcula una sola vez y usa
-- el resultado para toda la tabla. La regla dice exactamente lo mismo.
-- Recorre todas las reglas de public y reescribe solo las que todavía lo llaman
-- suelto; las que ya tienen un select (corregidas o escritas así) se saltean,
-- así que se puede correr dos veces.
-- No cambia quién ve qué: mismo nombre, mismos roles, mismo comando.
do $mig$
declare
  p record;
  q text;
  w text;
  sql text;
begin
  for p in
    select pol.polname, c.relname,
           pg_get_expr(pol.polqual, pol.polrelid) as qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) as wcheck
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
  loop
    q := p.qual;
    w := p.wcheck;
    if q is not null and q ~ 'current_setting\(' and q !~* '\mselect\M' then
      q := regexp_replace(q, 'current_setting\(([^()]*)\)', '(select current_setting(\1))', 'g');
    else
      q := null;
    end if;
    if w is not null and w ~ 'current_setting\(' and w !~* '\mselect\M' then
      w := regexp_replace(w, 'current_setting\(([^()]*)\)', '(select current_setting(\1))', 'g');
    else
      w := null;
    end if;
    if q is null and w is null then
      continue;
    end if;
    sql := format('alter policy %I on public.%I', p.polname, p.relname);
    if q is not null then
      sql := sql || format(' using (%s)', q);
    end if;
    if w is not null then
      sql := sql || format(' with check (%s)', w);
    end if;
    execute sql;
  end loop;
end
$mig$;
