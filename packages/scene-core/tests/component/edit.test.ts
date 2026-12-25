import type { Equipment, PartChange } from "@arquiagent/ops-schema";
import { emptyPlan, type PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  copyPart,
  fitPart,
  fitted,
  newPart,
  repeatPart,
  partBox,
  removePart,
  type Box,
} from "../../src/index.ts";

const piece: Equipment = {
  id: "e1",
  label: "Estantería",
  footprint: { w: 1200, d: 500 },
  position: { x: 0, y: 0 },
  rotation: 0,
  provisional: true,
  height: 1800,
};
const plan = (change: Partial<Equipment> = {}): PlanDoc => ({
  ...emptyPlan(),
  equipment: { e1: { ...piece, ...change } },
});
const box = (doc: PlanDoc, part: string): Box => {
  const found = partBox(doc, "e1", part);
  if (!found) throw new Error(`no ${part}`);
  return found;
};
/** What the server would keep: the change merged over what the part already said. */
const after = (doc: PlanDoc, change: PartChange | null): PlanDoc => {
  if (!change) throw new Error("no change");
  const { part, reset, ...set } = change;
  const parts: Record<string, object> = { ...doc.equipment.e1?.component?.parts };
  const next: Record<string, unknown> = { ...parts[part], ...set };
  for (const key of Object.keys(next)) if (next[key] === null) delete next[key];
  if (reset) delete parts[part];
  else parts[part] = next;
  return plan({ ...doc.equipment.e1, component: { parts } });
};
const move = (b: Box, by: Partial<Record<"x" | "y" | "z", number>>): Box => ({
  x: [b.x[0] + (by.x ?? 0), b.x[1] + (by.x ?? 0)],
  y: [b.y[0] + (by.y ?? 0), b.y[1] + (by.y ?? 0)],
  z: [b.z[0] + (by.z ?? 0), b.z[1] + (by.z ?? 0)],
});
const same = (a: Box, b: Box): void => {
  for (const axis of ["x", "y", "z"] as const) {
    expect(a[axis][0]).toBeCloseTo(b[axis][0], 0);
    expect(a[axis][1]).toBeCloseTo(b[axis][1], 0);
  }
};

describe("lo que hace el lápiz con una parte", () => {
  it("la mueve y la estira hasta donde se dejó", () => {
    const start = plan();
    const up = move(box(start, "shelf_2"), { z: 100 });
    const moved = after(start, fitPart(start, "e1", "shelf_2", up));
    same(box(moved, "shelf_2"), up);
    const wide: Box = { ...up, x: [up.x[0], up.x[1] - 300], z: [up.z[0], up.z[1] + 20] };
    same(box(after(moved, fitPart(moved, "e1", "shelf_2", wide)), "shelf_2"), wide);
  });

  it("dejarla donde estaba no cambia nada", () => {
    expect(fitPart(plan(), "e1", "shelf_2", box(plan(), "shelf_2"))).toBeNull();
  });

  it("la copia al lado, y la copia se mueve y se borra entera", () => {
    const start = plan();
    const copy = copyPart(start, "e1", "shelf_1");
    if (!copy) throw new Error("no copy");
    const copied = after(start, copy.change);
    const first = box(start, "shelf_1");
    const second = box(copied, copy.part);
    expect(second.z[0]).toBeGreaterThan(first.z[0]);
    expect(second.x).toEqual(first.x);
    const down = move(second, { z: 50 });
    const moved = after(copied, fitPart(copied, "e1", copy.part, down));
    same(box(moved, copy.part), down);
    expect(removePart(moved, "e1", copy.part)).toEqual({ part: copy.part, reset: true });
    expect(removePart(moved, "e1", "shelf_1")).toEqual({ part: "shelf_1", hidden: true });
  });

  it("al agrandar la pieza, la copia sigue a ras del pilar", () => {
    const start = plan();
    const copy = copyPart(start, "e1", "shelf_1");
    if (!copy) throw new Error("no copy");
    const copied = after(start, copy.change);
    const post = box(copied, "post_1");
    const made = box(copied, copy.part);
    const flush: Box = { ...made, x: [post.x[1], post.x[1] + 400] };
    const placed = after(copied, fitPart(copied, "e1", copy.part, flush));
    const wider = plan({ ...placed.equipment.e1, footprint: { w: 1400, d: 500 } });
    expect(box(wider, copy.part).x[0]).toBeCloseTo(box(wider, "post_1").x[1], 0);
  });

  it("al estirar una pata engorda sin salirse, y el dibujo muestre lo que se guarda", () => {
    const table = plan({ label: "Mesón de trabajo", footprint: { w: 1200, d: 700 }, height: 900 });
    const leg = box(table, "leg_1");
    const wider: Box = { ...leg, x: [leg.x[0], leg.x[1] + 60] };
    const shown = fitted(table, "e1", "leg_1", wider);
    const saved = box(after(table, fitPart(table, "e1", "leg_1", wider)), "leg_1");
    expect(shown).toEqual(saved);
    same(saved, { x: wider.x, y: [leg.y[0], leg.y[0] + 104], z: leg.z });
  });
});

