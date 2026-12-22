import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { Op } from "@arquiagent/ops-schema";
import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { apply, invert, resolveCommand } from "@arquiagent/plan-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildModel, locateSculta } from "../../src/engine/index.ts";
import { planSolids } from "../../src/index.ts";

/**
 * De punta a punta: un plano guardado del contrato (2D) entra por `readPlan`, se corrige con
 * operaciones de plan-core y sale como GLB. El GLB se lee aquí con un lector propio y mínimo, para
 * no comprobar el código de la maqueta con ese mismo código.
 */
const fixtures = resolve(import.meta.dirname, "../../../plan-contract/fixtures");

function load(name: string): PlanDoc {
  const read = readPlan(JSON.parse(readFileSync(join(fixtures, `${name}.json`), "utf8")));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
}

interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

/** Escala, giro (cuaternión) y traslado de un nodo de glTF. */
function placement(node: Record<string, unknown>): (point: number[]) => number[] {
  const [sx = 1, sy = 1, sz = 1] = (node.scale ?? []) as number[];
  const [qx = 0, qy = 0, qz = 0, qw = 1] = (node.rotation ?? []) as number[];
  const [tx = 0, ty = 0, tz = 0] = (node.translation ?? []) as number[];
  return ([px = 0, py = 0, pz = 0]) => {
    const [x, y, z] = [px * sx, py * sy, pz * sz];
    // v + 2w(q × v) + 2q × (q × v)
    const [cx, cy, cz] = [qy * z - qz * y, qz * x - qx * z, qx * y - qy * x];
    return [
      x + 2 * (qw * cx + qy * cz - qz * cy) + tx,
      y + 2 * (qw * cy + qz * cx - qx * cz) + ty,
      z + 2 * (qw * cz + qx * cy - qy * cx) + tz,
    ];
  };
}

/** Caja de cada nodo en ejes de glTF (metros, Y arriba), sin pasar por el lector del paquete. */
function boxes(path: string): Map<string, Box> {
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + length).toString("utf8")) as {
    nodes: Record<string, unknown>[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
  };
  const found = new Map<string, Box>();
  for (const node of gltf.nodes) {
    if (typeof node.mesh !== "number" || typeof node.name !== "string") continue;
    // Una pieza puede venir girada y corrida, pero siempre suelta: sin matriz ni piezas dentro.
    expect(node).not.toHaveProperty("matrix");
    expect(node).not.toHaveProperty("children");
    const place = placement(node);
    const box: Box = {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity],
    };
    for (const { attributes } of gltf.meshes[node.mesh]!.primitives) {
      const { min, max } = gltf.accessors[attributes.POSITION]!;
      for (let corner = 0; corner < 8; corner += 1) {
        const point = place([0, 1, 2].map((axis) => ((corner >> axis) & 1 ? max : min)[axis]!));
        for (const axis of [0, 1, 2] as const) {
          box.min[axis] = Math.min(box.min[axis], point[axis]!);
          box.max[axis] = Math.max(box.max[axis], point[axis]!);
        }
      }
    }
    found.set(node.name, box);
  }
  return found;
}

const entityOf = (node: string) => node.split("/")[0]!;
const ofEntity = (all: Map<string, Box>, id: string) =>
  [...all].filter(([name]) => entityOf(name) === id).map(([, box]) => box);
const union = (parts: Box[]): Box => ({
  min: [0, 1, 2].map((i) => Math.min(...parts.map((part) => part.min[i]!))) as Box["min"],
  max: [0, 1, 2].map((i) => Math.max(...parts.map((part) => part.max[i]!))) as Box["max"],
});

let hasEngine = true;
try {
  locateSculta();
} catch {
  hasEngine = false;
}

