import { describe, expect, it } from "vitest";

import { FILE_MAX, unpack } from "../../../lib/library/intake/unpack";
import { MAX_ENTRIES, readZip } from "../../../lib/library/intake/zip";
import { zipOf } from "./zip";

const pick = (path: string, file: Blob) => ({ path, file });
const textOf = async (blob: Blob | undefined) => blob?.text();

describe("abrir un ZIP", () => {
  it("lee lo comprimido y lo guardado tal cual, con comentario al final", async () => {
    const zip = zipOf(
      [
        { path: "True/T-49.step", data: "ISO-10303-21;".repeat(500) },
        { path: "True/ficha.pdf", data: "%PDF-1.7", store: true },
        { path: "True/", data: "", store: true },
        { path: "__MACOSX/True/._T-49.step", data: "x" },
      ],
      "hecho por la marca",
    );
    const entries = await readZip(zip);
    expect(entries.map(({ path }) => path)).toEqual(["True/T-49.step", "True/ficha.pdf"]);
    expect(await textOf(await entries[0]?.open(FILE_MAX))).toBe("ISO-10303-21;".repeat(500));
    expect(await textOf(await entries[1]?.open(FILE_MAX))).toBe("%PDF-1.7");
  });

  it("entiende las tildes de un ZIP antiguo de Windows", async () => {
    const zip = zipOf([
      { path: "", rawName: Buffer.from("Campana\\Extracción.pdf", "latin1"), data: "a" },
    ]);
    expect((await readZip(zip))[0]?.path).toBe("Campana/Extracción.pdf");
  });

  // Lo que crece más de lo que dijo se corta: no se llega a llenar la memoria.
  it("no abre uno que miente sobre su tamaño, ni uno que pesa demasiado", async () => {
    const bomb = await readZip(
      zipOf([{ path: "a.obj", data: Buffer.alloc(30_000_000), says: 10 }]),
    );
    await expect(bomb[0]?.open(FILE_MAX)).rejects.toMatchObject({ why: "damaged" });
    const big = await readZip(zipOf([{ path: "a.obj", data: "abc", says: FILE_MAX + 1 }]));
    await expect(big[0]?.open(FILE_MAX)).rejects.toMatchObject({ why: "too_big" });
  });

  it.each([
    ["con clave", { flags: 1 }, "locked"],
    ["con otra compresión", { method: 14 }, "unsupported"],
  ])("%s: lo dice", async (_, bad, why) => {
    const [entry] = await readZip(zipOf([{ path: "a.obj", data: "abc", ...bad }]));
    await expect(entry?.open(FILE_MAX)).rejects.toMatchObject({ why });
  });

  it("rechaza lo que no es un ZIP, uno cortado y uno con demasiados archivos", async () => {
    await expect(readZip(new Blob(["hola"]))).rejects.toMatchObject({ why: "damaged" });
    const whole = zipOf([{ path: "a.obj", data: "abc" }]);
    await expect(readZip(whole.slice(0, whole.size - 10))).rejects.toMatchObject({
      why: "damaged",
    });
    await expect(readZip(whole.slice(8))).rejects.toMatchObject({ why: "damaged" });
    const many = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => ({
      path: `${i}.obj`,
      data: "",
    }));
    await expect(readZip(zipOf(many))).rejects.toMatchObject({ why: "too_many" });
  });
});

describe("lo que trae la persona", () => {
  it("los ZIP de adentro tienen un tope entre todos: muchos chicos no llenan la memoria", async () => {
    const big = zipOf([{ path: "relleno.glb", data: Buffer.alloc(400_000), store: true }]);
    const data = Buffer.from(await big.arrayBuffer());
    const bomb = zipOf(["a", "b", "c", "d"].map((name) => ({ path: `${name}.zip`, data })));
    expect(bomb.size).toBeLessThan(10_000);
    const { found, closed } = await unpack([pick("x.zip", bomb)], 0, 1_000_000);
    expect(found.map(({ path }) => path)).toEqual(["x/a/relleno.glb", "x/b/relleno.glb"]);
    expect(closed.map(({ path }) => path)).toEqual(["x/c.zip", "x/d.zip"]);
    expect(closed[0]?.why).toContain("pesan demasiado juntos");
  });

  it("abre un ZIP dentro de otro y dice por qué aparta lo demás", async () => {
    const deep = zipOf([{ path: "x.obj", data: "v 1 2 3" }]);
    const inner = zipOf([
      { path: "T-49.fbx", data: "fbx" },
      { path: "otro.zip", data: Buffer.from(await deep.arrayBuffer()) },
    ]);
    const outer = zipOf([
      { path: "3D.zip", data: Buffer.from(await inner.arrayBuffer()) },
      { path: "precios.xlsx", data: "x" },
      { path: "T-49 2D.dwg", data: "x" },
    ]);
    const { found, closed } = await unpack([
      pick("True.zip", outer),
      pick("roto.zip", new Blob(["nada"])),
      pick("vacia.pdf", new Blob([])),
      pick(".DS_Store", new Blob(["x"])),
      pick("foto.JPG", new Blob(["x"])),
    ]);
    expect(found.map(({ path, kind }) => [path, kind])).toEqual([
      ["True/3D/T-49.fbx", "model"],
      ["foto.JPG", "photo"],
    ]);
    expect(new Set(found.map(({ id }) => id)).size).toBe(2);
    expect(await textOf(await found[0]?.open())).toBe("fbx");
    expect(closed.map(({ path }) => path)).toEqual([
      "True/3D/otro.zip",
      "True/precios.xlsx",
      "True/T-49 2D.dwg",
      "roto.zip",
      "vacia.pdf",
    ]);
    expect(closed.every(({ why }) => why.length > 5)).toBe(true);
  });
});
