import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { emptyScene } from "@arquiagent/scene-core";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finishesIn } from "../../lib/photos/finishes.ts";
import { createPhotoStore } from "../../lib/photos/store.ts";
import type { SavedPhoto } from "../../lib/photos/types.ts";
import { kitchen } from "../understand/fixture.ts";

vi.mock("server-only", () => ({}));

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
const A = "33333333-3333-4333-8333-333333333333";
const B = "77777777-7777-4777-8777-777777777777";
/** Existe en el disco, pero no en la lista de planos: está en la papelera. */
const TRASHED = "88888888-8888-4888-8888-888888888888";

const fake = vi.hoisted(() => ({ role: "architect" }));
vi.mock("../../lib/auth/session.ts", () => ({
  requireMember: async () => ({ userId: "u", orgId: ORG, role: fake.role }),
}));
vi.mock("../../lib/plans/mine.ts", () => ({
  myPlans: async () =>
    [A, B].map((id, i) => ({
      id,
      name: i === 0 ? "Cocina Lomas" : "Bar Centro",
      version: 5,
      createdAt: "2026-12-20T10:00:00Z",
      updatedAt: "2026-12-20T10:00:00Z",
    })),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("no existe");
  },
}));

const { default: Gallery } = await import("../../app/(planos)/(menu)/renders/page.tsx");
const { default: Detail } =
  await import("../../app/(planos)/(menu)/renders/[id]/[photoId]/page.tsx");

const spot = { x: 1, y: 1.5, z: 2 };
let folder = "";
let clock = Date.parse("2026-12-22T10:00:00Z");
const scene = {
  ...emptyScene(A),
  materials: { "sp1:floor": { material: "porcelanato_gris_60x60" } },
};
const save = (planId: string, version = 3, orgId = ORG): Promise<SavedPhoto> =>
  createPhotoStore(folder, () => new Date((clock += 60_000))).save(
    { orgId, planId },
    {
      image: new Uint8Array([0xff, 0xd8, 0xff]),
      plan: kitchen(),
      scene,
      facts: {
        revision: A,
        version,
        width: 1920,
        height: 1280,
        samples: 160,
        camera: { position: spot, target: spot, lens: 24 },
      },
    },
  );
const gallery = async (query: { plano?: string; ver?: string } = {}): Promise<string> =>
  renderToStaticMarkup((await Gallery({ searchParams: Promise.resolve(query) })) as ReactElement);
const detail = async (id: string, photoId: string): Promise<string> =>
  renderToStaticMarkup(
    (await Detail({ params: Promise.resolve({ id, photoId }) })) as ReactElement,
  );
const count = (html: string): number => html.match(/<img/g)?.length ?? 0;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "renders-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "");
  vi.stubEnv("ARQUIAGENT_DATA_DIR", folder);
  fake.role = "architect";
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe("guardado de las fotos, leído de varios planos", () => {
  it("las junta de la más nueva a la más antigua, corta y cuenta todas", async () => {
    const first = await save(A);
    const second = await save(B);
    const third = await save(A);
    const found = await createPhotoStore(folder).recent(ORG, [A, B], 2);
    expect(found.photos.map((item) => item.photo.id)).toEqual([third.id, second.id]);
    expect(found.photos.map((item) => item.planId)).toEqual([A, B]);
    expect(found.counts).toEqual(
      new Map([
        [A, 2],
        [B, 1],
      ]),
    );
    expect(first.id < second.id).toBe(true);
  });

  it("abre la foto con su plano y su maqueta, y dice cuando no los entiende", async () => {
    const photo = await save(A);
    const store = createPhotoStore(folder);
    const place = { orgId: ORG, planId: A };
    expect(await store.open(place, photo.id)).toEqual({ photo, plan: expect.anything(), scene });
    writeFileSync(join(folder, "fotos", ORG, A, photo.id, "maqueta.json"), "{cortado");
    writeFileSync(join(folder, "fotos", ORG, A, photo.id, "plano.json"), '{"version": 99}');
    expect(await store.open(place, photo.id)).toEqual({ photo, plan: null, scene: null });
    expect(await store.open(place, "../../x")).toBeNull();
    expect(await store.open({ orgId: OTHER_ORG, planId: A }, photo.id)).toBeNull();
  });
});

describe("pantalla Renders", () => {
  it("muestra las de sus planos y no las de la papelera ni las de otra organización", async () => {
    const mine = await save(A);
    await save(B, 5);
    await save(TRASHED);
    await save(A, 3, OTHER_ORG);
    const html = await gallery();
    expect(count(html)).toBe(2);
    expect(html).toContain(`href="/renders/${A}/${mine.id}"`);
    expect(html).toContain("2 fotos guardadas");
    // Solo la que se sacó en la versión 3 quedó atrás.
    expect(html.match(/El plano cambió después/g)).toHaveLength(1);
  });

  it("filtra por plano y pide más de a poco", async () => {
    for (let i = 0; i < 25; i += 1) await save(A);
    await save(B);
    const html = await gallery({ plano: A });
    expect(count(html)).toBe(24);
    expect(html).toContain(`/renders?plano=${A}&amp;ver=48`);
    expect(count(await gallery({ plano: A, ver: "48" }))).toBe(25);
    expect(count(await gallery({ plano: B }))).toBe(1);
  });

  it("sin fotos explica cómo sacar una; a quien solo mira no se las muestra", async () => {
    expect(await gallery()).toContain("Todavía no hay fotos");
    const photo = await save(A);
    fake.role = "viewer";
    expect(count(await gallery())).toBe(0);
    await expect(detail(A, photo.id)).rejects.toThrow("no existe");
  });

  it("el detalle dice de dónde salió y enlaza su plano", async () => {
    const photo = await save(A);
    const html = await detail(A, photo.id);
    expect(html).toContain(`href="/planos/${A}"`);
    expect(html).toContain("Versión 3");
    expect(html).toContain("ahora va en la versión 5");
    expect(html).toContain("24 mm");
  });

  it("no abre la de un plano en la papelera", async () => {
    const photo = await save(TRASHED);
    await expect(detail(TRASHED, photo.id)).rejects.toThrow("no existe");
  });
});

it("nombra las terminaciones elegidas, y calla las de algo que ya no está", () => {
  const [space] = Object.values(kitchen().spaces);
  if (!space) throw new Error("sin recinto");
  const found = finishesIn(kitchen(), {
    ...scene,
    materials: {
      [`${space.id}:floor`]: { material: "porcelanato_gris_60x60" },
      zz9: { material: "porcelanato_gris_60x60" },
    },
  });
  expect(found).toHaveLength(1);
  expect(found[0]?.where).toBe(`Piso · ${space.name}`);
});
