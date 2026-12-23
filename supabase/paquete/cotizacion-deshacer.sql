-- Deshace cotizacion-aplicar.sql. No es una migración.
--
-- Pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Borra los precios puestos a mano en las cotizaciones; el resultado dice cuántas líneas eran. No toca
-- planos ni la librería, y la app sigue funcionando con los precios de la librería.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261222160000') then
    raise exception 'La cotización no está aplicada. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261222160000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  lock table public.quote_line in access exclusive mode;
  perform set_config('arquiagent.lines', (select count(*) from public.quote_line)::text, false);
end
$check$;

drop table public.quote_line;
drop function private.stamp_quote_line();

delete from supabase_migrations.schema_migrations where version = '20261222160000';

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones; se borraron '
  || current_setting('arquiagent.lines') || ' líneas con precio puesto a mano' as resultado
from supabase_migrations.schema_migrations;
