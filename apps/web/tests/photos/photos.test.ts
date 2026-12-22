import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { emptyScene } from "@arquiagent/scene-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPhotoStore } from "../../lib/photos/store.ts";
import { kitchen } from "../understand/fixture.ts";

vi.mock("server-only", () => ({}));

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const REVISION = "44444444-4444-4444-8444-444444444444";

const fake = vi.hoisted(() => ({ role: "architect", signedIn: true, loads: [] as string[] }));
vi.mock("../../lib/auth/session.ts", () => ({
  getAccess: async () => ({
    hasUser: fake.signedIn,
    member: fake.signedIn ? { userId: "u", orgId: ORG, role: fake.role } : null,
  }),
}));
vi.mock("../../lib/supabase/server.ts", () => ({ createServerSupabase: async () => ({}) }));
vi.mock("../../lib/plans/store.ts", async () => {
  const { PlanError } = await import("../../lib/plans/errors.ts");
  return {
    PlanError,
    // Como la base: un plano de otra organización no existe.
    loadPlan: async (_db: unknown, id: string, orgId: string) => {
      fake.loads.push(orgId);
      return id === PLAN && orgId === ORG ? { revisions: [{ id: REVISION, seq: 3 }] } : null;
    },
    versionDocs: async () => [{ id: REVISION, doc: kitchen() }],
  };
});

const { POST, GET } = await import("../../app/api/planos/[id]/fotos/route.ts");
const image = await import("../../app/api/planos/[id]/fotos/[photoId]/route.ts");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const spot = { x: 1, y: 1.5, z: 2 };
const facts = {
  revision: REVISION,
  width: 1920,
  height: 1280,
  samples: 160,
  camera: { position: spot, target: spot, lens: 24 },
};
const form = (more: { photo?: Uint8Array; facts?: unknown; scene?: unknown } = {}): FormData => {
  const sent = new FormData();
  sent.set("photo", new Blob([new Uint8Array(more.photo ?? PNG)]), "foto.png");
  sent.set("scene", JSON.stringify(more.scene ?? emptyScene(PLAN)));
  sent.set("facts", JSON.stringify(more.facts ?? facts));
  return sent;
};
const send = async (body: FormData, id = PLAN) => {
  const response = await POST(new Request("http://localhost/x", { method: "POST", body }), {
    params: Promise.resolve({ id }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const listed = async (id = PLAN) => {
  const response = await GET(new Request("http://localhost/x"), {
    params: Promise.resolve({ id }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
};

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "fotos-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "");
  vi.stubEnv("ARQUIAGENT_DATA_DIR", folder);
  Object.assign(fake, { role: "architect", signedIn: true, loads: [] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe("guardar una foto del render", () => {
  it("queda junto con su plano y su maqueta", async () => {
    const scene = {
      ...emptyScene(PLAN),
      materials: { "sp1:floor": { material: "porcelanato_gris_60x60" } },
    };
    const { status, body } = await send(form({ scene }));
    expect(status).toBe(201);
    expect(body.photo).toMatchObject({ revision: REVISION, version: 3, width: 1920 });
    const saved = join(folder, "fotos", ORG, PLAN, body.photo.id);
    expect(readdirSync(saved).sort()).toEqual([
      "datos.json",
      "foto.png",
      "maqueta.json",
      "plano.json",
    ]);
    expect(new Uint8Array(readFileSync(join(saved, "foto.png")))).toEqual(PNG);
    // El plano es el de la base, no uno que mande la pantalla.
    expect(JSON.parse(readFileSync(join(saved, "plano.json"), "utf8"))).toEqual(kitchen());
    expect(JSON.parse(readFileSync(join(saved, "maqueta.json"), "utf8"))).toEqual(scene);
    expect((await listed()).body.photos).toEqual([body.photo]);
  });

  it("se puede volver a ver", async () => {
    const { body } = await send(form());
    const see = (photoId: string) =>
      image.GET(new Request("http://localhost/x"), {
        params: Promise.resolve({ id: PLAN, photoId }),
      });
    const found = await see(body.photo.id);
    expect(found.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await found.arrayBuffer())).toEqual(PNG);
    for (const bad of ["..", "../../x", "20261222T120000-00000000"]) {
      expect((await see(bad)).status).toBe(404);
    }
  });

  it("solo quien puede cambiar el plano, y solo los de su organización", async () => {
    fake.role = "viewer";
    expect((await send(form())).status).toBe(403);
    expect((await listed()).status).toBe(403);
    fake.signedIn = false;
    expect((await send(form())).status).toBe(401);
    Object.assign(fake, { role: "architect", signedIn: true });
    expect((await send(form(), OTHER_ORG)).status).toBe(404);
    expect((await listed(OTHER_ORG)).status).toBe(404);
    expect(readdirSync(folder)).toEqual([]);
  });

  it("rechaza lo que no es una foto, y una versión que no existe", async () => {
    expect((await send(form({ photo: new TextEncoder().encode("<svg/>") }))).status).toBe(400);
    expect((await send(form({ facts: { ...facts, width: 1e9 } }))).status).toBe(400);
    expect((await send(form({ scene: { nope: 1 } }))).status).toBe(400);
    expect((await send(form({ photo: new Uint8Array(9_000_001) }))).status).toBe(413);
    const old = { ...facts, revision: OTHER_ORG };
    expect((await send(form({ facts: old }))).status).toBe(409);
  });

  it("sin carpeta donde guardar lo dice, y la lista viene vacía", async () => {
    vi.stubEnv("ARQUIAGENT_DATA_DIR", "");
    const { status, body } = await send(form());
    expect(status).toBe(503);
    expect(body.error).toMatchObject({ code: "NO_FOLDER" });
    expect((await listed()).body.photos).toEqual([]);
  });
});

describe("la carpeta de fotos", () => {
  it("muestra la más nueva primero y se salta la que se echó a perder", async () => {
    let hour = 10;
    const store = createPhotoStore(folder, () => new Date(`2026-12-22T${hour}:00:00Z`));
    const place = { orgId: ORG, planId: PLAN };
    const photo = {
      image: PNG,
      plan: kitchen() as never,
      scene: emptyScene(PLAN),
      facts: { ...facts, version: 1 },
    };
    const first = await store.save(place, photo);
    hour = 11;
    const second = await store.save(place, photo);
    hour = 12;
    const broken = await store.save(place, photo);
    rmSync(join(folder, "fotos", ORG, PLAN, broken.id, "datos.json"));
    expect((await store.list(place)).map((p) => p.id)).toEqual([second.id, first.id]);
  });
});
