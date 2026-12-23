import type { Command, View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  apply,
  type Doc,
  invert,
  missingServices,
  planDrawing,
  resolveCommand,
  servicePlace,
} from "../src/index.ts";
import { build, pt } from "./helpers.ts";
import { installedKitchen } from "./installed-kitchen.ts";

/** Cambios sobre una cocina que ya tiene instalaciones y desniveles. */
const VIEW: View = { kind: "plan", rotation_deg: 0 };

function run(doc: Doc, command: Command): { after: Doc; said: string } {
  const done = resolveCommand(doc, command, VIEW);
  if (done.kind !== "ops") throw new Error(JSON.stringify(done));
  const next = apply(doc, done.ops);
  if (!next.ok) throw new Error(next.error.message);
  const undo = invert(doc, done.ops);
  if (!undo.ok) throw new Error(undo.error.message);
  const back = apply(next.value, undo.value);
  expect(back.ok && back.value).toEqual(doc);
  return { after: next.value, said: done.said };
}
const at = (doc: Doc, id: string) => servicePlace(doc, doc.services![id]!)!.at;

describe("un muro que crece no arrastra los puntos de los muros vecinos", () => {
  it.each([
    ["w4", "left", ["p1", "p2", "p3"]],
    ["w1", "up", ["p5"]],
  ] as const)("correr %s", (id, direction, points) => {
    const doc = installedKitchen();
    const { after } = run(doc, { verb: "move_by", id, direction, mm: 500 });
    for (const point of points) {
      expect(at(after, point).x).toBeCloseTo(at(doc, point).x);
      expect(at(after, point).y).toBeCloseTo(at(doc, point).y);
    }
  });

  it("si el muro ya no llega hasta el punto, queda en la punta y lo dice", () => {
    const { after: doc } = run(installedKitchen(), { verb: "delete", id: "e1" });
    const { after, said } = run(doc, { verb: "move_by", id: "w4", direction: "right", mm: 900 });
    expect(after.services?.p1?.host).toMatchObject({ offset: 0 });
    expect(said).toContain("quedó en la punta de su muro");
  });

  it("un desnivel que ya no llega al muro se avisa", () => {
    const { said } = run(installedKitchen(), {
      verb: "move_by",
      id: "w2",
      direction: "right",
      mm: 1000,
    });
    expect(said).toContain("el desnivel no se corrió con el muro");
  });
});

describe("subir y emparejar el piso", () => {
  const level = (id: string, mm: number): Command => ({
    verb: "set_floor",
    at: { kind: "level", id },
    to: { kind: "shift", mm },
  });
  it("sube desde donde está y conserva la forma", () => {
    const doc = installedKitchen();
    const shape = (id: string) => run(doc, level(id, 50)).after.floor_levels?.[id]?.shape;
    expect(shape("f1")).toEqual({ kind: "fall", z: 50, percent: 2, service_id: "p6" });
    expect(shape("f3")).toMatchObject({ kind: "steps", from_z: 50, to_z: 350, count: 2 });
    const [low, high] = [run(doc, level("f2", -300)), run(doc, level("f2", 50))];
    expect(low.after.floor_levels).not.toHaveProperty("f2");
    expect(high.after.floor_levels?.f2?.shape).toEqual({ kind: "flat", z: 350 });
    expect(high.said).toBe("Subí ese piso 5 cm.");
  });

  it("un recinto que ya estaba más arriba sigue subiendo desde ahí", () => {
    const doc = installedKitchen();
    doc.spaces.s1!.floor_z = 100;
    const place = { kind: "room", at: pt(2000, 4000) } as const;
    const up = run(doc, { verb: "set_floor", at: place, to: { kind: "shift", mm: 50 } });
    expect(up.after.spaces.s1?.floor_z).toBe(150);
  });

  it("dejarlo parejo a una altura dice qué se perdió", () => {
    const { said } = run(installedKitchen(), {
      verb: "set_floor",
      at: { kind: "level", id: "f1" },
      to: { kind: "flat", mm: 50 },
    });
    expect(said).toContain("Ya no tiene caída.");
  });

  it("dejar parejo el recinto saca lo que tenga adentro", () => {
    const { after, said } = run(installedKitchen(), {
      verb: "set_floor",
      at: { kind: "room", at: pt(2000, 4000) },
      to: { kind: "flat", mm: 0 },
    });
    expect(after).not.toHaveProperty("floor_levels");
    expect(said).toBe("Dejé el piso de Cocina parejo: saqué 3 desniveles.");
  });

  it("dos equipos entre dos pisos también se preguntan", () => {
    const doc = installedKitchen();
    delete doc.floor_levels;
    const asked = resolveCommand(
      doc,
      {
        verb: "set_floor",
        at: { kind: "room", at: pt(2000, 4000), side: "up", depth: 400 },
        to: { kind: "flat", mm: 100 },
      },
      VIEW,
    );
    expect(asked).toMatchObject({
      kind: "question",
      text: expect.stringContaining("quedan parte"),
    });
  });
});

describe("reemplazar, demoler y puertas", () => {
  it("el equipo nuevo no hereda los datos de la ficha del anterior", () => {
    const doc = installedKitchen();
    doc.equipment.e2!.needs = [
      { service: "gas", needed: true, value: "3/4", source: "ficha Freidora X" },
    ];
    const { after } = run(doc, { verb: "replace", id: "e2", label: "Refrigerador" });
    expect(after.equipment.e2).not.toHaveProperty("needs");
    expect(after.services?.p3?.equipment_ids).toEqual(["e2"]);
  });

  it("un muro por demoler se lleva sus puntos y lo avisa", () => {
    const doc = installedKitchen();
    const { after, said } = run(doc, { verb: "set_state", id: "w1", state: "demolish" });
    expect(said).toContain("con el muro se van");
    expect(planDrawing(after).services?.find(({ id }) => id === "p3")?.state).toBe("demolish");
    expect(missingServices(after).map((item) => item.equipment_id)).toContain("e2");
  });

  it("un punto supuesto no queda en el aire de una puerta", () => {
    const doc = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(6000, 0), thickness: 150 },
      { op: "opening.add", id: "o1", wall_id: "w1", offset: 2200, width: 900, type: "door" },
      {
        op: "equipment.place",
        id: "e1",
        label: "Freidora",
        position: pt(2600, 475),
        rotation: 0,
        footprint: { w: 800, d: 800 },
      },
    ]);
    const { after } = run(doc, { verb: "add_service", service: "power", equipment_id: "e1" });
    const { host } = Object.values(after.services!)[0]!;
    expect(host.on === "wall" && (host.offset <= 2200 || host.offset >= 3100)).toBe(true);
  });
});
