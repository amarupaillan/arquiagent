-- W09 · RLS, grants explícitos y vistas de costos.
-- Matriz de permisos (propuesta, pendiente de confirmar con el dueño; ver PR):
--   viewer     lee su organización. No escribe. No ve costos.
--   architect  escribe planos, levantamiento, tinta, intenciones y escenas. Acepta propuestas
--              y aprueba revisiones.
--   operator   proyectos, catálogo, assets, renders (cola y cancelación), costos y ajustes.
--              No aprueba revisiones ni acepta propuestas.
--   admin      todo lo anterior, más membership y organización.
-- Costos: columnas de costo sin grant para authenticated; se leen por vistas que filtran por rol.

-- ── Helpers de autorización ──────────────────────────────────
-- security definer: leen membership sin disparar RLS (evita recursión). Siempre con search_path vacío.
create or replace function private.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membership m
    where m.org_id = p_org and m.user_id = auth.uid()
  )
$$;

create or replace function private.has_role(p_org uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membership m
    where m.org_id = p_org
      and m.user_id = auth.uid()
      and m.role::text = any (p_roles)
  )
$$;

-- Organización del agente. NO se lee de un GUC (app.org_id): cualquier sesión puede fijar un GUC
-- con SET, así que no es frontera de confianza. Se lee de private.agent_org_binding, asociado al
-- LOGIN de la sesión (session_user). session_user no cambia con SET ROLE, y un rol de app no puede
-- escribir la tabla. Sin fila para el login, la función devuelve null y no hay filas (falla cerrado).
create table private.agent_org_binding (
  role_name name primary key,
  org_id uuid not null references public.org on delete cascade
);

revoke all on private.agent_org_binding from public, anon, authenticated, agent_role;

create or replace function private.agent_org_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.org_id from private.agent_org_binding b where b.role_name = session_user
$$;

