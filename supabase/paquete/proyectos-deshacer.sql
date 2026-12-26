-- Deshace proyectos-aplicar.sql. No es una migración.
--
-- Pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Borra los proyectos (carpetas) y la lista de sus documentos; el resultado dice cuántos eran. No borra
-- ningún plano: quedan todos sueltos. Los archivos subidos se quedan guardados, sin acceso desde la app:
-- el bucket `documents` queda, porque Supabase no deja borrarlo por SQL.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261226120000') then
    raise exception 'Los proyectos no están aplicados. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261226120000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  lock table public.folder, public.folder_document in access exclusive mode;
  perform set_config('arquiagent.folders',
    (select count(*) from public.folder)::text || ' proyectos y '
    || (select count(*) from public.folder_document)::text || ' documentos', false);
end
$check$;

drop policy storage_read_documents on storage.objects;
drop policy storage_insert_documents on storage.objects;

alter table public.project drop column folder_id;
drop table public.folder_document;
drop table public.folder;
drop function private.guard_folder_update();

-- La guarda del arquitecto como la dejó la papelera.
create or replace function private.guard_architect_project_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if private.has_role(old.org_id, array['architect'])
     and not private.has_role(old.org_id, array['operator', 'admin'])
     and (to_jsonb(new) - array['settings', 'trashed_at'])
         is distinct from (to_jsonb(old) - array['settings', 'trashed_at']) then
    raise exception 'el arquitecto solo puede cambiar project.settings y la papelera (proyecto %)', old.id
      using errcode = '42501';
  end if;
  return new;
end
$$;

delete from supabase_migrations.schema_migrations where version = '20261226120000';

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones; se borraron '
  || current_setting('arquiagent.folders') as resultado
from supabase_migrations.schema_migrations;
