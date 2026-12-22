import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { pieceCenter } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import comedor from "../../../../packages/plan-contract/fixtures/comedor-boveda.json";
import enL from "../../../../packages/plan-contract/fixtures/cocina-en-l.json";
import { sceneOf } from "../../lib/ink/targets";

const plan = (raw: unknown): PlanDoc => {
  const read = readPlan(raw);
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};

/** Una cenefa en L y ductos de 2 y 4 puntos: ahí el centro no es obvio. */
function uneven(): PlanDoc {
  const doc = plan(enL);
  const at = (x: number, y: number) => ({ x, y });
  doc.soffits.sx = {
    id: "sx",
    polygon: [at(0, 0), at(3000, 0), at(3000, 600), at(600, 600), at(600, 2000), at(0, 2000)],
    drop: 300,
  };
  const duct = { type: "duct", section: { kind: "round", diameter: 200 }, base_z: 2200 } as const;
  doc.elements.d2 = { id: "d2", ...duct, path: [at(0, 0), at(2000, 0)] };
  doc.elements.d4 = {
    id: "d4",
    ...duct,
    path: [at(0, 0), at(500, 0), at(500, 900), at(4000, 900)],
  };
  return doc;
}

describe("centro de una pieza", () => {
  it.each([
    ["cocina en L", () => plan(enL)],
    ["comedor", () => plan(comedor)],
    ["piezas disparejas", uneven],
  ])("es el mismo que usa el cálculo: %s", (_, make) => {
    // La flecha manda "este centro, más el largo de la flecha": si no es el mismo, la pieza queda corrida.
    const doc = make();
    for (const target of sceneOf(doc, 1).targets) {
      const center = pieceCenter(doc, target.id);
      expect(center, target.id).toBeDefined();
      expect(target.center.x, target.id).toBeCloseTo(center!.x, 3);
      expect(target.center.y, target.id).toBeCloseTo(center!.y, 3);
    }
  });
});
