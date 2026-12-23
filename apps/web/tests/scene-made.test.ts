import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { apply, type Doc } from "@arquiagent/plan-core";
import type { Op } from "@arquiagent/ops-schema";
import {
  applySceneOps,
  describePlan,
  emptyScene,
  insidePolygon,
  MATERIALS,
  type SceneDoc,
  type SceneOp,
  suggestLights,
} from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import {
  choicesFor,
  cornerOf,
  lampsIn,
  lampsText,
  lightsIn,
  oneMore,
  putOn,
  putOnAll,
  sceneSheet,
  takeOff,
} from "../components/scene/made.ts";
import { saidFor } from "../components/plan/say.ts";
import { PLAN_VIEW, runCommands } from "../lib/plans/run-command.ts";
import { resolveCommand } from "@arquiagent/plan-core";

const plan = (): PlanDoc => {
  const read = readPlan(structuredClone(simple));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const done = (scene: SceneDoc, ops: readonly SceneOp[]): SceneDoc => {
  const result = applySceneOps(scene, ops);
  if (!result.ok) throw new Error(result.message);
  return result.scene;
};
const changed = (doc: PlanDoc, ops: Op[]): PlanDoc => {
  const result = apply(doc as Doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const EMPTY = emptyScene("p");

describe("de qué es cada parte", () => {
  const doc = plan();
  const ids = [...Object.keys(doc.equipment), ...describePlan(doc, EMPTY).spaces.map((s) => s.id)];

  it.each(ids)("%s: lo elegido queda con su nombre, y se puede dejar como venía", (id) => {
    const before = describePlan(doc, EMPTY).finishesOf(id);
    expect(before.length).toBeGreaterThan(0);
    for (const row of before) {
      expect(row.assumed).toBe(true);
      const scene = done(EMPTY, putOn(EMPTY, row, "granito_negro"));
      const after = describePlan(doc, scene).finishesOf(id);
      const mine = after.find((r) => r.part === row.part && r.material.key === "granito_negro");
      expect(mine).toMatchObject({ assumed: false, material: { name: "Granito negro" } });
      const back = done(scene, takeOff(scene, id, mine ?? row));
      expect(back.materials).toEqual({});
    }
  });

  it("si estaba puesto a la pieza entera, se saca de la pieza entera", () => {
    const [id] = Object.keys(doc.equipment) as [string];
    const scene = done(EMPTY, [{ op: "finish.set", target: id, finish: { material: "roble" } }]);
    const [row] = describePlan(doc, scene).finishesOf(id);
    expect(row?.assumed).toBe(false);
    expect(done(scene, takeOff(scene, id, row!)).materials).toEqual({});
  });

  it("lo mismo en toda la pieza reemplaza lo que tenía cada parte", () => {
    const [id] = Object.keys(doc.equipment) as [string];
    const rows = describePlan(doc, EMPTY).finishesOf(id);
    const scene = done(EMPTY, putOn(EMPTY, rows[0]!, "roble"));
    const all = done(scene, putOnAll(scene, id, rows, "acero_inoxidable"));
    const after = describePlan(doc, all).finishesOf(id);
    expect(new Set(after.map((row) => row.material.key))).toEqual(new Set(["acero_inoxidable"]));
    expect(after.every((row) => !row.assumed)).toBe(true);
  });

  it("cambiar el material conserva hasta dónde llegaba", () => {
    const space = describePlan(doc, EMPTY).spaces[0]!;
    const row = describePlan(doc, EMPTY)
      .finishesOf(space.id)
      .find((r) => r.part === "Muros")!;
    const target = row.targets[0]!;
    const scene = done(EMPTY, [
      { op: "finish.set", target, finish: { material: "roble", up_to_z: 2100 } },
    ]);
    const [op] = putOn(scene, row, "azulejo_metro_blanco");
    expect(op).toMatchObject({ finish: { material: "azulejo_metro_blanco", up_to_z: 2100 } });
  });

  it("ofrece todo el catálogo, con los pisos primero para un piso", () => {
    const space = describePlan(doc, EMPTY).spaces[0]!;
    const floor = describePlan(doc, EMPTY)
      .finishesOf(space.id)
      .find((r) => r.part === "Piso")!;
    const groups = choicesFor(floor);
    expect(groups[0]?.title).toBe("Pisos");
    // "Sin definir" no es algo que se elija.
    expect(groups.flatMap((g) => g.materials)).toHaveLength(Object.keys(MATERIALS).length - 1);
  });
});

describe("luces de un recinto", () => {
  it("las supuestas se ponen en el plano y ahí ya son de la persona", () => {
    const doc = plan();
    const before = describePlan(doc, EMPTY);
    const space = before.spaces[0]!;
    const supposed = lampsIn(doc, before, space);
    expect(supposed.length).toBeGreaterThan(0);
    const lit = changed(doc, suggestLights(doc, before.solids, before.spaces, space.id));
    expect(lightsIn(lit, space)).toHaveLength(supposed.length);
    const after = lampsIn(lit, describePlan(lit, EMPTY), space);
    expect(after.every((lamp) => lamp.id !== undefined)).toBe(true);
    expect(lampsText(after)).toBe(lampsText(supposed));
  });

  it("cada luz nueva queda dentro, y lejos de las otras", () => {
    let doc = plan();
    const space = describePlan(doc, EMPTY).spaces[0]!;
    for (let i = 0; i < 4; i += 1) doc = changed(doc, oneMore(doc, space));
    const spots = lightsIn(doc, space).map((light) => light.position);
    expect(spots).toHaveLength(4);
    for (const [i, a] of spots.entries()) {
      expect(insidePolygon(a, space.inside)).toBe(true);
      expect(a.x).toBeGreaterThan(cornerOf(space).x);
      for (const b of spots.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(400);
      }
    }
  });

  it("se dicen en palabras, en la conversación y en la versión", () => {
    const doc = plan();
    const space = describePlan(doc, EMPTY).spaces[0]!;
    const lit = changed(doc, oneMore(doc, space));
    const [light] = lightsIn(lit, space);
    const run = (ops: Op[]) => {
      const command = { verb: "raw" as const, ops };
      const ran = runCommands(lit as Doc, [command], PLAN_VIEW, resolveCommand);
      return [saidFor(command, lit as Doc), ran.kind === "ops" ? ran.said : ran.kind];
    };
    const id = light!.id;
    expect(run([{ op: "light.set", id, patch: { kelvin: 3000 } }])).toEqual([
      "Panel de cielo: luz de 3000 K",
      "Cambié la luz.",
    ]);
    expect(run([{ op: "light.delete", id }])).toEqual(["Sacar: Panel de cielo", "Saqué la luz."]);
    expect(run([...oneMore(lit, space), ...oneMore(doc, space)])).toEqual([
      "Poner 2 luces",
      "Puse 2 luces.",
    ]);
  });
});

describe("lo que se confirma antes del render", () => {
  it("trae cada pieza con sus materiales, el techo y las luces, y dice qué es supuesto", () => {
    const doc = plan();
    const sheet = sceneSheet(doc, describePlan(doc, EMPTY), new Set());
    for (const { lines } of sheet.spaces) {
      expect(lines.map((line) => line.name)).toEqual([
        "Piso",
        "Muros",
        expect.stringMatching(/^Cielo a \d/),
        "Luces",
      ]);
      expect(lines.at(-1)?.parts[0]?.text).toMatch(/panel de cielo de 4000 K.*\(supuestas\)/);
    }
    const equipment = Object.keys(doc.equipment);
    expect(sheet.pieces.map((line) => line.id)).toEqual(expect.arrayContaining(equipment));
    expect(sheet.assumed).toBeGreaterThan(equipment.length);
    expect(JSON.stringify(sheet)).toMatch(/\(supuesto\)/);
  });

  it("lo elegido deja de contarse como supuesto", () => {
    const doc = plan();
    const before = sceneSheet(doc, describePlan(doc, EMPTY), new Set());
    const [id] = Object.keys(doc.equipment) as [string];
    const scene = done(EMPTY, [{ op: "finish.set", target: id, finish: { material: "roble" } }]);
    const after = sceneSheet(doc, describePlan(doc, scene), new Set());
    expect(after.assumed).toBe(before.assumed - 1);
    const line = after.pieces.find((piece) => piece.id === id);
    expect(line?.assumed).toBe(false);
    expect(JSON.stringify(line?.parts)).toMatch(/Madera de roble claro/);
  });

  it("lo que se bota no sale, y un producto con 3D sale con el suyo", () => {
    const doc = plan();
    const [a, b] = Object.keys(doc.equipment) as [string, string];
    const other = structuredClone(doc);
    other.equipment[a]!.state = "demolish";
    other.equipment[b]!.catalog_id = "77777777-7777-4777-8777-777777777777";
    const sheet = sceneSheet(
      other,
      describePlan(other, EMPTY),
      new Set(["77777777-7777-4777-8777-777777777777"]),
    );
    expect(sheet.pieces.some((piece) => piece.id === a)).toBe(false);
    expect(sheet.pieces.find((piece) => piece.id === b)?.parts).toEqual([
      { text: "El 3D de su producto, con sus colores", assumed: false },
    ]);
  });
});
