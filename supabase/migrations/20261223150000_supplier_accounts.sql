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
  -- `missing`: sin clave. `untested`: con clave, sin usar. Los escribe el servidor.
  status text not null default 'missing'
    check (status in ('missing', 'untested', 'connected', 'rejected')),
  -- Si los términos del portal dejan bajar archivos. Lo marca una persona, después de leerlos.
  terms text not null default 'unreviewed' check (terms in ('unreviewed', 'allowed', 'forbidden')),
  terms_url text check (terms_url ~ '^https://' and length(terms_url) <= 2048),
  -- Dónde está el permiso escrito de la empresa, si hace falta: "correo de Ana Soto, 5 de enero".
  permission_note text check (length(btrim(permission_note)) between 8 and 500),
  terms_by uuid references auth.users on delete set null,
  terms_at timestamptz,
  last_used_at timestamptz,
  -- Desde cuándo hay una visita en curso. Una sola a la vez por cuenta.
  busy_since timestamptz,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, site),
  unique (id, org_id),
  check (terms <> 'allowed' or (terms_url is not null and terms_at is not null))
);

comment on table public.supplier_account is
  'Cuenta de la empresa en el portal de un proveedor. La clave va cifrada en supplier_account_secret.';

create index supplier_account_terms_by_idx on public.supplier_account (terms_by);
create index supplier_account_created_by_idx on public.supplier_account (created_by);

-- El sitio y la organización no cambian, tampoco para el servidor: la clave terminaría escrita en otro
-- portal. Quién revisó los términos y cuándo lo pone la base.
create function private.guard_supplier_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.site <> old.site or new.org_id <> old.org_id or new.id <> old.id then
      raise exception 'el sitio de una cuenta no se cambia' using errcode = '42501';
    end if;
    if new.terms is distinct from old.terms
       or new.terms_url is distinct from old.terms_url
       or new.permission_note is distinct from old.permission_note then
      new.terms_by := auth.uid();
      new.terms_at := now();
    end if;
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
  -- Usuario y clave juntos, en base64 (AES-256-GCM). Atados a su organización, sitio y cuenta.
  sealed text not null check (length(sealed) between 24 and 4096),
  -- Con qué llave se cifró: su huella, no la llave.
  key_id text not null check (key_id ~ '^[0-9a-f]{16}$'),
  updated_at timestamptz not null default now()
);

comment on table public.supplier_account_secret is
  'Texto cifrado. Solo lo lee el servidor; la llave no está en la base.';

-- ── 3. Qué pasó con cada cuenta ──────────────────────────────
-- Sin referencia a la cuenta: desconectarla no borra la historia. Nunca guarda el usuario del portal ni
-- el error tal como vino.
create table public.supplier_account_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.org on delete cascade,
  site text not null check (length(site) <= 253),
  event text not null check (event in (
    'saved', 'disconnected', 'visited', 'signed_in', 'rejected', 'captcha', 'code_missed', 'failed'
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

-- La persona crea la cuenta, marca los términos y la desconecta. El estado lo escribe el servidor.
grant select on public.supplier_account to authenticated;
grant insert (org_id, site) on public.supplier_account to authenticated;
grant update (terms, terms_url, permission_note) on public.supplier_account to authenticated;
grant delete on public.supplier_account to authenticated;

create policy supplier_account_select on public.supplier_account
  for select to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

create policy supplier_account_insert on public.supplier_account
  for insert to authenticated
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy supplier_account_update on public.supplier_account
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']))
  with check (private.has_role(org_id, array['architect', 'admin']));

create policy supplier_account_delete on public.supplier_account
  for delete to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

grant select on public.supplier_account_log to authenticated;

create policy supplier_account_log_select on public.supplier_account_log
  for select to authenticated
  using (private.has_role(org_id, array['architect', 'admin']));

-- El servidor. El secreto no tiene políticas: nadie más llega a él. El registro solo se agrega.
grant select, update (status, last_used_at, busy_since) on public.supplier_account to service_role;
grant select, insert, update, delete on public.supplier_account_secret to service_role;
grant select, insert on public.supplier_account_log to service_role;