-- Organización de una ruta de Storage "<org_uuid>/...". Null si la ruta no empieza con un uuid.
create or replace function private.storage_org(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
      then substring(p_name from 1 for 36)::uuid
  end
$$;

-- Nombre de objeto de Storage válido: "<org_uuid>/..." con segmentos no vacíos, sin "." ni "..",
-- y sin barra final. Mismo criterio que el CHECK de asset.storage_path.
create or replace function private.valid_storage_name(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/([^/]+/)*[^/]+$'
    and p_name !~ '(^|/)\.\.?(/|$)'
$$;

revoke all on all functions in schema private from public;
grant usage on schema private to authenticated, agent_role;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.has_role(uuid, text[]) to authenticated;
grant execute on function private.agent_org_id() to agent_role;
grant execute on function private.storage_org(text) to authenticated;
grant execute on function private.valid_storage_name(text) to authenticated;

-- ── Sin acceso por defecto ───────────────────────────────────
-- Supabase concede privilegios por defecto a anon y authenticated; aquí se quitan todos y
-- cada permiso se vuelve a conceder explícitamente más abajo.
alter default privileges in schema public revoke all on tables from anon, authenticated, agent_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, agent_role;
alter default privileges in schema public revoke all on functions from public;

revoke all on all tables in schema public from anon, authenticated, agent_role;
revoke all on all sequences in schema public from anon, authenticated, agent_role;
revoke all on all functions in schema public from public, anon;
revoke all on schema public from anon;
grant usage on schema public to authenticated, agent_role, service_role;

-- service_role: servidor y workers. Tiene BYPASSRLS (ver migración de esquema); nunca va al navegador.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ── Activar RLS en todas las tablas ──────────────────────────
alter table public.org enable row level security;
alter table public.membership enable row level security;
alter table public.project enable row level security;
alter table public.revision enable row level security;
alter table public.stroke enable row level security;
alter table public.intent enable row level security;
alter table public.proposal enable row level security;
alter table public.asset enable row level security;
alter table public.catalog_item enable row level security;
alter table public.source_allowlist enable row level security;
alter table public.job enable row level security;
alter table public.agent_task enable row level security;
alter table public.agent_action_log enable row level security;
alter table public.render_batch enable row level security;
alter table public.render_job enable row level security;
alter table public.cost_ledger enable row level security;
alter table public.budget enable row level security;

-- ── org ──────────────────────────────────────────────────────
grant select on public.org to authenticated;
grant update (name) on public.org to authenticated;

create policy org_select on public.org
  for select to authenticated
  using (private.is_member(id));

create policy org_update_admin on public.org
  for update to authenticated
  using (private.has_role(id, array['admin']))
  with check (private.has_role(id, array['admin']));

-- ── membership (solo admin; el disparador impide tocar la propia) ──
grant select on public.membership to authenticated;
grant insert (org_id, user_id, role, display_name) on public.membership to authenticated;
grant update (role, display_name) on public.membership to authenticated;
grant delete on public.membership to authenticated;

create policy membership_select on public.membership
  for select to authenticated
  using (private.is_member(org_id));

create policy membership_admin_insert on public.membership
  for insert to authenticated
  with check (private.has_role(org_id, array['admin']));

create policy membership_admin_update on public.membership
  for update to authenticated
  using (private.has_role(org_id, array['admin']))
  with check (private.has_role(org_id, array['admin']));

create policy membership_admin_delete on public.membership
  for delete to authenticated
  using (private.has_role(org_id, array['admin']));

-- ── project (operator y admin escriben; borrar solo admin) ───
grant select on public.project to authenticated;
grant insert (org_id, name, client_name, address, phase, settings, created_by) on public.project to authenticated;
grant update (name, client_name, address, phase, settings) on public.project to authenticated;
grant delete on public.project to authenticated;

create policy project_select on public.project
  for select to authenticated
  using (private.is_member(org_id));

create policy project_insert_operator on public.project
  for insert to authenticated
  with check (
    private.has_role(org_id, array['operator', 'admin'])
    and created_by = auth.uid()
  );

create policy project_update_operator on public.project
  for update to authenticated
  using (private.has_role(org_id, array['operator', 'admin']))
  with check (private.has_role(org_id, array['operator', 'admin']));

create policy project_delete_admin on public.project
  for delete to authenticated
  using (private.has_role(org_id, array['admin']));

-- ── revision (architect y admin crean; aprobar lo valida el disparador) ──
grant select on public.revision to authenticated;
grant insert (org_id, project_id, kind, seq, parent_id, based_on, doc, ops, created_by) on public.revision to authenticated;
grant update (status) on public.revision to authenticated;

create policy revision_select on public.revision
  for select to authenticated
  using (private.is_member(org_id));

create policy revision_insert_architect on public.revision
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and created_by = auth.uid()
    and status = 'draft'
  );

-- Cambiar status (incluida la aprobación) solo arquitecto o admin. El disparador valida la transición.
create policy revision_update_architect on public.revision
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']))
  with check (private.has_role(org_id, array['architect', 'admin']));

-- Sin política de DELETE: ningún rol borra revisiones (además lo impide un disparador).

-- ── stroke (tinta original; no se edita ni se borra) ─────────
grant select on public.stroke to authenticated;
grant insert (org_id, project_id, surface, points, tool, created_by) on public.stroke to authenticated;

create policy stroke_select on public.stroke
  for select to authenticated
  using (private.is_member(org_id));

create policy stroke_insert_architect on public.stroke
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and created_by = auth.uid()
  );

-- ── intent (no se edita ni se borra) ─────────────────────────
grant select on public.intent to authenticated;
grant insert (org_id, project_id, revision_id, surface, stroke_ids, transcript, selected_entity_ids, snapshot_path, created_by) on public.intent to authenticated;

create policy intent_select on public.intent
  for select to authenticated
  using (private.is_member(org_id));

create policy intent_insert_architect on public.intent
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and created_by = auth.uid()
  );

-- ── proposal (costo oculto; decide solo architect/admin) ─────
-- cost_usd no tiene grant: ver vista proposal_costs.
grant select (id, org_id, project_id, revision_id, intent_id, source, ops, question, reading, confidence,
              status, final_ops, resulting_revision_id, model, latency_ms, decided_by, decided_at, created_at)
  on public.proposal to authenticated;
grant update (status, final_ops, resulting_revision_id, decided_by, decided_at) on public.proposal to authenticated;

create policy proposal_select on public.proposal
  for select to authenticated
  using (private.is_member(org_id));

-- Aceptar, editar o rechazar: solo architect y admin. Operator y viewer no tienen política.
create policy proposal_decide_architect on public.proposal
  for update to authenticated
  using (private.has_role(org_id, array['architect', 'admin']))
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and (decided_by is null or decided_by = auth.uid())
  );

-- ── asset (operator y admin; el hash y la ruta no cambian) ───
grant select on public.asset to authenticated;
grant insert (org_id, kind, name, source_url, license, attribution, storage_path, sha256, meta, provisional, fetched_at) on public.asset to authenticated;
grant update (name, source_url, license, attribution, meta, provisional) on public.asset to authenticated;

create policy asset_select on public.asset
  for select to authenticated
  using (private.is_member(org_id));

