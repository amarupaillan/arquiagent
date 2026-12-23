import type { ServiceKind, ServicePoint } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { SERVICE_KINDS, SERVICES } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { lookMaterial, findMaterials, serviceLook } from "../src/materials.ts";
import { meshSolid, openEdges } from "../src/mesh.ts";
import { planSolids } from "../src/solids.ts";
import type { Solid } from "../src/types.ts";
import { P, room } from "./room.ts";

const point = (service: ServiceKind, extra: Partial<ServicePoint> = {}): ServicePoint => ({
  id: "p1",
  service,
  host: { on: "wall", wall_id: "w1", offset: 2000, side: "left", z: 600 },
  equipment_ids: [],
  ...extra,
});
const withPoint = (p: ServicePoint, extra: Partial<PlanDoc> = {}): PlanDoc =>
  room({ services: { p1: p }, ...extra });
const marks = (plan: PlanDoc, options = {}): Solid[] =>
  planSolids(plan, options).solids.filter((s) => s.entity_type === "service");
/** Smallest and biggest height of a mark. */
const heights = (solids: readonly Solid[]): [number, number] => {
  const z = solids.flatMap((s) => {
    const { positions } = meshSolid(s);
    return Array.from(positions).filter((_, i) => i % 3 === 2);
  });
  return [Math.min(...z), Math.max(...z)];
};

describe("marks of the services", () => {
  it.each(SERVICE_KINDS)("draws a point of %s in the colour of its layer", (kind) => {
    const solids = marks(withPoint(point(kind)));
    expect(solids.length).toBeGreaterThan(0);
    for (const solid of solids) {
      expect(solid).toMatchObject({ entity: "p1", look: serviceLook(kind), assumed: false });
      expect(openEdges(meshSolid(solid))).toBe(0);
    }
    expect(lookMaterial(serviceLook(kind)).name).toBe(`Marca de ${SERVICES[kind].name}`);
  });

  it("adds nothing to a plan without services", () => {
    expect(planSolids(room())).toEqual(planSolids(room({ services: {} })));
  });

  it("goes on its wall, on the side that looks into the room", () => {
    const [plate] = marks(withPoint(point("gas")));
    const ys = Array.from(meshSolid(plate as Solid).positions).filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeCloseTo(50, 3);
    expect(Math.max(...ys)).toBeCloseTo(65, 3);
  });

  it("without a height it is drawn as assumed, and says so", () => {
    const host = { on: "wall", wall_id: "w1", offset: 2000, side: "left" } as const;
    const { solids, warnings } = planSolids(withPoint(point("gas", { host })));
    expect(solids.filter((s) => s.entity === "p1").every((s) => s.assumed)).toBe(true);
    expect(warnings.find((w) => w.entity_ids.includes("p1"))?.message).toContain("gas");
  });

  it("follows the floor and the ceiling where it is", () => {
    const levels = {
      floor_levels: {
        f1: {
          id: "f1",
          polygon: [P(3000, 50), P(5950, 50), P(5950, 3950), P(3000, 3950)],
          shape: { kind: "flat", z: 150 },
        },
      },
    } as Partial<PlanDoc>;
    const drain = point("drain", { host: { on: "floor", at: P(4000, 2000) } });
    expect(heights(marks(withPoint(drain, levels)))[0]).toBe(150);
    const hood = point("exhaust", { host: { on: "ceiling", at: P(4000, 2000) } });
    expect(heights(marks(withPoint(hood)))[1]).toBe(2400);
  });

  it("draws a channel as long and as wide as it is", () => {
    const channel = point("drain", {
      host: { on: "floor", at: P(1000, 2000) },
      run: { to: P(3000, 2000), width: 200 },
    });
    const [solid] = marks(withPoint(channel));
    if (solid?.shape.kind !== "prism") throw new Error("no prism");
    const xs = solid.shape.footprint.map((p) => p.x);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([1000, 3000]);
  });

  it("stays out of the photos, and its marks are not offered as finishes", () => {
    expect(marks(withPoint(point("gas")), { services: false })).toEqual([]);
    expect(findMaterials("marca de gas").every((key) => !key.startsWith("marca_"))).toBe(true);
  });

  it("only shows what is there in each phase", () => {
    const old = withPoint(point("gas", { state: "demolish" }));
    expect(marks(old, { phase: "design" })).toEqual([]);
    expect(marks(old, { phase: "today" }).length).toBeGreaterThan(0);
  });
});
