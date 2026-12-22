import type { Ceiling, Wall } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import type { Vec2 } from "../src/types.ts";

export const P = (x: number, y: number): Vec2 => ({ x, y });

export const wallOf = (id: string, a: Vec2, b: Vec2, extra: Partial<Wall> = {}): Wall => ({
  id,
  a,
  b,
  thickness: 100,
  kind: "existing",
  ...extra,
});

/** A room of 6 by 4 metres, under a ceiling at 2400. `r1` is its space. */
export const room = (parts: Partial<PlanDoc> = {}): PlanDoc =>
  ({
    version: 2,
    units: "mm",
    level: { ceiling_h: 2400 },
    walls: {
      w1: wallOf("w1", P(0, 0), P(6000, 0)),
      w2: wallOf("w2", P(6000, 0), P(6000, 4000)),
      w3: wallOf("w3", P(6000, 4000), P(0, 4000)),
      w4: wallOf("w4", P(0, 4000), P(0, 0)),
    },
    openings: {},
    spaces: { r1: { id: "r1", name: "Cocina", use: "kitchen", anchor: P(5000, 3000) } },
    ceilings: {},
    soffits: {},
    elements: {},
    equipment: {},
    dimensions: {},
    notes: {},
    facts: {},
    ...parts,
  }) as unknown as PlanDoc;

/** A flat piece of ceiling between two x, all the way across the room. */
export const zone = (id: string, x0: number, x1: number, h: number): Ceiling => ({
  id,
  polygon: [P(x0, 0), P(x1, 0), P(x1, 4000), P(x0, 4000)],
  shape: { kind: "flat", h },
});
