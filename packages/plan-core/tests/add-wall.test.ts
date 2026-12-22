import type { Command, Resolved, View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, type Doc, interiorRooms, resolveCommand, validate } from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
/** De pie junto al muro de abajo, mirando hacia arriba del plano. */
const SCENE: View = {
  kind: "scene",
  camera: {
    position: { x: 2500, y: 3900, z: 1600 },
    target: { x: 2500, y: 0, z: 1200 },
    fov_deg: 60,
  },
};
/** De pie junto al muro de la izquierda, mirando hacia la derecha del plano. */
const TURNED: View = {
  kind: "scene",
  camera: {
    position: { x: 100, y: 2000, z: 1600 },
    target: { x: 5000, y: 2000, z: 1200 },
    fov_deg: 60,
  },
};
type AddWall = Omit<Extract<Command, { verb: "add_wall" }>, "verb">;
const add = (fields: AddWall): Command => ({ verb: "add_wall", ...fields });
/** Cocina de 5 × 4 m por dentro, con una ventana arriba y una puerta abajo a la izquierda. */
const simple = (): Doc => fixture("cocina-simple");
const empty = (): Doc => {
  const doc = simple();
  doc.equipment = {};
  doc.openings = {};
  return doc;
};

function run(doc: Doc, command: Command, view = PLAN): { doc: Doc; said: string } {
  const resolved = resolveCommand(doc, command, view);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  const result = apply(doc, resolved.ops);
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.value, said: resolved.said };
}
const only = <K extends Resolved["kind"]>(
  resolved: Resolved,
  kind: K,
): Extract<Resolved, { kind: K }> => {
  if (resolved.kind !== kind) throw new Error(JSON.stringify(resolved));
  return resolved as Extract<Resolved, { kind: K }>;
};
/** El muro que no estaba. */
const added = (before: Doc, after: Doc) => {
  const [wall, another] = Object.values(after.walls).filter((item) => !(item.id in before.walls));
  if (!wall || another) throw new Error("se esperaba un solo muro nuevo");
  return wall;
};
const ends = (wall: { a: { x: number; y: number }; b: { x: number; y: number } }) =>
  [wall.a, wall.b].sort((p, q) => p.x - q.x || p.y - q.y);

