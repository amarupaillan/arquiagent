import { randomUUID } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

// Identidades que simulan a quien llama. Nunca se usa superusuario ni BYPASSRLS para simular usuarios.
export type Identity =
  | { as: "superuser" }
  | { as: "anon" }
  | { as: "service_role" }
  | { as: "user"; uid: string }
  // Login de agente vinculado a una organización (como arquiagent-mcp en producción).
  | { as: "agent"; orgId: string }
  // Login de agente sin vínculo: no debe ver ninguna fila.
  | { as: "agent-unbound" };

export async function connect(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: inject("databaseUrl") });
  await client.connect();
  return client;
}

// Cambia de identidad dentro de la transacción actual. SET y SET SESSION AUTHORIZATION son
// transaccionales: el ROLLBACK de cada prueba deshace roles creados y vínculos.
export async function assume(client: pg.Client, identity: Identity): Promise<void> {
  await client.query("reset session authorization");
  await client.query("reset role");
  if (identity.as === "superuser") {
    await client.query("select set_config('request.jwt.claims', '', true)");
    return;
  }
  if (identity.as === "service_role") {
    await client.query("set local role service_role");
    await client.query("select set_config('request.jwt.claims', '', true)");
    return;
  }
  if (identity.as === "anon") {
    await client.query("set local role anon");
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: "anon" }),
    ]);
    return;
  }
  if (identity.as === "user") {
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: identity.uid, role: "authenticated" }),
    ]);
    return;
  }
  // Agentes: login propio (NOLOGIN en el grupo agent_role, miembro de él) creado en la transacción.
  const login = `arq_agent_${randomUUID().replace(/-/g, "")}`;
  await client.query(`create role "${login}" nologin in role agent_role`);
  if (identity.as === "agent") {
    await client.query(
      "insert into private.agent_org_binding (role_name, org_id) values ($1, $2)",
      [login, identity.orgId],
    );
  }
  await client.query(`set session authorization "${login}"`);
}

export interface Outcome {
  error?: { code?: string; message: string };
  rows: Record<string, unknown>[];
  rowCount: number;
}

// Ejecuta una sentencia dentro de un savepoint: si falla, la transacción sigue utilizable.
export async function attempt(
  client: pg.Client,
  sql: string,
  params: unknown[] = [],
): Promise<Outcome> {
  await client.query("savepoint attempt");
  try {
    const result = await client.query(sql, params);
    await client.query("release savepoint attempt");
    return { rows: result.rows, rowCount: result.rowCount ?? 0 };
  } catch (cause) {
    await client.query("rollback to savepoint attempt");
    await client.query("release savepoint attempt");
    const err = cause as { code?: string; message: string };
    return { error: { code: err.code, message: err.message }, rows: [], rowCount: 0 };
  }
}

export function uid(): string {
  return randomUUID();
}

export const INSUFFICIENT_PRIVILEGE = "42501";
