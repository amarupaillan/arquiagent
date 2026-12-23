import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { apply, type Doc } from "@arquiagent/plan-core";
import type { Op } from "@arquiagent/ops-schema";
import {
  describePlan,
  emptyScene,
  insidePolygon,
  MATERIALS,
  type SceneDoc,
  type FinishOp,
  sceneOf,
  placedLamps,
  suggestLights,
} from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import {
  ceilingForm,
  choicesFor,
  cornerOf,
  lampsIn,
  lampsText,
  lightsIn,
  oneMore,
  putOn,
  putOnAll,
  setCeilingForm,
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
/** Las terminaciones van en el plano: se ponen con sus operaciones. */
const done = (scene: SceneDoc, ops: readonly FinishOp[]): SceneDoc => {
  const result = apply({ ...plan(), finishes: scene.materials } as Doc, [...ops]);
  if (!result.ok) throw new Error(result.error.message);
  return sceneOf(result.value, "p");
};
const changed = (doc: PlanDoc, ops: Op[]): PlanDoc => {
  const result = apply(doc as Doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const EMPTY = emptyScene("p");
const EYE = { x: 1000, y: 1000 };

describe("de qué es cada parte", () => {
  const doc = plan();
  const ids = [...Object.keys(doc.equipment), ...describePlan(doc, EMPTY).spaces.map((s) => s.id)];

  it.each(ids)("%s: lo elegido queda con su nombre, y se puede dejar como venía", (id) => {
    const before = describePlan(doc, EMPTY).finishesOf(id);
    expect(before.length).toBeGreaterThan(0);
    for (const row of before) {
      expect(row.assumed).toBe(true);
      const scene = done(EMPTY, putOn(EMPTY, row, "granito-negro"));
      const after = describePlan(doc, scene).finishesOf(id);
      const mine = after.find((r) => r.part === row.part && r.material.key === "granito-negro");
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
    const all = done(scene, putOnAll(scene, id, rows, "acero-inox-304"));
    const after = describePlan(doc, all).finishesOf(id);
    // La grifería sigue siendo de grifería, salvo que se elija ella misma.
    const rest = after.filter((row) => row.material.key !== "cromo");
    expect(new Set(rest.map((row) => row.material.key))).toEqual(new Set(["acero-inox-304"]));
    expect(rest.every((row) => !row.assumed)).toBe(true);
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
    const [op] = putOn(scene, row, "azulejo-metro");
    expect(op).toMatchObject({ finish: { material: "azulejo-metro", up_to_z: 2100 } });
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

it("un muro con terminación propia se cambia y se saca también desde el recinto", () => {
  const doc = plan();
  const room = describePlan(doc, EMPTY).spaces[0]!;
  const [wall] = Object.keys(doc.walls) as [string];
  const face = describePlan(doc, EMPTY)
    .finishesOf(wall)
    .find((row) => row.part.startsWith("Lado de") && row.part !== "Lado de afuera")!;
  const scene = done(EMPTY, [
    { op: "finish.set", target: `${room.id}:walls`, finish: { material: "pintura" } },
    { op: "finish.set", target: face.targets[0]!, finish: { material: "azulejo-metro" } },
  ]);
  const walls = (now: SceneDoc) =>
    describePlan(doc, now)
      .finishesOf(room.id)
      .filter((row) => row.part === "Muros");
  const tiled = walls(scene).find((row) => row.material.key === "azulejo-metro")!;
  expect(walls(scene)).toHaveLength(2);
  const next = walls(done(scene, putOn(scene, tiled, "acero-inox-304")));
  expect(next.map((row) => row.material.key).sort()).toEqual(["acero-inox-304", "pintura"]);
  const back = walls(done(scene, takeOff(scene, room.id, tiled)));
  expect(back.map((row) => row.material.key)).toEqual(["pintura"]);
});

it("una zona del piso se cambia y se saca sola, sin tocar el resto del piso", () => {
  const base = plan();
  const room = describePlan(base, EMPTY).spaces[0]!;
  const { x, y } = cornerOf(room);
  const at = (dx: number, dy: number) => ({ x: x + dx, y: y + dy });
  const polygon = [at(200, 200), at(900, 200), at(900, 900), at(200, 900)];
  const doc = changed(base, [{ op: "zone.add", polygon, finish: { material: "cobre" } }]);
  const rowOf = (now: PlanDoc) =>
    describePlan(now, sceneOf(now, "p"))
      .finishesOf(room.id)
      .filter((row) => row.part === "Zona del piso");
  const [zone] = rowOf(doc);
  expect(zone).toMatchObject({ material: { key: "cobre" }, assumed: false });
  const other = changed(doc, putOn(sceneOf(doc, "p"), zone!, "roble") as Op[]);
  expect(rowOf(other)[0]?.material.key).toBe("roble");
  expect(other.finishes).toBeUndefined();
  const back = changed(other, takeOff(sceneOf(other, "p"), room.id, zone!) as Op[]);
  expect(back.zones).toBeUndefined();
  expect(rowOf(back)).toEqual([]);
});

describe("la forma del cielo", () => {
  it("se inclina hacia cualquier lado, se corrige y vuelve a ser plano", () => {
    let doc = plan();
    const space = () => describePlan(doc, EMPTY).spaces[0]!;
    const flat = ceilingForm(doc, space());
    expect(flat).toMatchObject({ kind: "flat", h: space().height });
    for (const deg of [0, 90, 180, 270]) {
      const form = { kind: "slope", from: 2400, to: 3000, deg } as const;
      doc = changed(doc, setCeilingForm(doc, space(), form));
      expect(ceilingForm(doc, space())).toEqual(form);
      const [ceiling] = Object.values(doc.ceilings);
      const shape = ceiling!.shape;
      if (shape.kind !== "profile") throw new Error("no quedó inclinado");
      // Llega justo a la pared de enfrente.
      const across = space().inside.map((p) => (deg % 180 === 0 ? p.x : p.y));
      expect(shape.points[1]!.u).toBeCloseTo(Math.max(...across) - Math.min(...across), -1);
      expect(space().height).toBe(2400);
      const { lines } = sceneSheet(doc, describePlan(doc, EMPTY), new Set(), EYE).spaces[0]!;
      expect(lines[2]?.name).toMatch(/^Cielo inclinado, de 2,40 m a 3/);
    }
    expect(Object.keys(doc.ceilings)).toHaveLength(1);
    doc = changed(doc, setCeilingForm(doc, space(), { kind: "flat", h: 2700 }));
    expect(ceilingForm(doc, space())).toEqual({ kind: "flat", h: 2700 });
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
    const sheet = sceneSheet(doc, describePlan(doc, EMPTY), new Set(), EYE);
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
    const before = sceneSheet(doc, describePlan(doc, EMPTY), new Set(), EYE);
    const described = describePlan(doc, EMPTY);
    const [id] = Object.keys(doc.equipment) as [string];
    const all = described.finishesOf(id).flatMap((row) => putOn(EMPTY, row, "roble"));
    const scene = done(EMPTY, all);
    const after = sceneSheet(doc, describePlan(doc, scene), new Set(), EYE);
    expect(after.assumed).toBe(before.assumed - 1);
    const line = after.pieces.find((piece) => piece.id === id);
    expect(line?.assumed).toBe(false);
    expect(JSON.stringify(line?.parts)).toMatch(/Madera de roble/);
  });

  it("las luces supuestas son las que va a usar el render desde esa cámara", () => {
    // Dos recintos grandes: juntos pasan del máximo de luces supuestas.
    let doc = changed(plan(), []);
    doc = structuredClone(doc);
    for (const wall of Object.values(doc.walls)) {
      wall.a = { x: wall.a.x * 4, y: wall.a.y * 4 };
      wall.b = { x: wall.b.x * 4, y: wall.b.y * 4 };
    }
    for (const space of Object.values(doc.spaces)) {
      space.anchor = { x: space.anchor.x * 4, y: space.anchor.y * 4 };
    }
    const described = describePlan(doc, EMPTY);
    for (const eye of [EYE, { x: 19_000, y: 15_000 }]) {
      const drawn = placedLamps(doc, described.solids, described.spaces, eye);
      const sheet = sceneSheet(doc, described, new Set(), eye);
      const said = sheet.spaces.flatMap(
        ({ lines }) => /^(\d+) ×/.exec(lines.at(-1)!.parts[0]!.text)?.[1] ?? 0,
      );
      expect(said.reduce((sum: number, n) => sum + Number(n), 0)).toBe(drawn.length);
    }
  });

  it("una luz que quedó fuera de los muros también se dice", () => {
    const doc = changed(plan(), [
      { op: "light.add", kind: "panel", position: { x: -3000, y: -3000 }, kelvin: 4000 },
    ]);
    const sheet = sceneSheet(doc, describePlan(doc, EMPTY), new Set(), EYE);
    expect(sheet.spaces.at(-1)).toMatchObject({
      name: "Fuera de los recintos",
      lines: [{ name: "Luces", parts: [{ text: expect.stringMatching(/^1 luz/) as string }] }],
    });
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
      EYE,
    );
    expect(sheet.pieces.some((piece) => piece.id === a)).toBe(false);
    expect(sheet.pieces.find((piece) => piece.id === b)?.parts).toEqual([
      { text: "El 3D de su producto, con sus colores", assumed: false },
    ]);
  });
});
