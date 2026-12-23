import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Doc } from "@arquiagent/plan-core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { kitchen } from "../understand/fixture.ts";

const ID = "77777777-7777-4777-8777-777777777777";
/** Lo que dice la base, que puede haberlo escrito otro. */
const LIE = { min: [0, 0, 0], max: [9, 9, 9] };
let file: Uint8Array | null = null;

vi.mock("server-only", () => ({}));
vi.mock("../../lib/library/store", () => ({
  listProducts: async () => [
    {
      id: ID,
      name: "Horno combi",
      model3d: { ready: true, bounds: LIE, url: "/x", format: "glb" },
    },
  ],
  openFile: async () => {
    if (!file) throw new Error("no está");
    return { blob: new Blob([file as Uint8Array<ArrayBuffer>]) };
  },
}));
const { fetchModels } = await import("../../lib/renders/desk.ts");

const glb = (more: object = {}): Uint8Array => {
  const json = JSON.stringify({
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 2, 1] }],
    ...more,
  });
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const head = Buffer.alloc(20);
  head.write("glTF", 0, "latin1");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.write("JSON", 16, "latin1");
  return new Uint8Array(Buffer.concat([head, text]));
};
const plan = (): Doc => {
  const doc = structuredClone(kitchen()) as unknown as Doc;
  const [piece] = Object.values(doc.equipment);
  piece!.catalog_id = ID;
  return doc;
};
let folder = "";
const bring = (plain = false) => fetchModels({} as never, {} as never, plan(), folder, plain);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "modelos-"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

it("mide el archivo mismo, no cree lo que dice la base", async () => {
  file = glb();
  expect(await bring()).toEqual([
    { id: ID, path: join(folder, `${ID}.glb`), bounds: { min: [0, 0, 0], max: [1, 2, 1] } },
  ]);
});

it("uno que pide otro archivo, o que no llega, no pasa: se dice cuál, y se puede seguir sin él", async () => {
  for (const bad of [glb({ images: [{ uri: "/etc/passwd" }] }), new Uint8Array([1]), null]) {
    file = bad;
    await expect(bring()).rejects.toMatchObject({
      code: "MODEL_MISSING",
      message: expect.stringMatching(/Horno combi/) as string,
    });
    expect(await bring(true)).toEqual([]);
    expect(readdirSync(folder)).toEqual([]);
  }
});
