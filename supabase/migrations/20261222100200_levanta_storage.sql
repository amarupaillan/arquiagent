-- Levanta · Bucket privado para fotos, escaneos y archivos del plano.
-- Diseño: 20-base-de-datos-compartida.md. No cambia los buckets ni las políticas de ArquiAgent: cada
-- política de aquí exige bucket_id = 'levanta'.
--
-- Ruta: "<org_uuid>/<survey_uuid>/<archivo>". Sin ALTER TABLE sobre storage.* (docs/LEARNINGS.md).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'levanta',
  'levanta',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/heic',
    'application/pdf',
    'application/dxf',
    'image/vnd.dxf',
    'model/obj',
    'model/vnd.usdz+zip'
  ]
);

-- Borrar una pieza borra sus archivos, a diferencia de ArquiAgent, donde los objetos no se borran.
-- El permiso DELETE de authenticated sobre storage.objects ya viene con Supabase; lo que lo abre es la
-- política, y solo para este bucket.

create policy levanta_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'levanta' and private.is_member(private.storage_org(name)));

-- objects.name va calificado: levanta.survey también tiene una columna "name".
create policy levanta_files_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'levanta'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect', 'admin'])
    and exists (
      select 1 from levanta.survey s
      where s.id::text = split_part(objects.name, '/', 2)
        and s.org_id = private.storage_org(objects.name)
        and s.deleted_at is null
    )
  );

create policy levanta_files_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'levanta'
    and private.has_role(private.storage_org(name), array['architect', 'admin'])
  );