describe("add_wall", () => {
  it("al medio, de arriba a abajo: llega a los dos muros y deja dos recintos", () => {
    const before = empty();
    const { doc, said } = run(before, add({ at: { kind: "middle" }, run: "away" }));
    const wall = added(before, doc);
    expect(ends(wall)).toEqual([pt(2500, -75), pt(2500, 4075)]);
    expect(wall).toMatchObject({ kind: "new", thickness: 100 });
    expect(interiorRooms(doc).map((room) => room.area_m2)).toEqual([9.8, 9.8]);
    expect(said).toBe(
      "Agregué un muro nuevo de 4,00 m de largo y 10 cm de espesor. Ahora hay dos recintos: Cocina y Cocina 2.",
    );
  });

  it("cada mitad conserva nombre, uso, piso y cielo", () => {
    const before = empty();
    before.spaces.r1 = { ...before.spaces.r1!, floor_z: 100 };
    before.ceilings.c1 = { id: "c1", space_id: "r1", shape: { kind: "flat", h: 3100 } };
    const { doc } = run(before, add({ at: { kind: "middle" }, run: "away" }));
    const rooms = interiorRooms(doc);
    const spaces = Object.values(doc.spaces);
    expect(spaces.map((space) => [space.name, space.use, space.floor_z])).toEqual([
      ["Cocina", "kitchen", 100],
      ["Cocina 2", "kitchen", 100],
    ]);
    const inside = spaces.map((space) =>
      rooms.findIndex((room) => {
        const xs = room.polygon.map((p) => p.x);
        return space.anchor.x > Math.min(...xs) && space.anchor.x < Math.max(...xs);
      }),
    );
    expect([...inside].sort()).toEqual([0, 1]);
    const ceilings = Object.values(doc.ceilings).map(({ space_id, shape }) => [space_id, shape]);
    expect(ceilings).toEqual(spaces.map((space) => [space.id, { kind: "flat", h: 3100 }]));
  });

  it("a una distancia de un muro: se mide de cara a cara", () => {
    const before = empty();
    const at = { kind: "beside", wall_id: "w2", gap: 1500 } as const;
    const wall = added(before, run(before, add({ at })).doc);
    // Cara interior en x = 5000; el muro nuevo mide 100 y su cara queda a 1500.
    expect(ends(wall)).toEqual([pt(3450, -75), pt(3450, 4075)]);
  });

  it("por un punto tocado del piso, en la dirección que se ve", () => {
    const before = empty();
    const at = { kind: "point", at: pt(1800, 1000) } as const;
    expect(ends(added(before, run(before, add({ at, run: "across" }), SCENE).doc))).toEqual([
      pt(-75, 1000),
      pt(5075, 1000),
    ]);
    expect(ends(added(before, run(before, add({ at, run: "across" }), TURNED).doc))).toEqual([
      pt(1800, -75),
      pt(1800, 4075),
    ]);
  });

  it("tocando un muro, sale derecho de él", () => {
    const before = empty();
    const at = { kind: "point", at: pt(1800, 0) } as const;
    expect(ends(added(before, run(before, add({ at }), SCENE).doc))).toEqual([
      pt(1800, -75),
      pt(1800, 4075),
    ]);
  });

  it("sin dirección pregunta, y cada respuesta sirve", () => {
    const before = empty();
    const asked = only(resolveCommand(before, add({ at: { kind: "middle" } }), SCENE), "question");
    expect(asked.options.map((item) => item.label)).toEqual(["De lado a lado", "Hacia el fondo"]);
    for (const { command } of asked.options) run(before, command, SCENE);
    const flat = only(resolveCommand(before, add({ at: { kind: "middle" } }), PLAN), "question");
    expect(flat.options.map((item) => item.label)).toEqual(["Horizontal", "Vertical"]);
  });

  it("con un largo, pregunta de qué muro sale; el largo es lo que se ve", () => {
    const before = empty();
    const command = add({ at: { kind: "middle" }, run: "away", length: 1200 });
    const asked = only(resolveCommand(before, command, PLAN), "question");
    expect(asked.options.map((item) => item.label)).toEqual([
      "Desde el muro de arriba",
      "Desde el muro de abajo",
    ]);
    const { doc, said } = run(before, asked.options[1]!.command);
    expect(ends(added(before, doc))).toEqual([pt(2500, 2800), pt(2500, 4075)]);
    expect(said).toBe("Agregué un muro nuevo de 1,20 m de largo y 10 cm de espesor.");
    expect(Object.keys(doc.spaces)).toEqual(["r1"]);
    expect(
      only(resolveCommand(before, { ...command, length: 4500 } as Command, PLAN), "error"),
    ).toEqual({
      kind: "error",
      message: "Un muro de 4,50 m no cabe ahí: hay 4,00 m libres.",
    });
  });

  it("no llega a una ventana ni pasa por un equipo: ofrece correrlo", () => {
    const before = simple();
    const command = add({ at: { kind: "middle" }, run: "away" });
    const asked = only(resolveCommand(before, command, PLAN), "question");
    expect(asked.text).toContain("la ventana");
    expect(asked.options.length).toBeGreaterThan(0);
    for (const { command: next, label } of asked.options) {
      expect(label).toMatch(/^Correrlo .+ a la (?:derecha|izquierda)$/);
      const { doc } = run(before, next);
      const codes = validate(doc).map((item) => item.code);
      expect(codes).not.toContain("EQUIPMENT_WALL_CLASH");
    }
  });

  it("fuera del recinto o sin muros que lo cierren, lo dice", () => {
    const at = { kind: "beside", wall_id: "w2", gap: 6000 } as const;
    expect(only(resolveCommand(empty(), add({ at }), PLAN), "error").message).toBe(
      "Ahí el muro quedaría fuera: hay 5,00 m libres desde ese muro.",
    );
    const alone = build([
      { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 150 },
    ]);
    expect(
      only(resolveCommand(alone, add({ at: { kind: "middle" }, run: "away" }), PLAN), "error")
        .message,
    ).toContain("cerrado");
  });

  it("con un muro que da a dos recintos, pregunta en cuál", () => {
    const divided = run(empty(), add({ at: { kind: "middle" }, run: "away" })).doc;
    const middle = added(empty(), divided);
    const at = { kind: "beside", wall_id: middle.id, gap: 1000 } as const;
    const asked = only(resolveCommand(divided, add({ at }), PLAN), "question");
    expect(asked.options.map((item) => item.label).sort()).toEqual(["Cocina", "Cocina 2"]);
    for (const { command } of asked.options) run(divided, command);
  });

  it("en una cocina en L llega solo hasta el primer muro que encuentra", () => {
    const before = fixture("cocina-en-l");
    before.equipment = {};
    before.openings = {};
    before.soffits = {};
    before.elements = {};
    const at = { kind: "point", at: pt(700, 3000) } as const;
    const wall = added(before, run(before, add({ at, run: "across" })).doc);
    const [left, right] = ends(wall);
    expect(left!.y).toBe(3000);
    expect(right!.x - left!.x).toBeLessThan(6000);
  });

  it("el muro nuevo se puede correr desde la maqueta", () => {
    const divided = run(empty(), add({ at: { kind: "middle" }, run: "away" })).doc;
    const wall = added(empty(), divided);
    const moved = run(
      divided,
      { verb: "move_by", id: wall.id, direction: "right", mm: 500 },
      SCENE,
    );
    expect(ends(moved.doc.walls[wall.id]!)).toEqual([pt(3000, -75), pt(3000, 4075)]);
  });

  it("desde un muro que termina dentro del recinto pregunta a qué lado", () => {
    const at = { kind: "middle" } as const;
    const doc = run(empty(), add({ at, run: "away", length: 1200, from: "up" })).doc;
    const wall = added(empty(), doc);
    const beside = { kind: "beside", wall_id: wall.id, gap: 1000 } as const;
    const question = only(resolveCommand(doc, add({ at: beside }), PLAN), "question");
    expect(question.options).toHaveLength(2);
    const places = question.options.map(({ command }) => {
      const next = run(doc, command).doc;
      return added(doc, next).a.x;
    });
    // A un metro de cada cara, hasta el eje del nuevo.
    expect(places.sort((a, b) => a - b)).toEqual([2500 - 1100, 2500 + 1100]);
  });
});
