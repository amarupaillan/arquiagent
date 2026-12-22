-- Librería de equipos, muebles y lámparas, y su buscador. Encargo: docs/partes/libreria-servidor.md.
-- Migración nueva: amplía `asset` y `catalog_item` (W09) y no edita las anteriores.
-- Independiente de las migraciones de Levanta (20261222100000 a 100200): no comparten tablas, buckets
-- ni nombres de políticas, y pueden aplicarse en cualquier orden.

-- Bloqueo breve sobre tablas en uso: si la app está ocupada, falla y se repite.
set local lock_timeout = '5s';

-- ── 1. De dónde viene un archivo ─────────────────────────────
-- Página donde el sitio dice qué se puede hacer con lo que publica.
alter table public.asset
  add column license_url text check (license_url ~ '^https://' and length(license_url) <= 2048),
  add constraint asset_id_org_key unique (id, org_id);

grant insert (license_url), update (license_url) on public.asset to authenticated;

-- ── 2. Producto ──────────────────────────────────────────────
alter table public.catalog_item
  add column name text check (length(btrim(name)) between 1 and 120),
  add column family text not null default 'equipment'
    check (family in ('equipment', 'furniture', 'lighting', 'decoration')),
  add column mount text check (mount in ('floor', 'counter', 'wall', 'ceiling')),
  add column photo_asset_id uuid,
  -- La frase de la página de donde salieron las medidas. Sin ella, las puso una persona.
  add column dims_source text check (length(dims_source) <= 500),
  -- Lo que identifica al producto en su fuente: guardarlo dos veces deja uno solo.
  add column source_key text check (length(source_key) between 1 and 2200),
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add constraint catalog_item_photo_fkey
    foreign key (photo_asset_id, org_id) references public.asset (id, org_id),
  add constraint catalog_item_source_key unique (org_id, source_key),
  -- `not valid`: rige para lo nuevo y no revisa lo que ya estaba.
  add constraint catalog_item_dims_mm check (
    dims_mm is null
    or (
      jsonb_typeof(dims_mm) = 'object'
      and coalesce(jsonb_typeof(dims_mm -> 'w') = 'number' and (dims_mm ->> 'w')::numeric between 1 and 15000, false)
      and coalesce(jsonb_typeof(dims_mm -> 'd') = 'number' and (dims_mm ->> 'd')::numeric between 1 and 15000, false)
      and coalesce(jsonb_typeof(dims_mm -> 'h') = 'number' and (dims_mm ->> 'h')::numeric between 1 and 15000, false)
    )
  ) not valid;

create index catalog_item_photo_idx on public.catalog_item (photo_asset_id);
create index catalog_item_created_by_idx on public.catalog_item (created_by);

-- El autor lo pone la base: no hay permiso para escribir created_by.
grant insert (name, family, mount, photo_asset_id, dims_source, source_key)
  on public.catalog_item to authenticated;
grant update (name, family, mount, photo_asset_id, dims_source)
  on public.catalog_item to authenticated;
grant delete on public.catalog_item to authenticated;

-- El arquitecto guarda lo que elige, siempre como borrador. Confirmarlo sigue igual que en W09.
create policy catalog_item_insert_architect on public.catalog_item
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and status = 'draft'
    and confirmed_by is null
  );

-- Sacar de la librería. Lo ya puesto en un plano conserva su nombre y sus medidas.
create policy catalog_item_delete_draft on public.catalog_item
  for delete to authenticated
  using (
    private.has_role(org_id, array['architect', 'operator', 'admin'])
    and status = 'draft'
  );

-- ── 3. Archivos del producto ─────────────────────────────────
-- D39: la licencia declarada queda por confirmar, así que el arquitecto solo agrega provisionales.
create policy asset_insert_architect on public.asset
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and kind in ('model', 'photo', 'datasheet')
    and provisional
  );

create policy storage_insert_library on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'assets'
    and private.valid_storage_name(name)
    and private.has_role(private.storage_org(name), array['architect'])
    and split_part(name, '/', 2) = 'library'
  );

-- El tope del código (MODEL_MAX en apps/web/lib/library/store.ts), también para quien suba directo.
update storage.buckets set file_size_limit = 52428800 where id = 'assets';

-- ── 4. Sitios que el buscador puede abrir (D20) ──────────────
-- El arquitecto permite un sitio nuevo con un toque, y lleva la lista de empresas donde se busca: una
-- empresa es un sitio del catálogo con nombre. Puede ponerle nombre y quitarlo, y quitarlo también deja
-- de permitirlo. Los sitios para otra cosa siguen siendo de operator y admin.
alter table public.source_allowlist
  add column name text check (length(btrim(name)) between 1 and 60),
  add constraint source_allowlist_domain
    check (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') not valid;

create policy source_allowlist_insert_architect on public.source_allowlist
  for insert to authenticated
  with check (private.has_role(org_id, array['architect']) and purpose = 'catalog');

create policy source_allowlist_update_architect on public.source_allowlist
  for update to authenticated
  using (private.has_role(org_id, array['architect']) and purpose = 'catalog')
  with check (private.has_role(org_id, array['architect']) and purpose = 'catalog');

create policy source_allowlist_delete_architect on public.source_allowlist
  for delete to authenticated
  using (private.has_role(org_id, array['architect']) and purpose = 'catalog');

-- ── 5. Búsquedas ─────────────────────────────────────────────
-- Lo que se encontró, para que al elegir una opción el servidor no dependa de lo que mande la pantalla.
create table public.library_search (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  query text not null check (length(btrim(query)) between 1 and 300),
  candidates jsonb not null default '[]',
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(candidates) = 'array' and octet_length(candidates::text) <= 262144)
);

create index library_search_org_idx on public.library_search (org_id, created_at);
create index library_search_created_by_idx on public.library_search (created_by);

alter table public.library_search enable row level security;
revoke all on public.library_search from anon, authenticated, agent_role;
grant select, insert, update, delete on public.library_search to service_role;
grant select on public.library_search to authenticated;
grant insert (org_id, query, candidates) on public.library_search to authenticated;
grant update (candidates) on public.library_search to authenticated;

create policy library_search_select on public.library_search
  for select to authenticated
  using (private.is_member(org_id));

create policy library_search_insert on public.library_search
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));

create policy library_search_update_own on public.library_search
  for update to authenticated
  using (
    created_by = (select auth.uid())
    and private.has_role(org_id, array['architect', 'operator', 'admin'])
  )
  with check (private.has_role(org_id, array['architect', 'operator', 'admin']));
