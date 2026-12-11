-- W17 · Clave de idempotencia de propuestas (D38: proposal.create lleva clave de idempotencia).
-- Si Postgres confirma y la respuesta se pierde, el agente reintenta con la misma clave y recibe la
-- misma propuesta en vez de crear otra. La clave es única por organización (null no cuenta).

alter table public.proposal add column idem_key text;

alter table public.proposal
  add constraint proposal_idem_key_check
    check (idem_key is null or (length(idem_key) between 1 and 128 and idem_key !~ '[[:cntrl:]]'));

alter table public.proposal
  add constraint proposal_org_idem_key_unique unique (org_id, idem_key);

-- agent_role escribe la clave y la lee para devolver la propuesta existente en un reintento.
-- authenticated no recibe grant: la app no la necesita (columnas explícitas, W09).
grant insert (idem_key) on public.proposal to agent_role;
grant select (idem_key) on public.proposal to agent_role;
