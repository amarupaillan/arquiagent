import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../../lib/auth/session";
import { demoClient } from "../../../lib/demo/client";
import { DEMO_ORG, DEMO_USER, demoStore } from "../../../lib/demo/store";
import {
  filesFor,
  type IntakeRequest,
  keepFile,
  openItemFile,
} from "../../../lib/library/intake/keep";
import { ROWS } from "../../../lib/library/sheets";
import { addSheets } from "../../../lib/library/sheet-store";
import { changeProduct, getProduct, listProducts } from "../../../lib/library/store";
import type { Db } from "../../../lib/plans/store";
import { GLB } from "../portal/agent/fake-portal";

let dir: string;
let db: Db;
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
const permission = "Ana Soto, por correo, 5 de enero";
const fresh = { brand: "Hobart", model: "HL-600", name: "Horno HL-600" };
const bytesOf = (text: string) => new TextEncoder().encode(text);
const JPG = Uint8Array.of(0xff, 0xd8, 0xff, 1);
const PDF = bytesOf("%PDF-1.7 hola");
const STEP = join(
  import.meta.dirname,
  "../../../../../packages/model-convert/tests/files/horno.step.gz",
);
const RFA = Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 1);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "archivos-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  vi.stubGlobal("fetch", () => {
    throw new Error("no debe salir a internet");
  });
  db = demoClient() as Db;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});
const keep = (bytes: Uint8Array, path: string, over: Partial<IntakeRequest> = {}) =>
  keepFile(db, member, bytes, { target: fresh, permission, path, ...over });
const own = async () => (await listProducts(db, member)).filter(({ generic }) => !generic);