describe("una pieza a medida desde cero", () => {
  const blank = () =>
    plan({ build: { blank: true }, footprint: { w: 1200, d: 500 }, height: 1800 });
  const add = (doc: PlanDoc, kind: Parameters<typeof newPart>[2]) => {
    const made = newPart(doc, "e1", kind);
    if (!made) throw new Error("no part");
    return { doc: after(doc, made.change), part: made.part };
  };

  it("parte vacía y recibe patas en las cuatro esquinas y tableros a distintas alturas", () => {
    let doc = blank();
    expect(partBox(doc, "e1", "body")).toBeUndefined();
    for (const kind of ["pata", "pata", "pata", "pata", "tablero", "tablero"] as const) {
      doc = add(doc, kind).doc;
    }
    const corners = [1, 2, 3, 4].map((n) => {
      const { x, y, z } = box(doc, `pata_${n}`);
      expect(z).toEqual([0, 1800]);
      return [x[0], y[0]].join();
    });
    expect(new Set(corners).size).toBe(4);
    expect(box(doc, "tablero_1").z).toEqual([1775, 1800]);
    expect(box(doc, "tablero_2").z).toEqual([100, 125]);
  });

  it("repite con la separación exacta, y la mano mueve todas juntas", () => {
    const one = add(blank(), "tablero");
    const low = after(
      one.doc,
      fitPart(one.doc, "e1", one.part, move(box(one.doc, one.part), { z: -1700 })),
    );
    const three = after(low, repeatPart(low, "e1", one.part, "z", 3, 300) ?? null);
    expect(box(three, one.part).z).toEqual([75, 75 + 3 * 25 + 2 * 300]);
    const up = after(three, fitPart(three, "e1", one.part, move(box(three, one.part), { z: 100 })));
    expect(box(up, one.part).z).toEqual([175, 175 + 3 * 25 + 2 * 300]);
    expect(repeatPart(up, "e1", one.part, "z", 1, 0)).toMatchObject({
      shape: expect.not.objectContaining({ repeat: expect.anything() }),
    });
  });
});

describe("agregar y repetir sin encimar ni salirse", () => {
  const blank = () =>
    plan({ build: { blank: true }, footprint: { w: 1200, d: 500 }, height: 1800 });

  it("cada parte nueva va donde se ve", () => {
    for (const [kind, times] of [
      ["tablero", 5],
      ["pata", 6],
      ["caja", 4],
      ["tubo", 4],
    ] as const) {
      let doc: PlanDoc = blank();
      const boxes: string[] = [];
      for (let i = 0; i < times; i++) {
        const made = newPart(doc, "e1", kind);
        if (!made) throw new Error("no part");
        doc = after(doc, made.change);
        boxes.push(JSON.stringify(box(doc, made.part)));
      }
      expect(new Set(boxes).size).toBe(times);
    }
  });

  it("lo que no cabe no se repite", () => {
    const made = newPart(blank(), "e1", "tablero");
    if (!made) throw new Error("no part");
    const doc = after(blank(), made.change);
    expect(repeatPart(doc, "e1", made.part, "z", 60, 10_000)).toBeUndefined();
    expect(repeatPart(doc, "e1", made.part, "z", 3, 300)).toBeDefined();
  });
});
