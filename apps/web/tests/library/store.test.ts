import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { writeGlb } from "@arquiagent/scene-core/glb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../lib/demo/store";
import { demoWeb } from "../../lib/library/demo";
import {
  changeProduct,
  getProduct,
  listProducts,
  openFile,
  optionPhoto,
  type Outside,
  readOption,
  removeProduct,
  saveOption,
  searchProducts,
} from "../../lib/library/store";
import { WebError } from "../../lib/library/firecrawl";
import type { Candidate } from "../../lib/library/types";
import type { Db } from "../../lib/plans/store";

// Corre sobre la base de demostración: el mismo código que usa la app, con archivos de verdad.
let dir: string;
let db: Db;
const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "libreria-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  db = demoClient() as Db;
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const GLB = writeGlb({
  json: {
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      { componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 1] } as never,
    ],
  },
  bin: new Uint8Array(4),
});
const chair: Candidate = {
  origin: "polyhaven",
  url: "https://polyhaven.com/a/silla",
  site: "polyhaven.com",
  title: "Silla de prueba",
  brand: null,
  model: null,
  family: "furniture",
  category: "silla",
  mount: "floor",
  state: "read",
  dims: { w: 500, d: 510, h: 900 },
  dimsSource: "Poly Haven",
  dimsUnclear: false,
  photo: "https://cdn.polyhaven.com/a.png",
  file: { url: "https://api.polyhaven.com/files/silla", format: "glb" },
  ready: true,
  license: "CC0",
  licenseUrl: "https://polyhaven.com/license",
  attribution: "Poly Haven (Ana)",
  saved: null,
};
const outside: Outside = {
  web: demoWeb,
  haven: async () => [chair],
  identify: async () => ({ what: "silla", brand: null, model: null }),
};
const files = { download: async () => PNG, downloadHaven: async () => GLB };
const search = (text: string, photo: Uint8Array | null = null) =>
  searchProducts(db, member, { text, photo }, outside);

