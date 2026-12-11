-- W09 · Buckets privados y políticas de Storage por organización y rol (docs/DATA_MODEL.md).
-- Convención de rutas: "<org_uuid>/<project_uuid>/<archivo>". La organización sale de la ruta
-- (private.storage_org) y se valida contra membership, igual que las tablas.
-- Retención (30 días para snapshots; últimas 10 escenas por proyecto) NO es una política: es un job
-- pendiente (ver decisiones pendientes del PR).

insert into storage.buckets (id, name, public) values
  ('sources', 'sources', false),
  ('exports', 'exports', false),
  ('scenes', 'scenes', false),
  ('renders', 'renders', false),
  ('assets', 'assets', false),
  ('snapshots', 'snapshots', false)
on conflict (id) do update set public = false;

-- storage.objects es de supabase_storage_admin y ya trae RLS activo. El rol que corre migraciones
-- (postgres, sin superusuario) no puede hacer ALTER TABLE sobre ella: 42501 "must be owner of table
-- objects" (verificado en el proyecto de desarrollo el 2026-12-11). Se verifica en vez de activar.
do $$
begin
  if not exists (
    select 1 from pg_class
    where oid = 'storage.objects'::regclass and relrowsecurity
  ) then
    raise exception 'storage.objects no tiene RLS activo';
  end if;
end
$$;

grant select, insert on storage.objects to authenticated;

-- Lectura: cualquier miembro de la organización de la ruta, en los buckets de entregables.
-- snapshots no tiene lectura para usuarios (recortes para la IA, uso interno del servidor).
create policy storage_read_member on storage.objects
  for select to authenticated
  using (
    bucket_id in ('sources', 'exports', 'scenes', 'renders', 'assets')
    and private.is_member(private.storage_org(name))
  );

-- Escritura por bucket y rol. viewer no escribe en ningún bucket.
create policy storage_insert_sources on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'sources'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect', 'operator', 'admin'])
  );

create policy storage_insert_exports on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'exports'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect', 'operator', 'admin'])
  );

create policy storage_insert_scenes on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'scenes'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect', 'admin'])
  );

create policy storage_insert_assets on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assets'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['operator', 'admin'])
  );

-- renders y snapshots: sin escritura para usuarios; los escribe el worker de render o el servidor.
-- Sin UPDATE ni DELETE para usuarios en ningún bucket (los objetos son inmutables).
