-- Cuentas de la empresa en los portales de proveedores. Plan: docs/partes/libreria-cuentas.md.
--
-- Solo agrega tablas. No depende de las etiquetas de la librería ni de la cotización, y puede ir antes o
-- después de ellas. La fecha reservada (20261222150000) quedaba antes que otras migraciones ya escritas.
--
-- La clave nunca queda legible aquí: llega cifrada desde el servidor, y la llave del cifrado vive fuera
-- de la base. Ni la persona que la escribió puede volver a leerla.

set local lock_timeout = '5s';

-- ── 1. La cuenta: lo que se puede mostrar ────────────────────
create table public.supplier_account (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  site text not null
    check (site ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and length(site) <= 253),
  -- Cómo le fue la última vez. `new`: sin probar. `tried`: se mandó la clave y no se supo si entró.
  state text not null default 'new' check (state in ('new', 'tried', 'ok', 'rejected', 'code', 'captcha')),
  -- Única página donde se escribe la clave, y por dónde parte el recorrido.
  login_url text check (login_url ~ '^https://' and length(login_url) <= 2048),
  catalog_url text check (catalog_url ~ '^https?://' and length(catalog_url) <= 2048),
  -- Quién dijo que las condiciones del sitio permiten bajar sus archivos, y cuándo.
  terms_by uuid references auth.users on delete set null,
  terms_at timestamptz,
  -- Quién dio el permiso escrito, si el sitio lo exige: "correo de Ana Soto, 5 de enero".
  permission_note text check (length(btrim(permission_note)) between 8 and 500),
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, site),
  check (permission_note is null or terms_at is not null)
);

comment on table public.supplier_account is
  'Cuenta de la empresa en el portal de un proveedor. La clave va cifrada en supplier_account_secret.';

create index supplier_account_terms_by_idx on public.supplier_account (terms_by);

-- El sitio y la organización no cambian, tampoco para el servidor: la clave terminaría en otro portal.
create function private.guard_supplier_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.site <> old.site or new.org_id <> old.org_id or new.id <> old.id then
    raise exception 'el sitio de una cuenta no se cambia' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function private.guard_supplier_account()
  from public, anon, authenticated, service_role;

create trigger supplier_account_guard
  before update on public.supplier_account
  for each row execute function private.guard_supplier_account();

-- ── 2. La clave, cifrada ─────────────────────────────────────
create table public.supplier_account_secret (
  account_id uuid primary key references public.supplier_account on delete cascade,
  -- Usuario y clave juntos (AES-256-GCM), atados a su organización y a su sitio.
  sealed text not null check (length(sealed) between 24 and 4096),
  updated_at timestamptz not null default now()
);

comment on table public.supplier_account_secret is
  'Texto cifrado. Solo lo lee el servidor; la llave no está en la base.';

-- ── 3. Qué pasó con cada cuenta ──────────────────────────────
-- Sin referencia a la cuenta: quitarla no borra la historia. Nunca guarda el usuario del portal ni el
-- error tal como vino.
create table public.supplier_account_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  site text not null check (length(site) <= 253),
  event text not null check (event in (
    'saved', 'disconnected', 'terms', 'ok', 'rejected', 'code', 'captcha'
  )),
  user_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create index supplier_account_log_org_idx
  on public.supplier_account_log (org_id, site, created_at desc);
create index supplier_account_log_user_idx on public.supplier_account_log (user_id);

-- ── 4. Permisos ──────────────────────────────────────────────
alter table public.supplier_account enable row level security;
alter table public.supplier_account_secret enable row level security;
alter table public.supplier_account_log enable row level security;

revoke all on public.supplier_account, public.supplier_account_secret, public.supplier_account_log
  from anon, authenticated, agent_role, service_role;

-- Las personas solo miran. Todo lo escribe el servidor, después de revisar su sesión y su rol.
grant select on public.supplier_account, public.supplier_account_log to authenticated;

create policy supplier_account_select on public.supplier_account
  for select to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

create policy supplier_account_log_select on public.supplier_account_log
  for select to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

-- El secreto no tiene políticas: ninguna persona llega a él. El registro solo se agrega.
grant select, insert, update on public.supplier_account to service_role;
grant select, insert, delete on public.supplier_account_secret to service_role;
grant select, insert on public.supplier_account_log to service_role;
