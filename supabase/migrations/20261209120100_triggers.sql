-- W09 · Disparadores de integridad (docs/DATA_MODEL.md, "Reglas que la base hace cumplir").
-- Todas las funciones: set search_path = '' y nombres calificados. Ninguna confía en claims editables:
-- la identidad es auth.uid() y el rol sale de public.membership.

create schema if not exists private;

-- ── Coherencia de organización ───────────────────────────────
-- Una fila no puede apuntar a un proyecto, revisión, asset, lote u otro registro de OTRA organización.
-- Así un agente con org X no puede enlazar datos de org Y aunque tenga INSERT.
create or replace function private.enforce_same_org_refs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_key text;
  v_table text;
  v_id uuid;
  v_ok boolean;
begin
  foreach v_key in array array[
    'project_id', 'revision_id', 'scene_revision_id', 'resulting_revision_id', 'parent_id',
    'intent_id', 'batch_id', 'datasheet_asset_id', 'model_asset_id'
  ]
  loop
    v_id := nullif(v_row ->> v_key, '')::uuid;
    continue when v_id is null;
    v_table := case v_key
      when 'project_id' then 'project'
      when 'revision_id' then 'revision'
      when 'scene_revision_id' then 'revision'
      when 'resulting_revision_id' then 'revision'
      when 'parent_id' then 'revision'
      when 'intent_id' then 'intent'
      when 'batch_id' then 'render_batch'
      else 'asset'
    end;
    execute format(
      'select exists (select 1 from public.%I t where t.id = $1 and t.org_id = $2)',
      v_table
    )
    into v_ok
    using v_id, new.org_id;
    if not coalesce(v_ok, false) then
      raise exception '%=% no pertenece a la organización %', v_key, v_id, new.org_id
        using errcode = '42501';
    end if;
  end loop;
  return new;
end
$$;

-- ── Inmutabilidad de revisiones ──────────────────────────────
create or replace function private.forbid_revision_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'la revisión % no se puede borrar: las revisiones son inmutables', old.id
    using errcode = '42501';
end
$$;

create or replace function private.forbid_revision_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'las revisiones no se pueden truncar' using errcode = '42501';
end
$$;

-- Solo status, stale y los campos de aprobación pueden cambiar. Aprobar exige architect o admin
-- de la organización de la revisión, según auth.uid(). El rol de agente no tiene uid: no aprueba.
create or replace function private.guard_revision_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_asset_id uuid;
  v_ref text;
