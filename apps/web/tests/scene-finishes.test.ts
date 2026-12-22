import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { applySceneOps, emptyScene, type SceneDoc, type SceneOp } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { isLast, type Step, takeBack } from "../components/scene/finishes.ts";

const plan = (): PlanDoc => {
  const read = readPlan(structuredClone(simple));
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const paint = (target: string, material: string) =>
  ({ op: "finish.set", target, finish: { material } }) as unknown as SceneOp;
function put(scene: SceneDoc, op: SceneOp): { scene: SceneDoc; step: Step } {
  const result = applySceneOps(scene, [op]);
  if (!result.ok) throw new Error(result.message);
  return { scene: result.scene, step: { inverse: result.inverse, plan: plan(), proposal: null } };
}
const FLOOR = paint("space:r1:floor", "porcelanato_gris_60x60");
const WALL = paint("wall:w1:a", "ceramica_blanca_20x20");

describe("deshacer terminaciones", () => {
  it("el mismo plano que llega de nuevo del servidor sigue siendo el mismo", () => {
    const { step } = put(emptyScene("p"), FLOOR);
    expect(isLast(step, { plan: plan(), proposal: null })).toBe(true);
  });

  it("si después cambió el plano, lo último es del plano", () => {
    const { step } = put(emptyScene("p"), FLOOR);
    const other = plan();
    const wall = Object.values(other.walls)[0]!;
    wall.thickness += 10;
    expect(isLast(step, { plan: other, proposal: null })).toBe(false);
    expect(isLast(step, { plan: plan(), proposal: other })).toBe(false);
    expect(isLast(undefined, { plan: plan(), proposal: null })).toBe(false);
  });

  it("se sacan de a una, de la última a la primera", () => {
    const one = put(emptyScene("p"), FLOOR);
    const two = put(one.scene, WALL);
    const back = takeBack(two.scene, two.step);
    expect(back.materials).toEqual(one.scene.materials);
    expect(takeBack(back, one.step).materials).toEqual({});
  });

  it("sacar una no borra la que se puso en otra pestaña", () => {
    const mine = put(emptyScene("p"), FLOOR);
    const both = put(mine.scene, WALL).scene;
    expect(Object.keys(takeBack(both, mine.step).materials)).toEqual(["wall:w1:a"]);
  });
});
