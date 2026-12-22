import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { handleExport } from "../lib/exports/handle-export";

const PROJECT = "84cecf3b-2e4f-47df-9dc7-f13159f1cd12";
const REVISION = "0aabd8a2-a189-42d9-b9eb-ee76ed37d9c6";
const ORG = "1904b9bd-19f0-48ac-a0df-1453d996d49e";

interface FakeOptions {
  user?: boolean;
  project?: boolean;
  trashed?: boolean;
  revision?: boolean;
  insertError?: { code: string } | null;
}

function fakeDb(options: FakeOptions = {}) {
  const inserted: Record<string, unknown>[] = [];
  const single = (data: unknown) => ({
    select() {
      return this;
    },
    eq() {
      return this;
    },
    maybeSingle: async () => ({ data, error: null }),
  });
  const db = {
    auth: {
      getUser: async () =>
        options.user === false
          ? { data: { user: null }, error: { message: "jwt expired" } }
          : { data: { user: { id: "op-1" } }, error: null },
    },
    from(table: string) {
      if (table === "project")
        return single(
          options.project === false
            ? null
            : { org_id: ORG, trashed_at: options.trashed ? "2026-12-22T00:00:00Z" : null },
        );
      if (table === "revision") return single(options.revision === false ? null : { id: REVISION });
      return {
        insert(row: Record<string, unknown>) {
          inserted.push(row);
          const error = options.insertError ?? null;
          return {
            select: async () => ({ data: error ? null : [{ id: "job-1" }], error }),
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  return { db, inserted };
}

function run(options: FakeOptions & { authorization?: string | null; body?: unknown } = {}) {
  const fake = fakeDb(options);
  const auth = options.authorization === undefined ? "Bearer token-op" : options.authorization;
  return {
    inserted: fake.inserted,
    result: handleExport({
      projectId: PROJECT,
      authorization: auth,
      body: options.body ?? { revisionId: REVISION, format: "dxf" },
      makeDb: () => fake.db,
    }),
  };
}

describe("handleExport", () => {
  it("does not queue anything for a project in the trash", async () => {
    const { result, inserted } = run({ trashed: true });
    expect((await result).status).toBe(409);
    expect(inserted).toEqual([]);
  });

  it("queues a DXF export with the operator's org and the idempotency key", async () => {
    const { result, inserted } = run();
    const response = await result;
    expect(response).toEqual({ status: 202, body: { status: "queued", format: "dxf" } });
    expect(inserted).toEqual([
      {
        org_id: ORG,
        project_id: PROJECT,
        type: "cad.export",
        payload: { revision_id: REVISION, format: "dxf" },
        idem_key: `cad.export:${REVISION}:dxf`,
      },
    ]);
  });

  it("asks for a session when there is no bearer token", async () => {
    expect((await run({ authorization: null }).result).status).toBe(401);
  });

  it("rejects an expired session", async () => {
    expect((await run({ user: false }).result).status).toBe(401);
  });

  it("rejects a malformed body without touching the database", async () => {
    const { result, inserted } = run({ body: { revisionId: "x", format: "dxf" } });
    expect((await result).status).toBe(400);
    expect(inserted).toHaveLength(0);
  });

  it("returns 404 when the project or the revision is not visible to the operator", async () => {
    expect((await run({ project: false }).result).status).toBe(404);
    expect((await run({ revision: false }).result).status).toBe(404);
  });

  it("returns 409 when the same revision and format is already queued or done", async () => {
    const response = await run({ insertError: { code: "23505" } }).result;
    expect(response.status).toBe(409);
  });

  it("returns 403 when RLS refuses the insert (viewer or architect)", async () => {
    const response = await run({ insertError: { code: "42501" } }).result;
    expect(response.status).toBe(403);
  });

  it("does not expose database details on unexpected errors", async () => {
    const response = await run({ insertError: { code: "XX000" } }).result;
    expect(response).toEqual({ status: 500, body: { error: "no se pudo encolar la exportación" } });
  });
});
