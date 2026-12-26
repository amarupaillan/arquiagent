import { parseGlb, writeGlb } from "@arquiagent/scene-core/glb";
import { describe, expect, it, vi } from "vitest";

import { fetchFile, formatOf, isPublicIp, type Open } from "../../lib/library/fetch-file";
import { packGlb, readyBounds } from "../../lib/library/glb";
import { downloadPolyHaven, searchPolyHaven } from "../../lib/library/polyhaven";
import { kindOf } from "../../lib/library/kinds";

const text = (value: string) => new TextEncoder().encode(value);
const answers = (routes: Record<string, { to?: string; body?: string }>) => {
  const opened: string[] = [];
  const open: Open = async (url) => {
    opened.push(url.href);
    const route = routes[url.href];
    const body = (async function* () {
      yield text(route?.body ?? "");
    })();
    return {
      status: route?.to ? 302 : route ? 200 : 404,
      location: route?.to,
      body: Object.assign(body, { destroy: () => undefined }),
    };
  };
  return { open, opened };
};

describe("bajar archivos", () => {
  it("nunca llega a una red privada", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "255.255.255.255",
      "::1",
      "::ffff:127.0.0.1",
      "fd00::1",
      "fe80::1",
      "2002:7f00:1::",
    ]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
    expect(isPublicIp("93.184.216.34")).toBe(true);
    expect(isPublicIp("2606:2800:220:1::1")).toBe(true);
  });

  it("un nombre que apunta al propio equipo no se abre", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // `localhost.` con otro nombre: se resuelve en el equipo, sin salir a internet.
    expect(await fetchFile("https://localhost.localdomain/x", { max: 10 })).toBeNull();
    log.mockRestore();
  });

  it("revisa cada salto de una redirección", async () => {
    const allowed = (url: URL) => url.hostname.endsWith("marca.com");
    const { open, opened } = answers({
      "https://marca.com/a": { to: "https://cdn.marca.com/b" },
      "https://cdn.marca.com/b": { body: "ok" },
      "https://marca.com/mal": { to: "https://otro.com/b" },
      "https://marca.com/local": { to: "http://127.0.0.1/b" },
      "https://marca.com/ciclo": { to: "https://marca.com/ciclo" },
    });
    const get = (url: string) => fetchFile(url, { max: 10, allowed, open });
    expect(await get("https://marca.com/a")).toEqual(text("ok"));
    expect(await get("https://marca.com/mal")).toBeNull();
    expect(await get("https://marca.com/local")).toBeNull();
    expect(await get("https://marca.com/ciclo")).toBeNull();
    expect(await get("https://marca.com/nada")).toBeNull();
    expect(opened).not.toContain("https://otro.com/b");
  });

  it("corta lo que pesa de más", async () => {
    const { open } = answers({ "https://a.com/x": { body: "12345678901" } });
    expect(await fetchFile("https://a.com/x", { max: 10, open })).toBeNull();
  });

  it("reconoce por el contenido", () => {
    expect(formatOf(text("AC1032xxxx"))).toBe("dwg");
    expect(formatOf(text("glTF...."))).toBe("glb");
    expect(formatOf(text("; FBX 7.4.0 project file"))).toBe("fbx");
    expect(formatOf(text("# hecho en X\nmtllib a.mtl\no horno\nv 0.1 -2 3e-2\n"))).toBe("obj");
    for (const start of [
      "\u{feff}# hecho en X\n",
      "vn 0 0 1\n",
      "g\n",
      "#largo\n".repeat(20_000),
    ]) {
      expect(formatOf(new TextEncoder().encode(`${start}v .5 -.2 +1\n`))).toBe("obj");
    }
    const stl = new Uint8Array(84 + 50 * 2);
    stl[80] = 2;
    expect(formatOf(stl)).toBe("stl");
    expect(formatOf(stl.slice(0, 150))).toBeNull();
    expect(formatOf(text("solid caja\n  facet normal 0 0 1\n"))).toBe("stl");
    const max = new Uint8Array(20);
    max.set([0x4d, 0x4d, 20]);
    expect(formatOf(max)).toBe("3ds");
    // Una foto TIFF también empieza con "MM".
    max.set([0x4d, 0x4d, 0, 42]);
    expect(formatOf(max)).toBeNull();
    expect(formatOf(text(`${"Hecho en X".padEnd(72)}S      1\n`))).toBe("iges");
    expect(formatOf(text(`${" ".repeat(72)}S0000001\n,,31H`))).toBe("iges");
    expect(formatOf(text("  0\r\nSECTION\r\n  2\r\nHEADER\r\n"))).toBe("dxf");
    expect(formatOf(text("999\nhecho en X\n0\nSECTION\n2\nENTITIES\n"))).toBe("dxf");
    expect(formatOf(text("AutoCAD Binary DXF\r\n\x1a\0"))).toBe("dxf");
    expect(formatOf(text("0\nOTRA COSA\n"))).toBeNull();
    expect(formatOf(text('<?xml version="1.0"?>\n<COLLADA xmlns="x">'))).toBe("dae");
    expect(formatOf(text('{"asset":{"version":"2.0"},"meshes":[]}'))).toBe("gltf");
    expect(formatOf(text('{"asset":1}'))).toBeNull();
    expect(formatOf(text("{roto"))).toBeNull();
    expect(formatOf(text("# Manual\nv 1.0 de la ficha"))).toBeNull();
    expect(formatOf(text("<html>\nv 1 2 3\n"))).toBeNull();
    expect(formatOf(text("<html>"))).toBeNull();
    expect(formatOf(text("<svg onload=1>"))).toBeNull();
    expect(formatOf(new Uint8Array())).toBeNull();
  });
});

