-- Deshace escaneo-aplicar.sql. No es una migración.
--
-- Antes: apagar el worker de reconstrucción y volver a la versión de la app que no usa escaneos.
-- Después: pegar este archivo entero en el SQL Editor y tocar Run. Es todo o nada.
--
-- Se niega a correr si ya hay escaneos o modelos guardados, porque los borraría. No toca las piezas, sus
-- versiones ni la librería.

begin;
set local lock_timeout = '5s';

do $check$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261223160000') then
    raise exception 'Los escaneos no están aplicados. No se cambió nada.';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261223160000') then
    raise exception 'Hay migraciones posteriores: se deshacen primero. No se cambió nada.';
  end if;
  -- Nadie escribe entre esta revisión y el borrado. Lo demás cuelga de un escaneo.
  lock table levanta.survey, public.job, levanta.scan in access exclusive mode;
  if exists (select 1 from levanta.scan)
     or exists (
       select 1 from storage.objects
       where bucket_id = 'levanta'
         and (name ~* '\.glb$' or metadata ->> 'mimetype' = 'model/gltf-binary')
     ) then
    raise exception 'Ya hay escaneos o modelos y se perderían. No se cambió nada.';
  end if;
end
$check$;

drop policy levanta_files_no_model on storage.objects;
update storage.buckets
set allowed_mime_types = array_remove(allowed_mime_types, 'model/gltf-binary')
where id = 'levanta';

-- Igual que en 20261222100000_levanta_schema.sql.
create or replace function levanta.purge_deleted_survey()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from levanta.survey_version v where v.survey_id = new.id;
  new.deleted_at := now();
  new.name := null;
  new.project_name := null;
  new.surveyed_on := null;
  return new;
end
$$;

drop policy job_scan_only_by_request on public.job;
drop trigger job_close_scan on public.job;
drop function levanta.request_scan(uuid);
drop function levanta.start_scan(uuid, uuid, int);
drop function levanta.finish_scan(uuid, uuid, int, jsonb, text, text);
drop function levanta.has_turn(levanta.scan, uuid, int);
drop function levanta.load_scan_model(uuid, text);
drop function levanta.save_scan_model(uuid, text, text, numeric, jsonb);
drop function levanta.confirm_item(uuid, text, text, text, uuid);
drop function levanta.close_scan_of_job();
drop table levanta.item;
drop table levanta.scan_model;
drop table levanta.scale_version;
drop table levanta.scan;
drop function levanta.guard_new_scale();
drop function levanta.guard_new_scan();
revoke usage on schema levanta from service_role;
alter table public.catalog_item drop constraint catalog_item_id_org_key;

delete from supabase_migrations.schema_migrations where version = '20261223160000';

commit;

select 'DESHECHO: quedan ' || count(*) || ' migraciones' as resultado
from supabase_migrations.schema_migrations;
