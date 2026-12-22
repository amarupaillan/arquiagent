-- Levanta · Qué plano de ArquiAgent salió de qué versión de un levantamiento.
-- Diseño: 20-base-de-datos-compartida.md. Solo agrega; no cambia project ni revision.
--
-- El plano nace como cualquier otro (project + revision 'draft', con la sesión de la persona) y es una
-- copia: borrar la pieza en Levanta borra el enlace, nunca el plano.

-- Bloqueo breve sobre public.project y public.revision, por las referencias.
set local lock_timeout = '5s';

create table levanta.plan_link (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  survey_version_id uuid not null,
  project_id uuid not null references public.project on delete cascade,
  revision_id uuid not null references public.revision on delete cascade,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (survey_version_id, revision_id),
  foreign key (survey_version_id, org_id)
    references levanta.survey_version (id, org_id) on delete cascade
);

create index plan_link_project_idx on levanta.plan_link (project_id);
create index plan_link_revision_idx on levanta.plan_link (revision_id);
create index plan_link_created_by_idx on levanta.plan_link (created_by);

alter table levanta.plan_link enable row level security;

grant select on levanta.plan_link to authenticated;
grant insert (org_id, survey_version_id, project_id, revision_id)
  on levanta.plan_link to authenticated;

create policy plan_link_select on levanta.plan_link
  for select to authenticated
  using (private.is_member(org_id));

-- La versión es de la misma organización por la referencia compuesta; el plano, por esta consulta.
create policy plan_link_insert on levanta.plan_link
  for insert to authenticated
  with check (
    private.has_role(org_id, array['architect', 'admin'])
    and exists (
      select 1 from public.revision r
      where r.id = plan_link.revision_id
        and r.project_id = plan_link.project_id
        and r.org_id = plan_link.org_id
        and r.kind = 'plan'
    )
  );