const gltf = (extra: object = {}) => ({
  asset: { version: "2.0" },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, translation: [1, 0, 0], scale: [2, 1, 1] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 2, 3] },
  ],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  buffers: [{ byteLength: 36 }],
  ...extra,
});
const glb = (extra: object = {}) => writeGlb({ json: gltf(extra), bin: new Uint8Array(36) });

describe("archivos GLB", () => {
  it("mide con las transformaciones de sus nodos", () => {
    expect(readyBounds(glb())).toEqual({ min: [1, 0, 0], max: [3, 2, 3] });
  });

  it("no está listo si pide otros archivos, un decodificador o está dañado", () => {
    expect(readyBounds(glb({ images: [{ uri: "https://espia.com/a.png" }] }))).toBeNull();
    expect(readyBounds(glb({ extensionsRequired: ["KHR_draco_mesh_compression"] }))).toBeNull();
    expect(readyBounds(glb({ nodes: [{ children: [0] }] }))).toBeNull();
    expect(readyBounds(glb({ nodes: [] }))).toBeNull();
    expect(readyBounds(glb().subarray(0, 40))).toBeNull();
    expect(readyBounds(text("hola"))).toBeNull();
  });

  it("un archivo chico que repite mallas miles de veces no la congela", () => {
    const start = Date.now();
    const primitives = Array.from({ length: 20_000 }, () => ({ attributes: { POSITION: 0 } }));
    const nodes = Array.from({ length: 20_000 }, () => ({ mesh: 0 }));
    const scenes = [{ nodes: nodes.map((_, i) => i) }];
    expect(readyBounds(glb({ meshes: [{ primitives }], nodes, scenes }))).toBeNull();
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it("junta un glTF y sus archivos en uno solo", () => {
    const source = gltf({
      buffers: [{ uri: "a.bin", byteLength: 36 }],
      images: [{ uri: "textures/a%20b.jpg" }],
    });
    const packed = packGlb(
      text(JSON.stringify(source)),
      new Map([
        ["a.bin", new Uint8Array(36)],
        ["textures/a b.jpg", text("foto!")],
      ]),
    );
    expect(readyBounds(packed)).toEqual({ min: [1, 0, 0], max: [3, 2, 3] });
    const { json, bin } = parseGlb(packed);
    expect(json.images).toEqual([{ mimeType: "image/jpeg", bufferView: 1 }]);
    const view = json.bufferViews?.[1];
    expect(new TextDecoder().decode(bin.subarray(view?.byteOffset, 36 + 5))).toBe("foto!");
    expect(() => packGlb(text(JSON.stringify(source)), new Map())).toThrow();
  });
});

describe("Poly Haven", () => {
  const files: Record<string, unknown> = {
    "https://api.polyhaven.com/assets?type=models": {
      silla_a: {
        name: "Silla A",
        category: "Furniture/Seating/Chairs",
        download_count: 1,
        dimensions: [500.4, 510, 900],
        authors: { Ana: "All" },
      },
      silla_b: { name: "Silla B", category: "Furniture/Seating/Chairs", download_count: 9 },
      limon: { name: "Limón", category: "Food", download_count: 99 },
    },
    "https://api.polyhaven.com/files/silla_a": {
      gltf: {
        "1k": {
          gltf: {
            url: "https://dl.polyhaven.org/a.gltf",
            include: { "a.bin": { url: "https://dl.polyhaven.org/a.bin", size: 36 } },
          },
        },
      },
    },
    "https://dl.polyhaven.org/a.gltf": gltf({ buffers: [{ uri: "a.bin", byteLength: 36 }] }),
    "https://dl.polyhaven.org/a.bin": "0".repeat(34),
  };
  const download = async (url: string) => (url in files ? text(JSON.stringify(files[url])) : null);

  it("busca por tipo, con su licencia y su crédito", async () => {
    const found = await searchPolyHaven(kindOf("sillas")!, download);
    expect(found.map((item) => item.title)).toEqual(["Silla B", "Silla A"]);
    expect(found[0]?.dims).toBeNull();
    expect(found[1]).toMatchObject({
      dims: { w: 500, d: 510, h: 900 },
      license: "CC0",
      attribution: "Poly Haven (Ana)",
      ready: true,
    });
    expect(await searchPolyHaven(kindOf("horno")!, download)).toEqual([]);
  });

  it("baja el modelo armado, y nada si pesa de más", async () => {
    const url = "https://api.polyhaven.com/files/silla_a";
    expect(readyBounds((await downloadPolyHaven(url, 10_000, download))!)).not.toBeNull();
    expect(await downloadPolyHaven(url, 20, download)).toBeNull();
  });
});
