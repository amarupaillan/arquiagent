-- W17 · Tokens de agente de arquiagent-mcp (D37).
-- Un token por agente, generado en el servidor con 32 bytes aleatorios (CLI de arquiagent-mcp).
-- Solo se guarda su SHA-256; vence a los 90 días y se puede revocar. El token nunca toca la base.
--
-- La tabla vive en private: ningún rol de app ni de agente la lee (sin grants y con RLS sin
-- políticas). agent_role solo ejecuta private.agent_token_check, que compara el hash en tiempo
-- constante y devuelve la identidad del agente, nunca el hash. Emitir y revocar lo hace el dueño de
-- las tablas (la conexión de administración del servidor), nunca un agente ni una herramienta MCP.

create table private.agent_token (
  id uuid primary key,
  org_id uuid not null references public.org on delete cascade,
  agent text not null,
  token_sha256 text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (agent ~ '^[a-z][a-z0-9-]{2,39}$'),
  check (token_sha256 ~ '^[0-9a-f]{64}$'),
  check (expires_at > created_at and expires_at <= created_at + interval '90 days'),
  check (revoked_at is null or revoked_at >= created_at)
);

-- Un solo token vigente (no revocado) por agente y organización.
create unique index agent_token_one_active_idx
  on private.agent_token (org_id, agent) where revoked_at is null;

alter table private.agent_token enable row level security;
revoke all on private.agent_token from public, anon, authenticated, service_role, agent_role;

-- Verificación (la usa el middleware de arquiagent-mcp con el login del agente).
-- Sin fila: id desconocido, hash mal formado o hash distinto (no se distingue, a propósito).
-- Con fila: el hash coincide; status dice si el token sirve ('ok') o por qué no ('revoked',
-- 'expired', 'other_org'). other_org: el token es de otra organización que la del login.
create or replace function private.agent_token_check(p_token_id uuid, p_token_sha256 text)
returns table (agent text, org_id uuid, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_presented bytea;
  v_stored bytea;
  v_diff int := 0;
begin
  if p_token_id is null or p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select k.agent, k.org_id, k.token_sha256, k.expires_at, k.revoked_at
    into v_row
    from private.agent_token k
   where k.id = p_token_id;
  if not found then
    return;
  end if;
  v_presented := decode(p_token_sha256, 'hex');
  v_stored := decode(v_row.token_sha256, 'hex');
  -- Tiempo constante: recorre los 32 bytes siempre, sin salir en la primera diferencia.
  for i in 0..31 loop
    v_diff := v_diff | (get_byte(v_presented, i) # get_byte(v_stored, i));
  end loop;
  if v_diff <> 0 then
    return;
  end if;
  agent := v_row.agent;
  org_id := v_row.org_id;
  status := case
    when v_row.revoked_at is not null then 'revoked'
    when v_row.expires_at <= now() then 'expired'
    when v_row.org_id is distinct from private.agent_org_id() then 'other_org'
    else 'ok'
  end;
  return next;
end
$$;

-- Emitir: revoca el token vigente del agente (si hay) y registra el nuevo hash. El token en claro
-- lo genera y lo muestra una sola vez la CLI; aquí solo llega su SHA-256.
create or replace function private.agent_token_issue(
  p_id uuid, p_org_id uuid, p_agent text, p_token_sha256 text, p_days int default 90
)
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  v_expires timestamptz;
begin
  if p_days is null or p_days < 1 or p_days > 90 then
    raise exception 'un token de agente vence en 1 a 90 días (pedido: %)', p_days
      using errcode = '22023';
  end if;
  update private.agent_token k
     set revoked_at = now()
   where k.org_id = p_org_id and k.agent = p_agent and k.revoked_at is null;
  insert into private.agent_token (id, org_id, agent, token_sha256, expires_at)
  values (p_id, p_org_id, p_agent, p_token_sha256, now() + make_interval(days => p_days))
  returning expires_at into v_expires;
  return v_expires;
end
$$;

-- Revocar: true si el token estaba vigente y quedó revocado.
create or replace function private.agent_token_revoke(p_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update private.agent_token k
     set revoked_at = now()
   where k.id = p_id and k.revoked_at is null;
  return found;
end
$$;

revoke all on function private.agent_token_check(uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function private.agent_token_issue(uuid, uuid, text, text, int)
  from public, anon, authenticated, service_role, agent_role;
revoke all on function private.agent_token_revoke(uuid)
  from public, anon, authenticated, service_role, agent_role;
grant execute on function private.agent_token_check(uuid, text) to agent_role;