begin
  if (new.id, new.org_id, new.project_id, new.kind, new.seq, new.parent_id, new.based_on,
      new.doc, new.ops, new.created_by, new.created_at)
     is distinct from
     (old.id, old.org_id, old.project_id, old.kind, old.seq, old.parent_id, old.based_on,
      old.doc, old.ops, old.created_by, old.created_at)
  then
    raise exception 'revisión % inmutable: solo status, stale y la aprobación pueden cambiar', old.id
      using errcode = '42501';
  end if;

  if old.status = 'approved' and new.status <> 'approved' then
    raise exception 'la revisión % aprobada es terminal', old.id using errcode = '42501';
  end if;

  if new.status = 'approved' and old.status <> 'approved' then
    if v_uid is null or not exists (
      select 1 from public.membership m
      where m.org_id = old.org_id and m.user_id = v_uid and m.role in ('architect', 'admin')
    ) then
      raise exception 'solo un arquitecto o administrador de la organización puede aprobar'
        using errcode = '42501';
    end if;

    -- Licencia obligatoria: toda cadena del documento que mencione "asset:" (sin importar
    -- mayúsculas, espacios o separadores) y todo nodes[].asset_id deben resolver a un uuid de un
    -- asset de la misma organización con licencia. Lo que no resuelve a uuid falla (cerrado).
    -- El formato "asset:tex_41" de PLAN A9 no resuelve: ver decisiones pendientes del PR.
    if old.kind = 'scene' then
      for v_ref in
        select v #>> '{}' from jsonb_path_query(new.doc, 'lax $.**') as v
        where jsonb_typeof(v) = 'string' and (v #>> '{}') ~* 'asset\s*:'
        union all
        select v #>> '{}' from jsonb_path_query(new.doc, 'lax $.**.asset_id') as v
      loop
        v_asset_id := btrim(
          coalesce(substring(v_ref from '(?i)asset\s*:\s*(.*)$'), v_ref)
        )::uuid;
        if v_asset_id is null or not exists (
          select 1 from public.asset a
          where a.id = v_asset_id and a.org_id = old.org_id and length(btrim(a.license)) > 0
        ) then
          raise exception 'escena % referencia el asset % sin registro o sin licencia', old.id, v_asset_id
            using errcode = '23503';
        end if;
      end loop;
    end if;

    new.approved_by := v_uid;
    new.approved_at := now();
  elsif new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    raise exception 'los campos de aprobación solo los fija la aprobación' using errcode = '42501';
  end if;

  return new;
end
$$;

-- ── Obsolescencia ────────────────────────────────────────────
-- Al aprobar un plan o levantamiento, las escenas del mismo proyecto que se basaron en OTRA
-- revisión de ese tipo (la anterior) quedan stale y sus render_job en cola pasan a stale.
create or replace function private.mark_dependent_scenes_stale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  with marked as (
    update public.revision r
    set stale = true
    where r.project_id = new.project_id
      and r.kind = 'scene'
      and not r.stale
      and r.based_on ? new.kind::text
      and (r.based_on ->> new.kind::text)::uuid <> new.id
    returning r.id
  )
  update public.render_job j
  set status = 'stale'
  where j.status = 'queued'
    and j.scene_revision_id in (select id from marked);
  return null;
end
$$;

-- ── Membresía propia ─────────────────────────────────────────
-- Nadie crea, cambia ni quita su propia membresía (evita auto-promoción). Sin sesión de usuario
-- (migraciones, seed, servicio con service_role) no aplica: esos caminos son del operador.
create or replace function private.guard_own_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return coalesce(new, old);
  end if;
  if (tg_op = 'DELETE' and old.user_id = v_uid)
     or (tg_op = 'INSERT' and new.user_id = v_uid)
     or (tg_op = 'UPDATE' and (old.user_id = v_uid or new.user_id = v_uid)) then
    raise exception 'nadie puede crear, cambiar ni quitar su propia membresía' using errcode = '42501';
  end if;
  return coalesce(new, old);
end
$$;

-- ── Enlaces ──────────────────────────────────────────────────
create trigger revision_guard_update
  before update on public.revision
  for each row execute function private.guard_revision_update();

create trigger revision_forbid_delete
  before delete on public.revision
  for each row execute function private.forbid_revision_delete();

create trigger revision_forbid_truncate
  before truncate on public.revision
  for each statement execute function private.forbid_revision_truncate();

create trigger revision_mark_stale_on_approval
  after update of status on public.revision
  for each row
  when (old.status is distinct from new.status
    and new.status = 'approved'
    and new.kind in ('plan', 'survey'))
  execute function private.mark_dependent_scenes_stale();

create trigger membership_guard_own
  before insert or update or delete on public.membership
  for each row execute function private.guard_own_membership();

create trigger revision_same_org_refs
  before insert or update on public.revision
  for each row execute function private.enforce_same_org_refs();

create trigger stroke_same_org_refs
  before insert or update on public.stroke
  for each row execute function private.enforce_same_org_refs();

create trigger intent_same_org_refs
  before insert or update on public.intent
  for each row execute function private.enforce_same_org_refs();

create trigger proposal_same_org_refs
  before insert or update on public.proposal
  for each row execute function private.enforce_same_org_refs();

create trigger catalog_item_same_org_refs
  before insert or update on public.catalog_item
  for each row execute function private.enforce_same_org_refs();

create trigger job_same_org_refs
  before insert or update on public.job
  for each row execute function private.enforce_same_org_refs();

create trigger agent_task_same_org_refs
  before insert or update on public.agent_task
  for each row execute function private.enforce_same_org_refs();

create trigger render_job_same_org_refs
  before insert or update on public.render_job
  for each row execute function private.enforce_same_org_refs();

-- ── Referencias de revisión (based_on) ───────────────────────
-- Cada referencia apunta a una revisión de la misma organización y proyecto, del mismo tipo que la clave.
create or replace function private.guard_revision_based_on()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e record;
begin
  for e in
    select j.k, j.v from (
      select key as k, value #>> '{}' as v from jsonb_each(new.based_on)
    ) j
  loop
    if e.k not in ('plan', 'survey', 'scene') then
      raise exception 'based_on: tipo % no válido', e.k using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.revision r
      where r.id = e.v::uuid
        and r.org_id = new.org_id
        and r.project_id = new.project_id
        and r.kind::text = e.k
    ) then
      raise exception 'based_on.% = % no es una revisión de la misma organización y proyecto', e.k, e.v
        using errcode = '42501';
    end if;
  end loop;
  return new;
