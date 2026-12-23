import { type Doc, emptyDoc } from "@arquiagent/plan-core";
import { emptyScene } from "@arquiagent/scene-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../../lib/auth/session";
import { loadComparison } from "../../lib/compare/load";
import { comparePayload, readSheetForm } from "../../lib/compare/sheet";
import type { Db } from "../../lib/plans/store";
import { FakeDb } from "../fake-db";
import { kitchen } from "../stub-resolve";

const fake = vi.hoisted(() => ({
  db: null as unknown,
  role: "architect",
  org: "org",
  payload: "",
  program: "",
}));
vi.mock("server-only", () => ({}));
vi.mock("../../lib/auth/session.ts", () => ({
  getAccess: async () => ({
    hasUser: true,
    member: { userId: "ana", orgId: fake.org, role: fake.role } as Member,
  }),
}));
vi.mock("../../lib/supabase/server.ts", () => ({
  createServerSupabase: async () => {
    const db = (fake.db as FakeDb).as("ana");
    const org = { select: () => org, eq: () => org, maybeSingle: async () => ({ data: null }) };
    return {
      ...db,
      from: (table: string) => (table === "org" ? org : db.from(table as "project")),
    };
  },
}));
vi.mock("../../lib/plans/sheet-file.ts", async (original) => ({
  ...(await original<object>()),
  renderSheet: async (payload: string, _env: unknown, program: string) => {
    Object.assign(fake, { payload, program });
    return new TextEncoder().encode("%PDF");
  },
}));
const { POST } = await import("../../app/api/planos/[id]/comparar/route.ts");

const PLAN = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const JPEG = `data:image/jpeg;base64,/9j/${"A".repeat(40)}`;
let base: FakeDb;
const db = (): Db => base.as("ana") as unknown as Db;

const project = (id: string, more: object = {}): void => {
  base.insert("project", "ana", {
    id,
    org_id: "org",
    name: "Cocina Ñuñoa",
    trashed_at: null,
    ...more,
  });
};
/** Guarda una versión y devuelve su id. */
function save(planId: string, seq: number, doc: Doc, more: object = {}): string {
  const { data } = base.insert("revision", "ana", {
    project_id: planId,
    kind: "plan",
    seq,
    doc,
    parent_id: null,
    based_on: {},
    ...more,
  });
  return (data as Array<{ id: string }>)[0]?.id as string;
}
const moved = (): Doc => {
  const doc = structuredClone(kitchen());
  Object.assign(doc.equipment.e1 as object, { position: { x: 2300, y: 350 } });
  return doc;
};
let ids: string[];

beforeEach(() => {
  base = new FakeDb();
  Object.assign(fake, { db: base, role: "architect", org: "org", payload: "", program: "" });
  project(PLAN);
  const first = save(PLAN, 1, emptyDoc());
  const second = save(PLAN, 2, kitchen(), { parent_id: first });
  ids = [first, second, save(PLAN, 3, moved(), { parent_id: second })];
});

describe("cargar las dos versiones", () => {
  it("sin elegir, la vigente contra la anterior", async () => {
    const pair = (await loadComparison(db(), "org", PLAN))?.pair;
    expect([pair?.before.version.seq, pair?.after.version.seq]).toEqual([2, 3]);
    expect(pair?.before.doc).toEqual(kitchen());
  });

  it("al deshacer, se salta la deshecha y también la original de la copia", async () => {
    // La 4 es copia de la 2: compararlas no mostraría nada.
    save(PLAN, 4, kitchen(), { parent_id: ids[2], based_on: { plan: ids[1] } });
    const pair = (await loadComparison(db(), "org", PLAN))?.pair;
    expect([pair?.before.version.seq, pair?.after.version.seq]).toEqual([1, 4]);
  });

  it("respeta las elegidas, en el orden en que se eligieron", async () => {
    const pair = (await loadComparison(db(), "org", PLAN, { before: ids[2], after: ids[0] }))?.pair;
    expect([pair?.before.version.seq, pair?.after.version.seq]).toEqual([3, 1]);
  });

  it("con una sola versión no hay nada que comparar", async () => {
    project(OTHER);
    save(OTHER, 1, kitchen());
    expect((await loadComparison(db(), "org", OTHER))?.pair).toBeNull();
  });

  it("no muestra versiones de otro plano, de otra organización ni de la papelera", async () => {
    project(OTHER, { trashed_at: "2026-12-22T10:00:00Z" });
    const foreign = save(OTHER, 1, kitchen());
    await expect(loadComparison(db(), "org", PLAN, { before: foreign })).rejects.toMatchObject({
      status: 404,
    });
    await expect(loadComparison(db(), "org", OTHER)).rejects.toThrow(/papelera/);
    expect(await loadComparison(db(), "otra", PLAN)).toBeNull();
  });
});

