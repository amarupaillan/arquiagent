import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  type CliError,
  runCli,
  type CliResult,
  V1_COLLECTIONS,
  V2_COLLECTIONS,
} from "../bin/plan-core-cli.mts";
import { emptyDoc } from "../src/index.ts";
import { fixture } from "./helpers.ts";

const CLI = fileURLToPath(new URL("../bin/plan-core-cli.mts", import.meta.url));

const wallOps = [
  { op: "wall.add", id: "w1", a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 150 },
  { op: "opening.add", id: "o1", wall_id: "w1", offset: 500, width: 900, type: "door" },
];

type Json = Record<string, unknown>;

function docOf(result: CliResult): Json {
  const { output } = result;
  if (!output.ok || !("doc" in output)) {
    throw new Error(`se esperaba un documento: ${JSON.stringify(output)}`);
  }
  return output.doc as unknown as Json;
}

function errorOf(result: CliResult): CliError {
  const { output } = result;
  if (output.ok) {
    throw new Error(`se esperaba un error: ${JSON.stringify(output)}`);
  }
  return output.error;
}

function runProcess(args: string[], input: string): { status: number | null; body: Json } {
  const run = spawnSync(process.execPath, ["--experimental-strip-types", CLI, ...args], {
    input,
    encoding: "utf8",
  });
  return { status: run.status, body: JSON.parse(run.stdout) as Json };
}

describe("plan-core CLI: apply", () => {
  it("aplica operaciones sobre un documento vacío y devuelve el documento", () => {
    const result = runCli("apply", { ops: wallOps });
    expect(result.exitCode).toBe(0);
    const doc = docOf(result);
    expect(Object.keys(doc.walls as Json)).toEqual(["w1"]);
    expect(Object.keys(doc.openings as Json)).toEqual(["o1"]);
  });

  it("parte de un documento dado cuando se envía `doc`", () => {
    const first = docOf(runCli("apply", { ops: wallOps }));
    const result = runCli("apply", {
      doc: first,
      ops: [
        { op: "opening.delete", id: "o1" },
        { op: "wall.delete", id: "w1" },
      ],
    });
    expect(result.exitCode).toBe(0);
    expect(Object.keys(docOf(result).walls as Json)).toEqual([]);
  });

  it("una operación que no cumple el esquema sale con INVALID_OP y su índice", () => {
    const result = runCli("apply", { ops: [wallOps[0], { op: "wall.add", a: { x: 0, y: 0 } }] });
    expect(result.exitCode).toBe(1);
    const error = errorOf(result);
    expect(error.code).toBe("INVALID_OP");
    expect(error.opIndex).toBe(1);
  });

  it("un vano que apunta a un muro inexistente falla con NOT_FOUND y su índice", () => {
    const result = runCli("apply", { ops: [{ ...wallOps[1], wall_id: "no-existe" }] });
    expect(result.exitCode).toBe(1);
    const error = errorOf(result);
    expect(error.code).toBe("NOT_FOUND");
    expect(error.message).toContain("no-existe");
    expect(error.opIndex).toBe(0);
  });

  it("rechaza una entrada sin `ops` como INVALID_INPUT", () => {
    const result = runCli("apply", [1, 2]);
    expect(result.exitCode).toBe(1);
    expect(errorOf(result).code).toBe("INVALID_INPUT");
    expect(errorOf(result).message).toContain('{"ops"');
  });

  it("rechaza `doc` que no es un objeto o al que le falta una colección", () => {
    expect(errorOf(runCli("apply", { doc: 5, ops: [] })).code).toBe("INVALID_INPUT");
    const withoutWalls: Json = { ...emptyDoc() };
    delete withoutWalls.walls;
    const result = runCli("apply", { doc: withoutWalls, ops: [] });
    expect(result.exitCode).toBe(1);
    expect(errorOf(result)).toMatchObject({
      code: "INVALID_INPUT",
      message: "doc.walls debe ser un objeto",
    });
  });
});

describe("plan-core CLI: validate", () => {
  it("devuelve las advertencias de plan-core", () => {
    const place = (id: string, x: number) => ({
      op: "equipment.place",
      id,
      label: "Fogón",
      position: { x, y: 0 },
      rotation: 0,
      footprint: { w: 600, d: 600 },
    });
    const doc = docOf(runCli("apply", { ops: [place("e1", 0), place("e2", 300)] }));
    const result = runCli("validate", { doc });
    expect(result.exitCode).toBe(0);
    const warnings = (result.output as { warnings: { code: string; ids: string[] }[] }).warnings;
    expect(warnings).toContainEqual(
      expect.objectContaining({ code: "EQUIPMENT_OVERLAP", ids: ["e1", "e2"] }),
    );
  });

  it("acepta minAisleMm numérico y rechaza uno que no lo es", () => {
    const doc = docOf(runCli("apply", { ops: wallOps }));
    expect(runCli("validate", { doc, minAisleMm: 900 }).exitCode).toBe(0);
    const bad = runCli("validate", { doc, minAisleMm: "900" });
    expect(bad.exitCode).toBe(1);
    expect(errorOf(bad).code).toBe("INVALID_INPUT");
  });

  it("sin `doc` es INVALID_INPUT", () => {
    const result = runCli("validate", { ops: [] });
    expect(result.exitCode).toBe(1);
    expect(errorOf(result).code).toBe("INVALID_INPUT");
  });
});

