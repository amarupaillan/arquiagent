import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import prettier from "prettier";
import { describe, expect, it } from "vitest";

import { buildOpJsonSchema, OP_NAMES } from "../src/index.ts";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const committed = readFileSync(resolve(packageDir, "schema/op.schema.json"), "utf8");

describe("JSON Schema exportado", () => {
  it("coincide byte a byte con schema/op.schema.json tras formatear con prettier", async () => {
    const json = `${JSON.stringify(buildOpJsonSchema(), null, 2)}\n`;
    const config = await prettier.resolveConfig(resolve(packageDir, "schema/op.schema.json"));
    const formatted = await prettier.format(json, {
      ...config,
      filepath: resolve(packageDir, "schema/op.schema.json"),
    });
    expect(formatted).toBe(committed);
  });

  it("es determinista: dos generaciones son idénticas", () => {
    expect(JSON.stringify(buildOpJsonSchema())).toBe(JSON.stringify(buildOpJsonSchema()));
  });

  it("describe una unión con el mismo número de variantes que OP_NAMES", () => {
    const schema = buildOpJsonSchema() as { oneOf: unknown[]; title: string };
    expect(schema.title).toBe("Op");
    expect(schema.oneOf).toHaveLength(OP_NAMES.length);
    expect(OP_NAMES).toHaveLength(45);
  });

  it("declara que ningún parche puede estar vacío (minProperties)", () => {
    const schema = buildOpJsonSchema() as { $defs: Record<string, { minProperties?: number }> };
    const patches = Object.keys(schema.$defs).filter((name) => name.endsWith("Patch"));
    expect(patches).toHaveLength(11);
    for (const name of patches) expect(schema.$defs[name]?.minProperties).toBe(1);
  });

  it("nombra las definiciones compartidas (Pt, Ref, WallPatch) en $defs", () => {
    const schema = buildOpJsonSchema() as { $defs: Record<string, unknown> };
    for (const name of ["Pt", "Ref", "RefWallEnd", "WallPatch", "OpeningPatch", "DimAddOp"]) {
      expect(schema.$defs).toHaveProperty(name);
    }
  });
});