describe("pedir el PDF", () => {
  const ask = async (fields: Record<string, string | string[]>, length?: string) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      for (const one of [value].flat()) form.append(name, one);
    }
    const plain = new Request("http://localhost/x", { method: "POST", body: form });
    const body = await plain.arrayBuffer();
    const request = new Request("http://localhost/x", {
      method: "POST",
      body,
      headers: {
        "Content-Type": plain.headers.get("Content-Type") ?? "",
        ...(length === "none" ? {} : { "Content-Length": length ?? String(body.byteLength) }),
      },
    });
    return POST(request, { params: Promise.resolve({ id: PLAN }) });
  };
  const pair = () => ({ antes: ids[1] as string, despues: ids[2] as string });

  it("lo hace con lo guardado en la base y las fotos de la pantalla", async () => {
    const response = await ask({ ...pair(), fotoAntes: JPEG, fotoDespues: JPEG });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe(
      'inline; filename="cocina-nunoa-v2-y-v3.pdf"',
    );
    expect(fake.program).toBe("compare_sheet");
    const sent = JSON.parse(fake.payload);
    expect(sent.changes).toEqual([
      { n: 1, kind: "moved", text: "El mesón se movió 1,00 m hacia la derecha" },
    ]);
    expect(sent.sides[0].caption).toMatch(/^Versión 2 · \d\d-\d\d-2026$/);
    expect(sent.pictures.map((p: { jpeg: string }) => p.jpeg.slice(0, 4))).toEqual([
      "/9j/",
      "/9j/",
    ]);
  });

  it.each(["viewer", "operator", "trainer"])("%s no lo puede bajar", async (role) => {
    fake.role = role;
    expect((await ask(pair())).status).toBe(403);
    expect(fake.payload).toBe("");
  });

  it("otra organización no lo ve, ni con la dirección directa", async () => {
    fake.org = "otra";
    expect((await ask(pair())).status).toBe(404);
    expect(fake.payload).toBe("");
  });

  it("rechaza lo que pesa demasiado o no dice cuánto pesa", async () => {
    expect((await ask(pair(), "99999999")).status).toBe(413);
    expect((await ask(pair(), "none")).status).toBe(413);
  });

  it("rechaza datos con otra forma", async () => {
    const bad = [
      { antes: "1", despues: ids[2] as string },
      { ...pair(), fotoAntes: "data:image/png;base64,iVBORw0KGgo=" },
      { ...pair(), fotoEncimadas: `${JPEG}<script>` },
      { ...pair(), terminaciones: "{roto" },
      { ...pair(), terminaciones: JSON.stringify({ before: { a: 1 }, after: null }) },
    ];
    for (const fields of bad) expect((await ask(fields)).status).toBe(400);
    expect(fake.payload).toBe("");
  });

  it("dos versiones en blanco no dan un PDF", async () => {
    const blank = save(PLAN, 4, emptyDoc(), { parent_id: ids[2], based_on: { plan: ids[0] } });
    expect((await ask({ antes: ids[0] as string, despues: blank })).status).toBe(409);
  });
});

describe("lo que se manda a dibujar", () => {
  it("lleva los materiales solo si se conocen los de las dos versiones", () => {
    const painted = { ...emptyScene("p"), materials: { e1: { material: "pintura_blanca" } } };
    const side = (seq: number) => ({ seq, at: null, doc: kitchen() });
    const kinds = (before: typeof painted | null) =>
      JSON.parse(
        comparePayload({
          company: "",
          name: "x",
          before: side(1),
          after: side(2),
          scenes: { before, after: painted },
          pictures: {},
        }),
      ).legend;
    expect(kinds(null)).toEqual([]);
    expect(kinds({ ...painted, materials: {} } as unknown as typeof painted)).toEqual(["material"]);
  });

  it("una foto vacía es como no mandarla", () => {
    const form = new FormData();
    form.append("antes", PLAN);
    form.append("despues", OTHER);
    form.append("fotoAntes", "");
    expect(readSheetForm(form)?.fotoAntes).toBeUndefined();
  });

  it("cada foto dice de qué versión es, aunque venga una sola", () => {
    const side = (seq: number) => ({ seq, at: null, doc: kitchen() });
    const captions = (pictures: Parameters<typeof comparePayload>[0]["pictures"]) =>
      JSON.parse(
        comparePayload({
          company: "",
          name: "x",
          before: side(1),
          after: side(2),
          scenes: { before: null, after: null },
          pictures,
        }),
      ).pictures.map(({ caption }: { caption: string }) => caption);
    expect(captions({ fotoDespues: "a" })).toEqual(["Versión 2"]);
    expect(captions({ fotoAntes: "a", fotoDespues: "b" })).toEqual(["Versión 1", "Versión 2"]);
    expect(captions({ fotoEncimadas: "a" })).toEqual([
      "Versión 2. Lo tenue es cómo estaba en la versión 1",
    ]);
  });
});
