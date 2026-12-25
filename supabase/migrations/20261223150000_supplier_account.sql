-- Cuentas de portales de proveedores: con qué usuario y clave entra la app a traer equipos.
--
-- La base solo guarda el texto cifrado. Lo cifra y lo abre el servidor de la app (AES-256-GCM), con una
-- llave que vive fuera de aquí: una copia de la base, o quien la mire desde Supabase, no puede leerlo.
-- El sello va atado a la organización, a la persona, al sitio y a la página de ingreso: si alguien
-- cambia una de esas columnas, no se abre y la clave no se escribe en ninguna parte.
--
-- Una fila por persona: cada quien ve, cambia y borra solo la suya, tampoco un admin ve la de otro.
-- Los servicios no entran. Al sacar la empresa de la lista se borran las cuentas de todos.

set local lock_timeout = '5s';

create table public.supplier_account (
  org_id uuid not null references public.org on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  site text not null,
  -- Dónde se escribe la clave, y en ninguna otra parte.
  login text check (login ~ '^https://' and length(login) <= 2000),
  -- Por dónde parte el recorrido.
  catalog text check (catalog ~ '^https?://' and length(catalog) <= 2000),
  secret jsonb,
  state text not null default 'new'
    check (state in ('new', 'tried', 'ok', 'rejected', 'code', 'captcha')),
  saved_at timestamptz,
  used_at timestamptz,
  -- Cuándo dijo esta persona que las condiciones del sitio permiten traer sus fichas.
  terms_at timestamptz,
  -- Quién dio el permiso escrito y cuándo, si ese sitio lo exige (True).
  permission text check (length(permission) between 8 and 500),
  primary key (org_id, user_id, site),
  foreign key (org_id, site) references public.source_allowlist (org_id, domain) on delete cascade,
  -- Solo la forma cifrada: por error no entra una clave escrita tal cual.
  constraint supplier_account_sealed check (
    secret is null
    or (
      jsonb_typeof(secret) = 'object'
      and secret ?& array['v', 'iv', 'tag', 'data']
      and secret - array['v', 'iv', 'tag', 'data'] = '{}'::jsonb
      and octet_length(secret::text) <= 8192
    )
  ),
  constraint supplier_account_whole check ((secret is null) = (login is null))
);

comment on table public.supplier_account is
  'Cuentas de portales de proveedores. `secret` va cifrado por la app; la llave no está en la base.';

-- Claves foráneas: sin índice, borrar una empresa o una persona recorre toda la tabla.
create index supplier_account_site_idx on public.supplier_account (org_id, site);
create index supplier_account_user_idx on public.supplier_account (user_id);

-- ── Permisos ─────────────────────────────────────────────────
alter table public.supplier_account enable row level security;
revoke all on public.supplier_account from public, anon, authenticated, agent_role, service_role;

grant select, delete on public.supplier_account to authenticated;
-- La persona la pone la base.
grant insert (org_id, site, login, catalog, secret, state, saved_at, used_at, terms_at, permission)
  on public.supplier_account to authenticated;
grant update (login, catalog, secret, state, saved_at, used_at, terms_at, permission)
  on public.supplier_account to authenticated;

create policy supplier_account_own on public.supplier_account
  for all to authenticated
  using (user_id = auth.uid() and private.has_role(org_id, array['architect', 'admin']))
  with check (user_id = auth.uid() and private.has_role(org_id, array['architect', 'admin']));