describe.runIf(hasEngine)("plano del contrato → maqueta", () => {
  const dir = mkdtempSync(join(tmpdir(), "arquiagent-integracion-"));
  const built = new Map<string, Map<string, Box>>();
  beforeAll(async () => {
    for (const name of ["cocina-simple", "cocina-en-l", "comedor-boveda"]) {
      const model = await buildModel(load(name), { outDir: join(dir, name), formats: ["glb"] });
      expect(model.report.fallbacks).toEqual([]);
      built.set(name, boxes(model.glbPath));
    }
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(["cocina-simple", "cocina-en-l", "comedor-boveda"])(
    "%s: cada pieza del diseño está en el archivo con su id, y lo que se demuele no",
    (name) => {
      const plan = load(name);
      const present = new Set([...built.get(name)!.keys()].map(entityOf));
      const wanted = [
        ...Object.values(plan.walls).filter((wall) => wall.kind !== "demolish"),
        ...Object.values(plan.soffits),
        ...Object.values(plan.equipment),
        ...Object.values(plan.elements),
        ...Object.values(plan.ceilings),
      ].map(({ id }) => id);
      expect(wanted.filter((id) => !present.has(id))).toEqual([]);
      const demolished = Object.values(plan.walls).filter((wall) => wall.kind === "demolish");
      expect(demolished.filter(({ id }) => present.has(id))).toEqual([]);
    },
  );

  it("no sale espejada: la L y su refrigerador quedan donde dice el plano", () => {
    const all = built.get("cocina-en-l")!;
    // glTF: x = x del plano, z = y del plano (hacia quien mira), y = altura. En metros.
    const short = ofEntity(all, "w3")[0]!;
    expect(short.min[0]).toBeGreaterThan(3.4);
    expect(short.min[2]).toBeCloseTo(2.7, 2);
    const fridge = union(ofEntity(all, "e1"));
    expect((fridge.min[0] + fridge.max[0]) / 2).toBeCloseTo(4.7, 1);
    expect((fridge.min[2] + fridge.max[2]) / 2).toBeCloseTo(0.4, 1);
  });

  it("los muros siguen el cielo inclinado y el curvo", () => {
    const sloped = built.get("cocina-en-l")!;
    expect(ofEntity(sloped, "w5")[0]!.max[1]).toBeCloseTo(3.2, 1);
    expect(ofEntity(sloped, "w1")[0]!.max[1]).toBeLessThan(2.7);
    const vault = built.get("comedor-boveda")!;
    // Flecha de 900 sobre los 2400 del arranque.
    expect(ofEntity(vault, "w2")[0]!.max[1]).toBeCloseTo(3.3, 1);
  });

  it("una corrección en 2D mueve en 3D esa pieza y ninguna otra, y deshacer la devuelve", async () => {
    const plan = load("cocina-simple");
    const ops: Op[] = [{ op: "equipment.move", id: "e1", position: { x: 2000, y: 350 } }];
    const applied = apply(plan, ops);
    if (!applied.ok) throw new Error(applied.error.message);
    const moved = applied.value as PlanDoc;

    const hashes = (doc: PlanDoc) =>
      new Map(planSolids(doc, { phase: "design" }).solids.map((solid) => [solid.id, solid.hash]));
    const [before, after] = [hashes(plan), hashes(moved)];
    const changed = [...after].filter(([id, hash]) => before.get(id) !== hash).map(([id]) => id);
    expect(new Set(changed.map(entityOf))).toEqual(new Set(["e1"]));

    const model = await buildModel(moved, { outDir: join(dir, "movida"), formats: ["glb"] });
    const was = union(ofEntity(built.get("cocina-simple")!, "e1"));
    const is = union(ofEntity(boxes(model.glbPath), "e1"));
    expect(is.min[0] - was.min[0]).toBeCloseTo(-0.5, 3);
    expect(is.min[2]).toBeCloseTo(was.min[2], 3);

    const back = invert(plan, ops);
    if (!back.ok) throw new Error(back.error.message);
    const undone = apply(moved, back.value);
    if (!undone.ok) throw new Error(undone.error.message);
    expect(hashes(undone.value as PlanDoc)).toEqual(before);
  });

  it("la orden «córrela 50 a la izquierda» llega a la maqueta: la misma pieza, 50 cm", async () => {
    const plan = load("cocina-simple");
    const order = { verb: "move_by", id: "e1", direction: "left", mm: 500 } as const;
    const resolved = resolveCommand(plan, order, { kind: "plan", rotation_deg: 0 });
    if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
    const applied = apply(plan, resolved.ops);
    if (!applied.ok) throw new Error(applied.error.message);

    const outDir = join(dir, "orden");
    const model = await buildModel(applied.value as PlanDoc, { outDir, formats: ["glb"] });
    const was = built.get("cocina-simple")!;
    const is = boxes(model.glbPath);
    const e1 = [union(ofEntity(was, "e1")), union(ofEntity(is, "e1"))] as const;
    expect(e1[1].min[0] - e1[0].min[0]).toBeCloseTo(-0.5, 3);
    expect(e1[1].min[2]).toBeCloseTo(e1[0].min[2], 3);
    // Lo demás no se movió. El GLB guarda decimales de 32 bits: se compara a la milésima de mm.
    expect([...is.keys()].sort()).toEqual([...was.keys()].sort());
    const flat = ({ min, max }: Box) => [...min, ...max];
    for (const [name, box] of was) {
      if (entityOf(name) === "e1") continue;
      const off = flat(is.get(name)!).map((value, i) => Math.abs(value - flat(box)[i]!));
      expect(Math.max(...off), name).toBeLessThan(1e-6);
    }
  });
});