describe("guardar los archivos que trae la persona", () => {
  it("crea el equipo una vez, le suma todo y anota quién dio el permiso", async () => {
    const { product } = await keep(new Uint8Array(GLB), "Hobart/HL-600.glb");
    await keep(JPG, "Hobart/front.jpg");
    await keep(Uint8Array.of(...JPG, 2), "Hobart/placa.jpg");
    await keep(PDF, "Hobart/ficha.pdf");
    const [only, ...others] = await own();
    expect(others).toEqual([]);
    expect(only).toMatchObject({
      id: product.id,
      brand: "Hobart",
      model: "HL-600",
      tag: "file",
      confirmed: false,
      model3d: { ready: true },
    });
    expect(only?.photo).not.toBeNull();
    expect((await filesFor(db, member, product.id)).map(({ kind, file }) => [kind, file])).toEqual([
      ["model", "HL-600.glb"],
      ["photo", "front.jpg"],
      ["photo", "placa.jpg"],
      ["datasheet", "ficha.pdf"],
    ]);
    const { asset, catalog_item } = demoStore().read();
    expect(catalog_item[0]?.datasheet_asset_id).not.toBeNull();
    for (const { meta, license, provisional } of asset) {
      expect(meta).toMatchObject({ permission: { said: permission, by: member.userId } });
      expect([license, provisional]).toEqual(["manufacturer", true]);
    }
  });

  it("el nombre lleva el modelo, y dice qué es si se sabe", async () => {
    const named = async (name: string, model: string) =>
      (await keep(JPG, "a.jpg", { target: { brand: "Hobart", model, name } })).product.name;
    expect(await named("horno", "A-100")).toBe("horno A-100");
    expect(await named("", "A-200")).toBe("Hobart A-200");
    expect((await own()).find(({ model }) => model === "A-100")?.category).not.toBe("equipo");
  });

  it("repetir un archivo no lo guarda de nuevo", async () => {
    await keep(JPG, "a.jpg");
    expect(await keep(JPG, "otra carpeta/b.jpg")).toMatchObject({ repeated: true });
    expect(demoStore().read().asset).toHaveLength(1);
  });

  it("uno de la lista entra con su ficha, y si ya estaba se usa ese", async () => {
    const { row } = ROWS.find((item) => item.row.dims_mm !== null)!;
    const target = { sheet: row.source_key };
    const { product } = await keep(JPG, "a.jpg", { target });
    expect(await getProduct(db, member, product.id)).toMatchObject({ dims: row.dims_mm });
    await addSheets(db, member);
    expect(await own()).toHaveLength(ROWS.length);
    const typed = { brand: row.brand.toLowerCase(), model: row.model, name: "" };
    expect((await keep(PDF, "a.pdf", { target: typed })).product.id).toBe(product.id);
  });

  it("convierte un STEP con las medidas de la ficha y deja bajar el original", async () => {
    const step = new Uint8Array(gunzipSync(readFileSync(STEP)));
    const { product, note } = await keep(step, "HL-600.stp");
    expect(note).toBeNull();
    const saved = await getProduct(db, member, product.id);
    expect(saved.model3d).toMatchObject({
      format: "glb",
      ready: true,
      original: { format: "step" },
    });
    const [file] = await filesFor(db, member, product.id);
    const { blob, format } = await openItemFile(db, member, product.id, file!.id);
    expect(format).toBe("step");
    expect(blob.size).toBe(step.byteLength);
    expect(await keep(step, "HL-600.stp")).toMatchObject({ repeated: true });
  }, 60_000);

  it("un Revit se guarda y se dice que la maqueta no lo abre; uno que sí abre lo reemplaza", async () => {
    const { product, note } = await keep(RFA, "HL-600.rfa");
    expect(note).toMatch(/RFA original.*sigue viendo como antes.*STEP/);
    expect((await getProduct(db, member, product.id)).model3d).toMatchObject({ ready: false });
    await keep(new Uint8Array(GLB), "HL-600.glb");
    expect((await getProduct(db, member, product.id)).model3d).toMatchObject({ ready: true });
    await keep(Uint8Array.of(...RFA, 2), "HL-600 v2.rfa");
    expect((await getProduct(db, member, product.id)).model3d).toMatchObject({ ready: true });
  });

  it("un DWG que no dice ser 3D no cuenta como el 3D del equipo", async () => {
    const { product } = await keep(bytesOf("AC1032 plano"), "HL-600.dwg");
    expect((await getProduct(db, member, product.id)).model3d).toBeNull();
    expect(await filesFor(db, member, product.id)).toHaveLength(1);
    await keep(bytesOf("AC1032 plano"), "HL-600.dwg");
    expect((await getProduct(db, member, product.id)).model3d).toBeNull();
  });

  it("un DWG con volumen es el 3D aunque su nombre no lo diga, y da las medidas hasta que llega la ficha", async () => {
    const { product, ready, note } = await keepFile(
      db,
      member,
      bytesOf("AC1032 con volumen"),
      { target: fresh, permission, path: "HL-600.dwg" },
      { convert: async () => new Uint8Array(GLB) },
    );
    expect([ready, note]).toEqual([true, null]);
    const now = await getProduct(db, member, product.id);
    expect(now.model3d).toMatchObject({ ready: true, original: { format: "dwg" } });
    const { min, max } = now.model3d!.bounds!;
    const [w, h, d] = [0, 1, 2].map((i) => Math.round((max[i]! - min[i]!) * 1000));
    expect(now).toMatchObject({ dims: { w, d, h }, dimsFromModel: true });
    const text = "Hobart HL-600\nWidth 750 mm\nDepth 783 mm\nHeight 843 mm";
    await keep(PDF, "HL-600.pdf", { text });
    const read = await getProduct(db, member, product.id);
    expect(read.dims).toEqual({ w: 750, d: 783, h: 843 });
    expect(read.dimsFromModel).toBeUndefined();
  });

  it("no toma medidas de un OBJ, que no dice en qué unidad está", async () => {
    // 10 x 9 x 12 pulgadas: sin saberlo, serían 10 metros.
    const obj = bytesOf("v 0 0 0\nv 10 0 0\nv 10 9 0\nv 0 9 12\nf 1 2 3\nf 1 3 4\n");
    const { product, ready, note } = await keep(obj, "HL-600.obj");
    expect(ready).toBe(true);
    expect(note).toContain("no dice en qué unidad");
    expect((await getProduct(db, member, product.id)).dims).toBeNull();
  });

  it("un archivo roto se guarda y dice por qué no se abre y qué hacer", async () => {
    const { ready, note } = await keep(bytesOf("ISO-10303-21; roto"), "HL-600.step");
    expect(ready).toBe(false);
    expect(note).toMatch(/STEP original.*puede estar dañado.*versión que no leo.*STEP/);
  });

  it("un GLTF que viene sin sus otros archivos se guarda, y se dice qué sirve", async () => {
    const gltf = { asset: { version: "2.0" }, meshes: [], buffers: [{ uri: "a.bin" }] };
    const { product, ready, note } = await keep(bytesOf(JSON.stringify(gltf)), "HL-600.gltf");
    expect(ready).toBe(false);
    expect(note).toContain("GLB");
    expect(await filesFor(db, member, product.id)).toMatchObject([{ format: "gltf" }]);
  });

  it("toma las medidas de un IGES, que sí dice su unidad", async () => {
    const iges = join(
      import.meta.dirname,
      "../../../../../packages/model-convert/tests/files/horno.igs.gz",
    );
    const { product } = await keep(new Uint8Array(gunzipSync(readFileSync(iges))), "HL-600.igs");
    const { dims, model3d } = await getProduct(db, member, product.id);
    expect(model3d).toMatchObject({ ready: true, original: { format: "iges" } });
    expect(Math.abs(dims!.h - 1070)).toBeLessThan(10);
  });

  it("toma las medidas de un DWG sin unidad en milímetros, y lo dice", async () => {
    const { product, note } = await keepFile(
      db,
      member,
      bytesOf("AC1032 sin unidad"),
      { target: fresh, permission, path: "HL-600.dwg" },
      {
        convert: async (_bytes, _format, _dims, tell) => {
          tell?.("unitless");
          return new Uint8Array(GLB);
        },
      },
    );
    expect(note).toContain("Lo leí en milímetros");
    expect(await getProduct(db, member, product.id)).toMatchObject({ dimsFromModel: true });
  });

  it("dice cuando es un dibujo plano, y cuando al 3D le faltan partes", async () => {
    const as = (path: string, said: "flat" | "partial", glb: Uint8Array | null) =>
      keepFile(
        db,
        member,
        bytesOf(`AC1032 ${path}`),
        { target: { ...fresh, model: path }, permission, path: `${path} 3D.dwg` },
        {
          convert: async (_bytes, _format, _dims, tell) => {
            tell?.(said);
            return glb;
          },
        },
      );
    for (const repeated of [false, true]) {
      const flat = await as("P-100", "flat", null);
      expect(flat.repeated).toBe(repeated);
      expect(flat.flat).toBe(true);
      if (!repeated) expect(flat.note).toContain("plano");
      expect((await getProduct(db, member, flat.product.id)).model3d).toBeNull();
      expect(await filesFor(db, member, flat.product.id)).toMatchObject([{ flat: true }]);
    }
    const partial = await as("P-200", "partial", new Uint8Array(GLB));
    expect(partial.note).toContain("partes");
    expect((await getProduct(db, member, partial.product.id)).model3d).toMatchObject({
      ready: true,
      partial: true,
    });
    // Le puede faltar una pata o el ducto: de un 3D incompleto no sale una medida.
    expect(partial.note).toContain("no tomé sus medidas");
    expect((await getProduct(db, member, partial.product.id)).dims).toBeNull();
  });

  it("la ficha pone las medidas que faltan solo si nombra el modelo", async () => {
    const sizes = "Width 750 mm\nDepth 783 mm\nHeight 843 mm\nVoltage: 400 V";
    const other = await keep(PDF, "a.pdf", { text: `Hobart HL-800\n${sizes}` });
    expect((await getProduct(db, member, other.product.id)).dims).toBeNull();
    const pdf = bytesOf("%PDF-1.7 otra");
    await keep(pdf, "b.pdf", { text: `Hobart HL-600\n${sizes}` });
    const { dims, facts } = await getProduct(db, member, other.product.id);
    expect(dims).toEqual({ w: 750, d: 783, h: 843 });
    expect(facts).toMatchObject([{ type: "power", spec: "400 V" }]);
    const wrong = bytesOf("%PDF-1.7 tercera");
    await keep(wrong, "c.pdf", { text: "HL-600 Width 1 m\nDepth 1 m\nHeight 1 m" });
    expect((await getProduct(db, member, other.product.id)).dims).toEqual(dims);
  });

  it("a un equipo confirmado se le guarda el archivo sin cambiarlo", async () => {
    const { product } = await keep(JPG, "a.jpg");
    await changeProduct(db, member, product.id, { dims: { w: 100, d: 100, h: 100 } });
    await changeProduct(db, member, product.id, { confirmed: true });
    const { note } = await keep(new Uint8Array(GLB), "a.glb");
    expect(note).toMatch(/confirmado/);
    expect((await getProduct(db, member, product.id)).model3d).toBeNull();
    expect(await filesFor(db, member, product.id)).toHaveLength(2);
  });

  it("rechaza lo que no es, sin crear el equipo", async () => {
    const word = keep(RFA, "contrato.doc");
    await expect(word).rejects.toMatchObject({ code: "FILE" });
    await expect(keep(bytesOf("MZ programa"), "HL-600.step")).rejects.toMatchObject({
      code: "FILE",
    });
    await expect(keep(new Uint8Array(), "a.jpg")).rejects.toMatchObject({ code: "FILE" });
    expect(await own()).toEqual([]);
    expect(demoStore().read().asset).toEqual([]);
  });
});
