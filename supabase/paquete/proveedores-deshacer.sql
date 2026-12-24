-- Deshace proveedores-aplicar.sql. No es una migración.
--
-- Pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Borra las cuentas de los portales, con sus claves cifradas; el resultado dice cuántas eran. No toca
-- planos ni productos, y las empresas de la lista se quedan. Las claves se escriben de nuevo en la app.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261223150000') then
    raise exception 'Las cuentas de proveedores no están aplicadas. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261223150000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  lock table public.supplier_account in access exclusive mode;
  perform set_config('arquiagent.accounts', (select count(*) from public.supplier_account)::text, false);
end
$check$;

drop table public.supplier_account;

delete from supabase_migrations.schema_migrations where version = '20261223150000';

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones; se borraron '
  || current_setting('arquiagent.accounts') || ' cuentas de portales' as resultado
from supabase_migrations.schema_migrations;
