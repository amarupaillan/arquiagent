-- W11 · D34 y D35. Migración nueva: no edita las migraciones de W09.
--
-- 1. D34: el arquitecto sube fondos, los asocia y calibra la escala en los proyectos de su
--    organización. Solo puede cambiar project.settings. Crear proyectos y cambiar nombre, cliente,
--    dirección o fase sigue siendo de operator y admin; borrar, solo de admin (project_delete_admin).
-- 2. D35: el bucket `sources` acepta hasta 50 MB por archivo y solo PDF, PNG, JPEG, WEBP, DXF y DWG.
--
-- Sin ALTER ROLE ni ALTER TABLE sobre storage.* (SQLSTATE 42501 en Supabase, docs/LEARNINGS.md):
-- solo una política, una función, un disparador y un upsert de fila en storage.buckets.

-- ── 1. Arquitecto: solo project.settings ──────────────────────────────────────
create policy project_update_architect on public.project
  for update to authenticated
  using (private.has_role(org_id, array['architect']))
  with check (private.has_role(org_id, array['architect']));

-- RLS no restringe columnas y el grant de UPDATE es el mismo para todo `authenticated`: este
-- disparador impide que un arquitecto cambie otra columna que settings. Sin sesión de usuario
-- (migraciones, seed, service_role del servidor y de los workers) no aplica, igual que
-- membership_guard_own. SECURITY DEFINER porque service_role no tiene USAGE en el esquema private.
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
     and (to_jsonb(new) - 'settings') is distinct from (to_jsonb(old) - 'settings') then
    raise exception 'el arquitecto solo puede cambiar project.settings (proyecto %)', old.id
      using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function private.guard_architect_project_update() from public;

create trigger project_guard_architect_update
  before update on public.project
  for each row execute function private.guard_architect_project_update();

-- ── 2. Bucket sources: límite y tipos (D35) ───────────────────────────────────
-- Mismos valores que SOURCE_MAX_BYTES y SOURCE_ALLOWED_MIME_TYPES
-- (apps/web/lib/projects/source-files.ts). Si cambian, cambian los dos y sus pruebas.
-- Sin application/octet-stream: quien suba un DXF o DWG declara uno de sus tipos (p. ej.
-- image/vnd.dxf) aunque el navegador lo entregue como octet-stream. La app además revisa la firma.
-- Upsert como en 20261209120400_storage.sql: el bucket ya existe.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sources',
  'sources',
  false,
  52428800,
  array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
    'application/dxf',
    'application/x-dxf',
    'image/vnd.dxf',
    'application/acad',
    'application/x-acad',
    'application/x-dwg',
    'image/vnd.dwg'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
