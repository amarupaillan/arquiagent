import { type PlanDoc, readPlan, type View } from "@arquiagent/plan-contract";

import raw from "@arquiagent/plan-contract/fixtures/cocina-en-l.json" with { type: "json" };

/** Cocina en L del contrato, con una campana y un mesón para poder hablar de vecinos. */
export function kitchen(): PlanDoc {
  const read = readPlan(structuredClone(raw));
  if (!read.ok) throw new Error(read.detail);
  const plan = read.plan;
  plan.equipment.e2 = {
    id: "e2",
    label: "mesón",
    footprint: { w: 1800, d: 700 },
    position: { x: 1200, y: 350 },
    rotation: 0,
    provisional: true,
  };
  plan.equipment.e3 = {
    id: "e3",
    label: "campana",
    footprint: { w: 1200, d: 900 },
    position: { x: 2800, y: 450 },
    rotation: 0,
    provisional: true,
    mount: "wall",
    base_z: 2000,
  };
  return plan;
}

export const PLAN_VIEW: View = { kind: "plan", rotation_deg: 0 };
export const SCENE_VIEW: View = {
  kind: "scene",
  camera: {
    position: { x: 1500, y: 6000, z: 1600 },
    target: { x: 1500, y: 0, z: 1200 },
    fov_deg: 60,
  },
};
