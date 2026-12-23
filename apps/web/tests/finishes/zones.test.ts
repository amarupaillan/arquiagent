import { sceneOf } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { readByRules } from "../../lib/finishes/rules.ts";
import { zonePolygon } from "../../lib/finishes/zones.ts";
import { kitchen } from "../understand/fixture.ts";

const plan = kitchen();
const FLOOR = Object.keys(plan.spaces)[0]!;
const talk = { plan, scene: sceneOf(plan), space: "*" };
const onFloor = {
  ...talk,
  picked: { entity_id: FLOOR, entity_type: "floor" as const, spaces: [FLOOR] },
};
const hit = { entity_id: FLOOR, point: { x: 1500, y: 2000, z: 0 } };
const box = (polygon: readonly { x: number; y: number }[]) => ({
  w: Math.max(...polygon.map((p) => p.x)) - Math.min(...polygon.map((p) => p.x)),
  d: Math.max(...polygon.map((p) => p.y)) - Math.min(...polygon.map((p) => p.y)),
});
const zoneOf = (said: string, given = talk) => {
  const answer = readByRules(said, given, hit);
  const op = answer?.kind === "ops" ? answer.ops[0] : undefined;
  if (op?.op !== "zone.add") throw new Error(JSON.stringify(answer));
  return op;
};

describe("una parte del piso", () => {
  it("«alrededor del mesón» es una zona, y no se sale del recinto", () => {
    const op = zoneOf("epóxico rojo alrededor del mesón");
    expect(op.finish.material).toBe("epoxico");
    const ys = op.polygon.map((p) => p.y);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    // Mesón de 700 de fondo contra el muro, y 600 delante.
    expect(Math.max(...ys)).toBe(1300);
  });

  it("con la medida que se dijo", () => {
    const op = zoneOf("porcelanato 20x20 a 1 metro alrededor del mesón");
    expect(op.finish).toMatchObject({ material: "porcelanato", tile: { w: 200, h: 200 } });
    expect(Math.max(...op.polygon.map((p) => p.y))).toBe(1700);
  });

  it("«acá una zona de 1 x 1,5 m», donde tocó", () => {
    const op = zoneOf("acá una zona de 1 x 1,5 m de cerámica roja", onFloor);
    expect(box(op.polygon)).toEqual({ w: 1000, d: 1500 });
    expect(op.finish.material).toBe("ceramica");
  });

  it("«frente al mesón» no llega a los costados", () => {
    expect(box(zoneOf("goma antideslizante frente al mesón").polygon).w).toBeLessThanOrEqual(1800);
  });

  it("todo el piso sigue siendo todo el piso", () => {
    expect(readByRules("piso de epóxico rojo", talk)).toMatchObject({
      kind: "ops",
      ops: [{ op: "finish.set", target: "*:floor" }],
    });
  });

  it("la medida puede ir después, y sin medida es la de siempre", () => {
    const later = zoneOf("ponga una zona de cerámica roja de 2 x 1,5 metros", onFloor);
    expect(box(later.polygon)).toEqual({ w: 2000, d: 1500 });
    expect(later.finish).not.toHaveProperty("tile");
    const plain = zoneOf("aquí una zona de cerámica roja 20x20", onFloor);
    expect(plain.finish).toMatchObject({ material: "ceramica", tile: { w: 200, h: 200 } });
    expect(box(plain.polygon).w).toBeLessThanOrEqual(2000);
  });

  it("una zona sin decir dónde lo pregunta, y no pinta el recinto", () => {
    expect(readByRules("una zona de cerámica roja", talk)).toMatchObject({
      kind: "question",
      options: [],
    });
  });

  it("«menos alrededor del mesón» no ofrece justo esa parte", () => {
    const answer = readByRules("piso de porcelanato gris menos alrededor del mesón", talk);
    expect(answer).toMatchObject({
      kind: "partial",
      best: { ops: [{ op: "finish.set", target: "*:floor" }] },
    });
  });

  describe("una que ya está", () => {
    const zone = (id: string, material: string) => ({
      id,
      polygon: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 1000 },
        { x: 0, y: 1000 },
      ],
      finish: { material },
    });
    const zoned = (...zones: ReturnType<typeof zone>[]) => {
      const doc = { ...plan, zones: Object.fromEntries(zones.map((z) => [z.id, z])) };
      return { ...talk, plan: doc, scene: sceneOf(doc) };
    };

    it("se saca, y si hay varias se sabe cuál por su nombre", () => {
      const both = zoned(zone("z1", "epoxico"), zone("z2", "ceramica"));
      expect(readByRules("saque la zona", zoned(zone("z1", "epoxico")))).toMatchObject({
        kind: "ops",
        ops: [{ op: "zone.delete", id: "z1" }],
      });
      expect(readByRules("borre la zona de cerámica", both)).toMatchObject({
        ops: [{ op: "zone.delete", id: "z2" }],
      });
      expect(readByRules("saque la zona", both)).toMatchObject({
        kind: "question",
        options: [
          { ops: [{ op: "zone.delete", id: "z1" }] },
          { ops: [{ op: "zone.delete", id: "z2" }] },
        ],
      });
    });

    it("se cambia ella, y no el recinto", () => {
      expect(readByRules("la zona de cerámica azul", zoned(zone("z1", "epoxico")))).toMatchObject({
        kind: "ops",
        ops: [{ op: "finish.set", target: "z1", finish: { material: "ceramica" } }],
      });
    });
  });

  it("fuera de los recintos no hay zona", () => {
    expect(
      zonePolygon(plan, { kind: "here", at: { x: -9000, y: -9000 }, w: 1000, d: 1000 }),
    ).toBeNull();
  });
});