create policy asset_insert_operator on public.asset
  for insert to authenticated
  with check (private.has_role(org_id, array['operator', 'admin']));

create policy asset_update_operator on public.asset
  for update to authenticated
  using (private.has_role(org_id, array['operator', 'admin']))
  with check (private.has_role(org_id, array['operator', 'admin']));

-- ── catalog_item (confirmar exige quien confirma) ────────────
grant select on public.catalog_item to authenticated;
grant insert (org_id, category, brand, model, sku, dims_mm, requirements, price, datasheet_asset_id,
              model_asset_id, source_url, status, confirmed_by) on public.catalog_item to authenticated;
grant update (category, brand, model, sku, dims_mm, requirements, price, datasheet_asset_id,
              model_asset_id, source_url, status, confirmed_by) on public.catalog_item to authenticated;

create policy catalog_item_select on public.catalog_item
  for select to authenticated
  using (private.is_member(org_id));

create policy catalog_item_insert_operator on public.catalog_item
  for insert to authenticated
  with check (
    private.has_role(org_id, array['operator', 'admin'])
    and status = 'draft'
    and confirmed_by is null
  );

-- Operator y admin editan borradores. Architect y admin confirman, con su propio uid.
-- El disparador impide cambiar un ítem ya confirmado.
create policy catalog_item_update_editors on public.catalog_item
  for update to authenticated
  using (private.has_role(org_id, array['operator', 'architect', 'admin']))
  with check (
    (status = 'draft' and private.has_role(org_id, array['operator', 'admin']))
    or (
      private.has_role(org_id, array['architect', 'admin'])
      and (status = 'draft' or confirmed_by = auth.uid())
    )
  );

-- ── source_allowlist
-- ── source_allowlist ─────────────────────────────────────────
grant select on public.source_allowlist to authenticated;
grant insert, update, delete on public.source_allowlist to authenticated;

create policy source_allowlist_select on public.source_allowlist
  for select to authenticated
  using (private.is_member(org_id));

create policy source_allowlist_write_operator on public.source_allowlist
  for all to authenticated
  using (private.has_role(org_id, array['operator', 'admin']))
  with check (private.has_role(org_id, array['operator', 'admin']));

-- ── job (operator cancela; los workers actualizan con service_role) ──
-- Columnas seguras para todos los miembros. payload, result y error solo en job_details.
grant select (id, org_id, project_id, type, status, attempts, max_attempts, heartbeat_at, created_at, finished_at)
  on public.job to authenticated;
grant insert (org_id, project_id, type, payload, idem_key) on public.job to authenticated;
grant update (status) on public.job to authenticated;

create policy job_select on public.job
  for select to authenticated
  using (private.is_member(org_id));

create policy job_insert_operator on public.job
  for insert to authenticated
  with check (private.has_role(org_id, array['operator', 'admin']) and status = 'queued' and attempts = 0);

create policy job_cancel_operator on public.job
  for update to authenticated
  using (
    private.has_role(org_id, array['operator', 'admin'])
    and status in ('queued', 'running')
  )
  with check (private.has_role(org_id, array['operator', 'admin']) and status = 'cancelled');

-- ── agent_task (costo oculto) ────────────────────────────────
-- Columnas seguras para todos los miembros. input, progress y raven_session solo en agent_task_details.
grant select (id, org_id, project_id, agent, status, created_at, finished_at)
  on public.agent_task to authenticated;
grant insert (org_id, project_id, agent, input) on public.agent_task to authenticated;

create policy agent_task_select on public.agent_task
  for select to authenticated
  using (private.is_member(org_id));

create policy agent_task_insert_operator on public.agent_task
  for insert to authenticated
  with check (private.has_role(org_id, array['operator', 'admin']));

-- ── agent_action_log (registro de acciones: operator y admin) ─
grant select on public.agent_action_log to authenticated;

create policy agent_action_log_select_operator on public.agent_action_log
  for select to authenticated
  using (private.has_role(org_id, array['operator', 'admin']));

-- ── render_batch (costos ocultos; operator fija el tope) ─────
grant select (id, org_id, scheduled_at, status, provider, gpu_type, started_at, finished_at, created_at)
  on public.render_batch to authenticated;
grant insert (org_id, scheduled_at, cap_usd, provider, gpu_type) on public.render_batch to authenticated;
grant update (scheduled_at, gpu_type, cap_usd) on public.render_batch to authenticated;

create policy render_batch_select on public.render_batch
  for select to authenticated
  using (private.is_member(org_id));