describe("plan-core CLI: subcomandos y proceso", () => {
  it("las colecciones que exige `doc` son las de emptyDoc()", () => {
    expect(["version", ...V1_COLLECTIONS, ...V2_COLLECTIONS].sort()).toEqual(
      Object.keys(emptyDoc()).sort(),
    );
  });

  it("acepta un doc antiguo sin version y rechaza uno v2 incompleto o más nuevo", () => {
    const v1: Json = Object.fromEntries(V1_COLLECTIONS.map((key) => [key, {}]));
    expect(docOf(runCli("apply", { doc: v1, ops: [] }))).toEqual(emptyDoc());
    const partial: Json = { ...emptyDoc() };
    delete partial.spaces;
    expect(errorOf(runCli("apply", { doc: partial, ops: [] })).message).toContain("doc.spaces");
    const newer = { ...emptyDoc(), version: 3 };
    expect(errorOf(runCli("apply", { doc: newer, ops: [] })).code).toBe("INVALID_INPUT");
  });

  it("resolve: devuelve operaciones, preguntas o el motivo por el que no se puede", () => {
    const doc = fixture("cocina-simple");
    const move = { verb: "move_by", id: "e1", direction: "right", mm: 500 };
    const straight = runCli("resolve", { doc, command: move });
    expect(straight).toMatchObject({
      exitCode: 0,
      output: { ok: true, resolved: { kind: "ops", ops: [{ position: { x: 3000, y: 350 } }] } },
    });
    // Con el plano girado media vuelta, la derecha es la izquierda.
    const view = { kind: "plan", rotation_deg: 180 };
    expect(runCli("resolve", { doc, command: move, view }).output).toMatchObject({
      resolved: { ops: [{ position: { x: 2000, y: 350 } }] },
    });
    const gone = runCli("resolve", { doc, command: { verb: "delete", id: "nada" } });
    expect(gone.output).toMatchObject({ ok: true, resolved: { kind: "error" } });
  });

  it("resolve: una orden o un plano mal formados salen con INVALID_INPUT y message_es", () => {
    const doc = fixture("cocina-simple");
    const bad = errorOf(runCli("resolve", { doc, command: { verb: "volar", id: "e1" } }));
    expect(bad.code).toBe("INVALID_INPUT");
    expect(bad.message_es).toContain("command");
    const broken = { ...doc, walls: { w1: { id: "w1" } } };
    const command = { verb: "delete", id: "e1" };
    expect(errorOf(runCli("resolve", { doc: broken, command })).code).toBe("INVALID_INPUT");
  });

  it("diff: dice qué cambió entre dos planos", () => {
    const before = fixture("cocina-simple");
    const after = docOf(runCli("apply", { doc: before, ops: [{ op: "wall.delete", id: "w1" }] }));
    expect(runCli("diff", { before, after }).output).toMatchObject({
      ok: true,
      diff: {
        removed: [
          { collection: "walls", id: "w1" },
          { collection: "openings", id: "v1" },
        ],
        added: [],
      },
    });
  });

  it("un subcomando desconocido sale con código 2 y UNKNOWN_COMMAND", () => {
    for (const name of ["render", "constructor", "__proto__", ""]) {
      const result = runCli(name, {});
      expect(result.exitCode).toBe(2);
      expect(errorOf(result).code).toBe("UNKNOWN_COMMAND");
    }
  });

  it("por proceso: stdin JSON -> una línea JSON por stdout, código 0", () => {
    const run = spawnSync(process.execPath, ["--experimental-strip-types", CLI, "apply"], {
      input: JSON.stringify({ ops: wallOps }),
      encoding: "utf8",
    });
    expect(run.status).toBe(0);
    expect(run.stdout.endsWith("\n")).toBe(true);
    expect(run.stdout.trim().split("\n")).toHaveLength(1);
    expect((JSON.parse(run.stdout) as Json).ok).toBe(true);
  });

  it("por proceso: llamado por un enlace simbólico también responde", () => {
    // Node resuelve el enlace en import.meta.url pero no en process.argv[1].
    const dir = mkdtempSync(join(tmpdir(), "plan-core-cli-"));
    try {
      const link = join(dir, "plan-core-cli.mts");
      symlinkSync(CLI, link);
      const run = spawnSync(process.execPath, ["--experimental-strip-types", link, "apply"], {
        input: JSON.stringify({ ops: wallOps }),
        encoding: "utf8",
      });
      expect(run.stdout).not.toBe("");
      expect(run.status).toBe(0);
      expect((JSON.parse(run.stdout) as Json).ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("por proceso: JSON mal formado en stdin sale con código 1 e INVALID_INPUT", () => {
    const { status, body } = runProcess(["validate"], "{no es json");
    expect(status).toBe(1);
    expect(body).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });

  it("por proceso: subcomando desconocido sale con código 2 sin leer stdin", () => {
    const { status, body } = runProcess(["render"], "");
    expect(status).toBe(2);
    expect(body).toMatchObject({ ok: false, error: { code: "UNKNOWN_COMMAND" } });
  });
});
