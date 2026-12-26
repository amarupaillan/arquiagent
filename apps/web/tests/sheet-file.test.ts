import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { apply, type Doc, emptyDoc } from "@arquiagent/plan-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  chileanDate,
  ifcPayload,
  pythonFor,
  uvPath,
  renderSheet,
  sheetFileName,
  sheetPayload,
} from "../lib/plans/sheet-file";

describe("nombre y fecha del archivo", () => {
  it("queda sin tildes ni símbolos", () => {
    expect(sheetFileName("Cocina Ñuñoa / 2º piso", 3, "pdf")).toBe("cocina-nunoa-2-piso-v3.pdf");
    expect(sheetFileName("../../etc/passwd", 1, "dxf")).toBe("etc-passwd-v1.dxf");
    expect(sheetFileName("🍳", 2, "pdf")).toBe("plano-v2.pdf");
  });

  it("usa el día de Chile aunque en el servidor ya sea mañana", () => {
    expect(chileanDate(new Date("2026-12-12T01:00:00Z"))).toBe("11-12-2026");
  });
});

it("manda al exportador el plano, la hoja y la viñeta", () => {
  const built = apply(emptyDoc(), [
    {
      op: "wall.add",
      id: "w1",
      a: { x: 0, y: 0 },
      b: { x: 3000, y: 0 },
      thickness: 150,
      kind: "existing",
    },
  ] as never);
  if (!built.ok) throw new Error(built.error.message);
  const doc: Doc = built.value;
  const payload = JSON.parse(
    sheetPayload("dxf", {
      doc,
      company: "Techline",
      name: 'Cocina "Sur"',
      version: 4,
      createdAt: new Date("2026-12-11T15:00:00Z"),
    }),
  );
  expect(payload.format).toBe("dxf");
  expect(payload.doc).toEqual(JSON.parse(JSON.stringify(doc)));
  expect(payload.sheet.paper.name).toBe("A4");
  expect(payload.title).toEqual({
    company: "Techline",
    name: 'Cocina "Sur"',
    version: 4,
    date: "11-12-2026",
    status: "Borrador",
  });
});

describe("correr el exportador", () => {
  let folder = "";
  /** Programa de mentira que recibe los mismos argumentos que Python. */
  const program = (name: string, body: string): string => {
    const path = join(folder, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o700);
    return path;
  };
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "sheet-file-"));
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("devuelve lo que sale y le pasa los datos por la entrada", async () => {
    const bytes = await renderSheet("hola", { CAD_PYTHON: program("eco", "cat"), PATH: "/bin" });
    expect(new TextDecoder().decode(bytes)).toBe("hola");
  });

  it("no le entrega al exportador las claves del servidor", async () => {
    const env = {
      CAD_PYTHON: program("env", "cat >/dev/null; env"),
      PATH: "/usr/bin:/bin",
      ALGUNA_CLAVE: "no-debe-salir",
    };
    expect(new TextDecoder().decode(await renderSheet("x", env))).not.toContain("no-debe-salir");
  });

  it("falla si el exportador falla, no entrega nada o no existe", async () => {
    const broken = program("malo", "cat >/dev/null; echo 'no pude' >&2; exit 1");
    await expect(renderSheet("x", { CAD_PYTHON: broken, PATH: "/bin" })).rejects.toThrow("no pude");
    const silent = program("mudo", "cat >/dev/null");
    await expect(renderSheet("x", { CAD_PYTHON: silent, PATH: "/bin" })).rejects.toThrow();
    await expect(renderSheet("x", { CAD_PYTHON: join(folder, "no-existe") })).rejects.toThrow();
  });
});

describe("exportar a IFC", () => {
  it("la librería pesada se agrega al usarlo, salvo que el servidor ya diga qué Python", () => {
    expect(pythonFor("ifc_export", {})[0]).toMatch(/(^|\/)uv$/);
    expect(pythonFor("ifc_export", {})).toContain("ifc");
    expect(pythonFor("ifc_export", { CAD_PYTHON: "/opt/python" })).toEqual(["/opt/python"]);
    expect(pythonFor("plan_sheet", {})[0]).toMatch(/\.venv\/bin\/python$/);
  });

  it("encuentra uv aunque el servicio del Mac no lo tenga en su PATH", () => {
    const env = { PATH: "/usr/bin:/bin", HOME: "/h" };
    for (const at of ["/h/.local/bin/uv", "/opt/homebrew/bin/uv", "/usr/bin/uv"]) {
      expect(uvPath(env, (path) => path === at)).toBe(at);
    }
    expect(uvPath(env, () => false)).toBe("uv");
  });

  it("manda al escritor las piezas de la versión guardada", () => {
    const built = apply(emptyDoc(), [
      {
        op: "wall.add",
        id: "w1",
        a: { x: 0, y: 0 },
        b: { x: 3000, y: 0 },
        thickness: 150,
        kind: "existing",
      },
    ]);
    if (!built.ok) throw new Error(built.error.message);
    const data = { doc: built.value, company: "PRUEBA", name: "Cocina", version: 2 };
    const job = JSON.parse(ifcPayload("p", { ...data, createdAt: new Date() }));
    expect(job).toMatchObject({ planId: "p", title: { name: "Cocina", version: 2 } });
    expect(job.items.map((item: { ifcClass: string }) => item.ifcClass)).toContain("IfcWall");
  });
});