create policy render_batch_insert_operator on public.render_batch
  for insert to authenticated
  with check (private.has_role(org_id, array['operator', 'admin']));

create policy render_batch_update_operator on public.render_batch
  for update to authenticated
  using (private.has_role(org_id, array['operator', 'admin']))
  with check (private.has_role(org_id, array['operator', 'admin']));

-- ── render_job (costos ocultos; operator encola y cancela) ───
grant select (id, org_id, project_id, scene_revision_id, camera_id, quality, settings, idem_key, batch_id,
              status, provider_job_id, output_path, seconds, error, requested_by, created_at)
  on public.render_job to authenticated;
grant insert (org_id, project_id, scene_revision_id, camera_id, quality, settings, idem_key, batch_id, requested_by)
  on public.render_job to authenticated;
grant update (status) on public.render_job to authenticated;

create policy render_job_select on public.render_job
  for select to authenticated
  using (private.is_member(org_id));

create policy render_job_insert_operator on public.render_job
  for insert to authenticated
  with check (
    private.has_role(org_id, array['operator', 'admin'])
    and status = 'draft'
    and requested_by = auth.uid()
  );

create policy render_job_cancel_operator on public.render_job
  for update to authenticated
  using (
    private.has_role(org_id, array['operator', 'admin'])
    and status in ('draft', 'estimated', 'queued')
  )
  with check (private.has_role(org_id, array['operator', 'admin']) and status = 'cancelled');

-- ── cost_ledger y budget (solo operator y admin; el resto no ve filas) ──
grant select on public.cost_ledger to authenticated;

create policy cost_ledger_select_operator on public.cost_ledger
  for select to authenticated
  using (private.has_role(org_id, array['operator', 'admin']));

grant select, insert, update on public.budget to authenticated;

create policy budget_select_operator on public.budget
  for select to authenticated
  using (private.has_role(org_id, array['operator', 'admin']));

create policy budget_write_operator on public.budget
  for insert to authenticated
  with check (private.has_role(org_id, array['operator', 'admin']));

create policy budget_update_operator on public.budget
  for update to authenticated
  using (private.has_role(org_id, array['operator', 'admin']))
  with check (private.has_role(org_id, array['operator', 'admin']));

-- ── Vistas de costos ─────────────────────────────────────────
-- Dueño postgres: leen tablas sin RLS, así que el filtro por rol va explícito en el WHERE.
-- security_barrier impide filtrar filas con funciones del usuario antes del WHERE.
create view public.proposal_costs with (security_barrier = true) as
  select p.id, p.org_id, p.project_id, p.model, p.latency_ms, p.cost_usd
  from public.proposal p
  where private.has_role(p.org_id, array['operator', 'admin']);

create view public.agent_task_costs with (security_barrier = true) as
  select t.id, t.org_id, t.project_id, t.cost_usd
  from public.agent_task t
  where private.has_role(t.org_id, array['operator', 'admin']);

create view public.render_job_costs with (security_barrier = true) as
  select j.id, j.org_id, j.project_id, j.est_cost_usd, j.real_cost_usd
  from public.render_job j
  where private.has_role(j.org_id, array['operator', 'admin']);

create view public.render_batch_costs with (security_barrier = true) as
  select b.id, b.org_id, b.cap_usd, b.total_cost_usd
  from public.render_batch b
  where private.has_role(b.org_id, array['operator', 'admin']);

revoke all on public.proposal_costs, public.agent_task_costs, public.render_job_costs, public.render_batch_costs
  from anon, authenticated, agent_role;
grant select on public.proposal_costs, public.agent_task_costs, public.render_job_costs, public.render_batch_costs
  to authenticated;

-- ── Detalle sensible de job y agent_task ─────────────────────
-- security_invoker no sirve aquí: exigiría grants de tabla que ya no existen para authenticated.
-- Por eso el dueño postgres lee la tabla y el WHERE filtra por rol, igual que las vistas de costos.
-- viewer no obtiene filas.
create view public.job_details with (security_barrier = true) as
  select j.id, j.org_id, j.project_id, j.payload, j.result, j.error
  from public.job j
  where private.has_role(j.org_id, array['architect', 'operator', 'admin']);

create view public.agent_task_details with (security_barrier = true) as
  select t.id, t.org_id, t.project_id, t.input, t.progress, t.raven_session
  from public.agent_task t
  where private.has_role(t.org_id, array['architect', 'operator', 'admin']);

revoke all on public.job_details, public.agent_task_details from anon, authenticated, agent_role;
grant select on public.job_details, public.agent_task_details to authenticated;
