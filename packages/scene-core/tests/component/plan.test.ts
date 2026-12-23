import type { Component, Opening } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { drawnNotes, pieceParts } from "../../src/parts.ts";
import { planSolids } from "../../src/solids.ts";
import type { Solid } from "../../src/types.ts";
import { room } from "../room.ts";
import { expectSound } from "./helpers.ts";

const with_ = (over: Partial<Opening>): PlanDoc =>
  room({
    openings: {
      d: { id: "d", wall_id: "w2", offset: 1000, width: 1200, type: "door", head: 2100, ...over },
    },
  });
const solidsOf = (plan: PlanDoc, id = "d"): Solid[] =>
  planSolids(plan).solids.filter((s) => s.entity === id);
const component = (parts: Component["parts"]): Component => ({ parts });
const byId = (solids: readonly Solid[]) => new Map(solids.map((s) => [s.id, s]));

describe("doors and windows", () => {
  const added = component({
    window: {
      shape: {
        kind: "box",
        x: { at: "center", size: 300 },
        y: { at: "center", size: 6 },
        z: { at: "start", gap: 1200, size: 500 },
      },
    },
  });

  it.each(["left", "right", "double"] as const)(
    "%s: a window makes a hole in the leaf and nothing else changes",
    (swing) => {
      const before = byId(solidsOf(with_({ swing })));
      const solids = solidsOf(with_({ swing, component: added }));
      const glass = solids.find((s) => s.part === "window")!;
      expect(glass.look).toBe("glass");
      expect(glass.id).toBe("d/window");
      const leaves = solids.filter((s) => s.part?.startsWith("leaf"));
      expect(leaves.every((s) => s.shape.kind === "group")).toBe(true);
      for (const s of solids) {
        if (s === glass || leaves.includes(s)) continue;
        expect(s.hash, s.id).toBe(before.get(s.id)!.hash);
        expect(s.shape, s.id).toEqual(before.get(s.id)!.shape);
      }
      expectSound(solids);
    },
  );

  it("an empty component changes nothing, whatever the side of the leaf", () => {
    for (const swing of ["left", "right", "double"] as const) {
      const [a, b] = [solidsOf(with_({ swing })), solidsOf(with_({ swing, component: added }))];
      expect(b.length).toBe(a.length + 1);
      expect(solidsOf(with_({ swing, component: component({}) }))).toEqual(a);
    }
  });

  it("a leaf of bars stays where the leaf was", () => {
    const at = (solids: readonly Solid[]) => pointsOf(solids.find((s) => s.part === "leaf")!);
    for (const swing of ["left", "right"] as const) {
      const was = at(solidsOf(with_({ swing })));
      const is = at(
        solidsOf(with_({ swing, component: component({ leaf: { surface: { kind: "bars" } } }) })),
      );
      is.forEach((n, i) => expect(n).toBeCloseTo(was[i]!, 4));
    }
  });

  it("a window with two divisions, and one without glass", () => {
    const window = { type: "window", sill: 1000, head: 2000, width: 800 } as const;
    const two = solidsOf(with_({ ...window, component: component({ mullion: { count: 2 } }) }));
    expect(two.filter((s) => s.part?.startsWith("mullion"))).toHaveLength(2);
    const none = solidsOf(with_({ ...window, component: component({ glass: { hidden: true } }) }));
    expect(none.map((s) => s.part)).not.toContain("glass");
  });
});

function pointsOf(solid: Solid): number[] {
  const shapes = solid.shape.kind === "group" ? solid.shape.shapes : [solid.shape];
  const prisms = shapes.flatMap((s) => (s.kind === "prism" ? [s] : []));
  const all = prisms.flatMap((s) => s.footprint);
  const ends = (n: number[]): number[] => [Math.min(...n), Math.max(...n)];
  return [
    ...ends(all.map((p) => p.x)),
    ...ends(all.map((p) => p.y)),
    ...ends(prisms.flatMap((s) => [s.z0, s.z1])),
  ];
}

describe("what the assistant is told of a piece", () => {
  const plan = (parts?: Component["parts"]): PlanDoc => ({
    ...room(),
    equipment: {
      e1: {
        id: "e1",
        label: "Estantería",
        footprint: { w: 1200, d: 500 },
        height: 1300,
        position: { x: 1000, y: 1000 },
        rotation: 90,
        provisional: true,
        ...(parts ? { component: { material: "cobre", parts } } : {}),
      },
    },
  });

  it("lists the parts in order, with their sizes in the frame of the piece", () => {
    const all = pieceParts(plan(), "e1");
    expect(all.map((p) => p.id)).toEqual([
      ...["post_1", "post_2", "post_3", "post_4"],
      ...["shelf_1", "shelf_2", "shelf_3"],
      ...["joint_1", "joint_2", "joint_3"],
    ]);
    expect(all[4]).toEqual({
      id: "shelf_1",
      group: "shelf",
      surface: "solid",
      material: null,
      hidden: false,
      added: false,
      w: 1150,
      d: 500,
      h: 35,
      z: 104,
    });
    expect(all[0]?.surface).toBeNull();
  });

  it("tells the hidden, the added and the changed ones", () => {
    const all = pieceParts(
      plan({
        shelf_1: { surface: { kind: "grid", pitch: 5 } },
        shelf_2: { hidden: true, material: "acero-inox-304" },
        lamp: {
          shape: {
            kind: "tube",
            x: { at: "center" },
            y: { at: "center", size: 40 },
            z: { at: "after", size: 40 },
          },
        },
      }),
      "e1",
    );
    const get = (id: string) => all.find((p) => p.id === id);
    expect(get("shelf_1")).toMatchObject({ surface: "grid", material: "cobre" });
    expect(get("shelf_2")).toMatchObject({ hidden: true, material: "acero-inox-304", w: 1150 });
    expect(get("lamp")).toMatchObject({ added: true, surface: null, w: 1200, h: 40, z: 1300 });
    expect(all.at(-1)?.id).toBe("lamp");
    const solids = planSolids(plan({ shelf_2: { hidden: true } })).solids.filter(
      (s) => s.entity === "e1",
    );
    expect(solids.map((s) => s.part)).not.toContain("shelf_2");
  });

  it("knows doors, and nothing of what has no parts", () => {
    const door = with_({});
    expect(pieceParts(door, "d").map((p) => p.id)).toEqual(solidsOf(door).map((s) => s.part));
    expect(pieceParts(door, "nobody")).toEqual([]);
    expect(pieceParts(with_({ type: "pass" }), "d")).toEqual([]);
    expect(drawnNotes(door, "d")).toEqual([]);
    expect(drawnNotes(plan({ shelf_1: { surface: { kind: "grid", pitch: 5 } } }), "e1")).toContain(
      "La rejilla se dibuja con una varilla cada 10 mm para que la maqueta no se ponga lenta.",
    );
  });
});