end
$$;

-- ── Catálogo confirmado: inmutable ───────────────────────────
-- Para cambiar un equipo confirmado se crea otro ítem. Excepción de admin con motivo: pendiente.
create or replace function private.guard_confirmed_catalog()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'confirmed' then
    raise exception 'el ítem de catálogo % ya está confirmado y es inmutable', old.id using errcode = '42501';
  end if;
  return new;
end
$$;

-- ── Tope de lote: solo sube mientras está en cola ────────────
create or replace function private.guard_batch_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.cap_usd > old.cap_usd and old.status <> 'queued' then
    raise exception 'el tope de un lote solo puede subir mientras está en cola (estado %)', old.status
      using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger revision_guard_based_on
  before insert on public.revision
  for each row execute function private.guard_revision_based_on();

create trigger catalog_item_guard_confirmed
  before update on public.catalog_item
  for each row execute function private.guard_confirmed_catalog();

create trigger render_batch_guard_cap
  before update on public.render_batch
  for each row execute function private.guard_batch_cap();


-- ── Actor de decisión (propuestas) ───────────────────────────
-- Cualquier estado distinto de pending (accepted, edited, rejected, superseded) lo fija quien decide:
-- decided_by debe ser auth.uid() de un architect o admin, y decided_at lo fija el disparador.
-- Mientras la propuesta está pending, decided_by y decided_at deben ser null.
-- Aplica a INSERT y a UPDATE. Un service_role o superusuario sin uid no puede marcar un estado decidido.
create or replace function private.guard_decided_proposal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' and old.status <> 'pending' then
    raise exception 'la propuesta % ya fue decidida (%) y es inmutable', old.id, old.status
      using errcode = '42501';
  end if;
  if new.status = 'pending' then
    if new.decided_by is not null or new.decided_at is not null then
      raise exception 'propuesta pendiente: decided_by y decided_at deben ser null'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if v_uid is null or new.decided_by is distinct from v_uid then
    raise exception 'la propuesta % la decide su autor: decided_by debe ser auth.uid()', new.id
      using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.membership m
    where m.org_id = new.org_id and m.user_id = v_uid and m.role in ('architect', 'admin')
  ) then
    raise exception 'solo un arquitecto o administrador decide una propuesta' using errcode = '42501';
  end if;
  new.decided_at := now();
  return new;
end
$$;

-- ── Actor de confirmación (catálogo) ─────────────────────────
-- Confirmar (en INSERT o en UPDATE): confirmed_by debe ser auth.uid() y ese usuario debe ser
-- architect o admin de la organización.
create or replace function private.guard_catalog_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') then
    if v_uid is null or new.confirmed_by is distinct from v_uid then
      raise exception 'el ítem % se confirma con confirmed_by = auth.uid()', new.id using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.membership m
      where m.org_id = new.org_id and m.user_id = v_uid and m.role in ('architect', 'admin')
    ) then
      raise exception 'solo un arquitecto o administrador confirma un ítem de catálogo' using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;

create trigger catalog_item_guard_confirmation
  before insert or update on public.catalog_item
  for each row execute function private.guard_catalog_confirmation();

-- ── Borrador: sin confirmed_by ───────────────────────────────
create or replace function private.guard_catalog_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'draft' and new.confirmed_by is not null then
    raise exception 'un ítem en borrador no tiene confirmed_by (ítem %)', new.id using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger catalog_item_guard_draft
  before insert or update on public.catalog_item
  for each row execute function private.guard_catalog_draft();

create trigger proposal_guard_decided
  before insert or update on public.proposal
  for each row execute function private.guard_decided_proposal();