describe("librería", () => {
  it("parte con las piezas genéricas", async () => {
    const names = (await listProducts(db, member, { text: "hornos" })).map((item) => item.name);
    expect(names).toEqual(["Horno combi", "Horno de convección"]);
  });

  // Abre un proceso de verdad por archivo: con el equipo ocupado, 5 s no alcanzan.
  it.each([
    ["horno.fbx", "fbx", true],
    ["horno.obj", "obj", true],
    ["horno.step.gz", "step", true],
    ["dañado", "fbx", false],
  ])(
    "%s del fabricante se ve en la maqueta, y el original se guarda",
    async (name, format, ok) => {
      const at = join(import.meta.dirname, "../../../../packages/model-convert/tests/files", name);
      const raw = ok ? readFileSync(at) : Buffer.from("Kaydara FBX Binary cortado");
      const bytes = new Uint8Array(name.endsWith(".gz") ? gunzipSync(raw) : raw);
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const found = await search("silla");
      const option = found.candidates.findIndex((item) => item.origin === "polyhaven");
      const { product, missing } = await saveOption(
        db,
        member,
        { search: found.id, option },
        { download: async () => PNG, downloadHaven: async () => bytes },
      );
      // Sin convertir, sigue con la forma genérica: nada se pierde.
      expect(missing).toEqual([]);
      expect(product.model3d).toMatchObject({ format: ok ? "glb" : format, ready: ok });
      const file = await openFile(db, member, product.id, "modelo");
      const start = Buffer.from(await file.blob.arrayBuffer()).toString("latin1", 0, 4);
      expect(start).toBe(ok ? "glTF" : "Kayd");
      const { data } = await db.from("asset").select("meta").eq("kind", "model").single();
      if (ok) expect(data?.meta).toMatchObject({ original: { format } });
      if (ok) {
        const { blob, format: as } = await openFile(db, member, product.id, "original");
        expect([as, blob.size]).toEqual([format, bytes.byteLength]);
        expect(product.model3d?.original?.url).toMatch(/\/archivo\/original$/);
      } else {
        await expect(openFile(db, member, product.id, "original")).rejects.toThrow();
      }
      log.mockRestore();
    },
    30_000,
  );

  it("busca, guarda con sus archivos y lo encuentra después", async () => {
    const found = await search("silla");
    expect(found.query).toBe("silla");
    const option = found.candidates.findIndex((item) => item.origin === "polyhaven");
    // Buscar no guarda nada en la librería (L-2).
    expect((await listProducts(db, member)).every((item) => item.generic)).toBe(true);

    const saved = await saveOption(db, member, { search: found.id, option }, files);
    expect(saved).toMatchObject({
      repeated: false,
      missing: [],
      product: {
        name: "Silla de prueba",
        dims: { w: 500, d: 510, h: 900 },
        license: "CC0",
        confirmed: false,
        source: { site: "polyhaven.com" },
        model3d: { format: "glb", ready: true, bounds: { min: [0, 0, 0], max: [1, 1, 1] } },
      },
    });
    const { id } = saved.product;
    expect(saved.product.photo).toBe(`/api/libreria/${id}/archivo/foto`);
    const photo = await openFile(db, member, id, "foto");
    expect(new Uint8Array(await photo.blob.arrayBuffer())).toEqual(PNG);
    expect((await openFile(db, member, id, "modelo")).format).toBe("glb");

    // Dos veces es un solo producto (L-6), y la búsqueda siguiente lo muestra guardado.
    const again = await saveOption(db, member, { search: found.id, option }, files);
    expect(again).toMatchObject({ repeated: true, product: { id } });
    expect((await search("silla")).candidates[option]?.saved).toBe(id);
    expect(await listProducts(db, member, { ids: [id] })).toHaveLength(1);
  });

  it("un sitio nuevo no se lee ni se guarda hasta que la persona lo permite", async () => {
    const { id, candidates } = await search("refrigerador");
    const option = candidates.findIndex((item) => item.site === "truemfg.com");
    expect(candidates[option]).toMatchObject({ state: "blocked", dims: null });
    await expect(saveOption(db, member, { search: id, option }, files)).rejects.toMatchObject({
      code: "SITE",
    });
    const read = await readOption(db, member, id, option, outside);
    expect(read).toMatchObject({ state: "read", dims: { w: 1375, d: 750, h: 1991 } });
    const { product } = await saveOption(db, member, { search: id, option }, files);
    expect(product).toMatchObject({ model: "TS-49-HC", dims: { w: 1375, d: 750, h: 1991 } });
    // Desde ahora ese sitio se lee solo.
    const next = await search("refrigerador");
    expect(next.candidates.find((item) => item.site === "truemfg.com")?.state).toBe("read");
  });

  it("dos opciones leídas a la vez quedan las dos", async () => {
    const { id, candidates } = await search("refrigerador");
    const blocked = candidates.flatMap((item, i) => (item.state === "blocked" ? [i] : []));
    expect(blocked).toHaveLength(2);
    await Promise.all(blocked.map((option) => readOption(db, member, id, option, outside)));
    const stored = JSON.parse(readFileSync(join(dir, "db.json"), "utf8")).library_search;
    const row = stored.find((item: { id: string }) => item.id === id);
    expect(row.candidates.filter((item: Candidate) => item.state === "blocked")).toEqual([]);
  });

  it("un sitio reservado para otra cosa no se abre, y sin saldo lo dice", async () => {
    const { id, candidates } = await search("refrigerador");
    const option = candidates.findIndex((item) => item.site === "truemfg.com");
    await db
      .from("source_allowlist")
      .insert({ org_id: member.orgId, domain: "truemfg.com", purpose: "assets" });
    await expect(readOption(db, member, id, option, outside)).rejects.toMatchObject({
      code: "SITE",
    });
    const other = candidates.findIndex((item) => item.site === "example.com");
    const broke = {
      ...demoWeb,
      read: async () => {
        throw new WebError("limit");
      },
    };
    await expect(readOption(db, member, id, other, { web: broke })).rejects.toMatchObject({
      code: "LIMIT",
    });
  });

  it("la foto de una opción pasa por el servidor, y solo si es una foto", async () => {
    const { id, candidates } = await search("silla");
    const option = candidates.findIndex((item) => item.photo !== null);
    expect((await optionPhoto(db, member, id, option, files)).format).toBe("png");
    const svg = async () => new TextEncoder().encode("<svg/>");
    await expect(optionPhoto(db, member, id, option, { download: svg })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("con una foto busca lo que se ve; sin IA lo dice", async () => {
    expect((await search("", PNG)).query).toBe("silla");
    await expect(
      searchProducts(db, member, { text: "", photo: PNG }, { ...outside, identify: null }),
    ).rejects.toMatchObject({ code: "NO_AI" });
  });

  it("si un archivo no baja o no es lo que dice, guarda el producto y avisa", async () => {
    const { id, candidates } = await search("silla");
    const option = candidates.findIndex((item) => item.origin === "polyhaven");
    const html = new TextEncoder().encode("<html>");
    const saved = await saveOption(
      db,
      member,
      { search: id, option },
      { download: async () => html, downloadHaven: async () => null },
    );
    expect(saved.missing).toEqual(["photo", "model"]);
    expect(saved.product).toMatchObject({ photo: null, model3d: null });
    // Guardar de nuevo busca lo que faltó, sin repetir el producto.
    const again = await saveOption(db, member, { search: id, option }, files);
    expect(again).toMatchObject({
      repeated: true,
      missing: [],
      product: { id: saved.product.id, model3d: { ready: true } },
    });
    expect(again.product.photo).not.toBeNull();
  });

  it("usa las medidas de la persona y deja de citar la página", async () => {
    const { id, candidates } = await search("silla");
    const option = candidates.findIndex((item) => item.origin === "polyhaven");
    const dims = { w: 1, d: 2, h: 3 };
    const { product } = await saveOption(
      db,
      member,
      { search: id, option, dims, category: "Sillón" },
      files,
    );
    expect(product).toMatchObject({ dims, category: "sillón" });
    const stored = JSON.parse(readFileSync(join(dir, "db.json"), "utf8"));
    expect(stored.catalog_item[0].dims_source).toBeNull();
  });

  it("se corrige y se quita mientras no está confirmado", async () => {
    const { id: searchId, candidates } = await search("silla");
    const option = candidates.findIndex((item) => item.origin === "polyhaven");
    const { product } = await saveOption(db, member, { search: searchId, option }, files);
    const { id } = product;
    expect((await changeProduct(db, member, id, { name: "Silla A" })).name).toBe("Silla A");
    expect((await changeProduct(db, member, id, { confirmed: true })).confirmed).toBe(true);
    await expect(changeProduct(db, member, id, { name: "B" })).rejects.toMatchObject({
      code: "CONFIRMED",
    });
    await expect(removeProduct(db, member, id)).rejects.toMatchObject({ code: "CONFIRMED" });
  });

  it("lo quitado y lo que no existe no está", async () => {
    const { id: searchId, candidates } = await search("silla");
    const option = candidates.findIndex((item) => item.origin === "polyhaven");
    const { product } = await saveOption(db, member, { search: searchId, option }, files);
    await removeProduct(db, member, product.id);
    await expect(getProduct(db, member, product.id)).rejects.toMatchObject({ status: 404 });
    await expect(getProduct(db, member, "base:nada")).rejects.toMatchObject({ status: 404 });
    await expect(
      saveOption(db, member, { search: searchId, option: 40 }, files),
    ).rejects.toMatchObject({
      status: 404,
    });
  });
});
