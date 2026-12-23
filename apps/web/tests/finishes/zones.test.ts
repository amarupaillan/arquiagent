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

  it("fuera de los recintos no hay zona", () => {
    expect(
      zonePolygon(plan, { kind: "here", at: { x: -9000, y: -9000 }, w: 1000, d: 1000 }),
    ).toBeNull();
  });
});
