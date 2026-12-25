-- Generado por supabase/scripts/build-package.ts. No editar a mano.
--
-- SOLO AGREGA. Una tabla nueva para las cuentas de los portales de proveedores. La clave se guarda
-- cifrada, y cada persona ve solo la suya. La llave que la abre está en el computador de la app, no aquí.
-- No borra ni cambia planos, versiones, personas ni archivos; al final lo comprueba solo.
--
-- PARA APLICAR: pegar este archivo entero en el SQL Editor de Supabase y tocar Run.
-- Es todo o nada: si algo falla, la base queda exactamente como estaba. Se puede pegar de nuevo: lo que
-- ya está aplicado se salta.

begin;

do $check$
declare
  v_missing text;
  v_other text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'Esta base no es la de ArquiAgent. No se cambió nada.';
  end if;
  select string_agg(needed, ', ' order by needed) into v_missing
  from unnest(array['20261209120000', '20261209120100', '20261209120200', '20261209120300', '20261209120400', '20261211120000', '20261211121000', '20261211220000', '20261211233127', '20261222100000', '20261222100100', '20261222100200', '20261222110000', '20261222120000', '20261222130000', '20261222140000', '20261222160000', '20261222170000', '20261223120000']) as needed
  where needed not in (select version from supabase_migrations.schema_migrations);
  if v_missing is not null then
    raise exception 'Faltan cambios anteriores (%): se pega primero etapa-0-aplicar.sql. No se cambió nada.', v_missing;
  end if;
  select string_agg(version, ', ' order by version) into v_other
  from supabase_migrations.schema_migrations
  where version > '20261223120000' and version not in ('20261223150000');
  if v_other is not null then
    raise exception 'La base ya tiene cambios que este archivo no conoce (%). No se cambió nada.', v_other;
  end if;
  perform set_config('arquiagent.before', (select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text), true);
end
$check$;

-- ════ 20261223150000_supplier_account.sql ════
do $arq_run$
declare
  v_sql text := $arq$-- Cuentas de portales de proveedores: con qué usuario y clave entra la app a traer equipos.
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
  with check (user_id = auth.uid() and private.has_role(org_id, array['architect', 'admin']));$arq$;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261223150000') then
    return;
  end if;
  execute v_sql;
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values ('20261223150000', 'supplier_account', array[v_sql]);
end
$arq_run$;

do $check$
declare
  v_open text;
begin
  if (select jsonb_build_object(
    'planos', (select count(*) from public.project),
    'versiones', (select count(*) from public.revision),
    'propuestas', (select count(*) from public.proposal),
    'personas', (select count(*) from public.membership),
    'archivos', (select count(*) from storage.objects)
  )::text) <> current_setting('arquiagent.before') then
    raise exception 'Cambió la cantidad de planos, personas o archivos. No se guardó nada: vuelve a intentarlo.';
  end if;
  select string_agg(oid::regclass::text, ', ') into v_open
  from pg_catalog.pg_class
  where relkind = 'r' and not relrowsecurity
    and relnamespace::regnamespace::text in ('public', 'private', 'levanta');
  if v_open is not null then
    raise exception 'Quedaron tablas sin protección: %. No se guardó nada.', v_open;
  end if;
end
$check$;

commit;

select 'LISTO: ' || count(*) || ' migraciones aplicadas' as resultado
from supabase_migrations.schema_migrations;
