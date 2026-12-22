-- Arreglos del análisis del 2026-12-22 (docs/pendientes/migraciones-2026-12-22.md).
-- Va después de 20261222110000_library.sql.

set local lock_timeout = '5s';

-- ── 1. Borrar la cuenta de quien creó un producto confirmado ─
-- Al borrar una cuenta, catalog_item.created_by queda vacío. El disparador de W09 rechazaba ese cambio en
-- un producto confirmado y la cuenta no se podía borrar. Ahora deja pasar solo eso: que el autor se
-- vacíe y nada más. Todo lo demás de un producto confirmado sigue sin poder cambiarse.
create or replace function private.guard_confirmed_catalog()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'confirmed'
     and not (
       new.created_by is null
       and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by'
     ) then
    raise exception 'el ítem de catálogo % ya está confirmado y es inmutable', old.id using errcode = '42501';
  end if;
  return new;
end
$$;

-- ── 2. Las reglas nuevas también valen para lo que ya estaba ─
-- La librería las creó `not valid` para no revisar filas antiguas. No hay ninguna, así que se cierran.
alter table public.catalog_item validate constraint catalog_item_dims_mm;
alter table public.source_allowlist validate constraint source_allowlist_domain;

-- ── 3. Licencias de una lista cerrada ────────────────────────
-- Aprobar una escena exige que sus archivos tengan licencia. El arquitecto ahora registra archivos, y sin
-- esta lista bastaba con escribir cualquier cosa. Es la misma que ya rige para los agentes. Otra
-- licencia la registran operator y admin.
drop policy asset_insert_architect on public.asset;
create policy asset_insert_architect on public.asset
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect'])
    and kind in ('model', 'photo', 'datasheet')
    and provisional
    and license in ('CC0', 'CC-BY-4.0', 'manufacturer')
  );

-- ── 4. Un agente no firma por una persona ────────────────────
-- created_by toma auth.uid(), y un login de agente puede fijar ese dato en su sesión. Lo que crea un
-- agente queda sin autor.
drop policy agent_catalog_item_insert on public.catalog_item;
create policy agent_catalog_item_insert on public.catalog_item
  for insert to agent_role
  with check (
    org_id = private.agent_org_id()
    and status = 'draft'
    and confirmed_by is null
    and created_by is null
  );

-- ── 5. Aviso crítico del panel ───────────────────────────────
-- Ningún rol de la app tiene permiso sobre esta tabla. Con RLS y sin políticas queda cerrada dos veces.
-- private.agent_org_id() la sigue leyendo: corre como postgres, que es el dueño.
alter table private.agent_org_binding enable row level security;
