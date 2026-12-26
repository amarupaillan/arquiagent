import type { Op } from "@arquiagent/ops-schema";
import { type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import simple from "@arquiagent/plan-contract/fixtures/cocina-simple.json" with { type: "json" };
import { apply, type Doc } from "@arquiagent/plan-core";
import { describePlan, emptyScene } from "@arquiagent/scene-core";
import { describe, expect, it } from "vitest";

import { ceilingForm, setCeilingForm } from "../components/scene/made.ts";
import { moveHandle, moveHanging, namedSpace, sectionOf } from "../components/scene/section.ts";

const plan = (): PlanDoc => {
  const read = readPlan(structuredClone(simple));
  if (!read.ok) throw new Error(read.detail);
  return { ...read.plan, ceilings: {}, soffits: {}, elements: {} };
};
const changed = (doc: PlanDoc, ops: Op[]): PlanDoc => {
  const result = apply(doc as Doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const spaceOf = (doc: PlanDoc) => describePlan(doc, emptyScene("p")).spaces[0]!;
const heights = (doc: PlanDoc) => sectionOf(doc, spaceOf(doc)).handles.map((h) => [h.name, h.h]);
const move = (doc: PlanDoc, id: string, h: number) =>
  changed(doc, moveHandle(doc, spaceOf(doc), id, h));
const shaped = (kind: "gable" | "vault", deg = 0) => {
  const doc = plan();
  return changed(doc, setCeilingForm(doc, spaceOf(doc), { kind, from: 2400, top: 3000, deg }));
};

describe("el corte de un recinto", () => {
  it("uno plano tiene una sola altura, y moverla crea su cielo", () => {
    const doc = plan();
    expect(heights(doc)).toEqual([["Cielo", spaceOf(doc).height]]);
    const next = move(doc, "flat", 2700);
    expect(ceilingForm(next, spaceOf(next))).toEqual({ kind: "flat", h: 2700 });
    expect(moveHandle(next, spaceOf(next), "flat", 2700)).toEqual([]);
    expect(sectionOf(next, spaceOf(next)).assumed).toBe(false);
  });

  it("dos aguas: se corrige la cumbrera o un apoyo, y sigue siendo dos aguas si calza", () => {
    let doc = shaped("gable");
    expect(ceilingForm(doc, spaceOf(doc))).toEqual({
      kind: "gable",
      from: 2400,
      top: 3000,
      deg: 0,
    });
    expect(heights(doc)).toEqual([
      ["Izquierda", 2400],
      ["Cumbrera", 3000],
      ["Derecha", 2400],
    ]);
    doc = move(doc, "point:1", 3200);
    expect(ceilingForm(doc, spaceOf(doc))).toMatchObject({ kind: "gable", top: 3200 });
    doc = move(doc, "point:0", 2600);
    expect(ceilingForm(doc, spaceOf(doc))).toEqual({ kind: "other" });
    expect(heights(doc)[0]).toEqual(["Izquierda", 2600]);
  });

  it("bóveda: la clave cambia la curva y nunca pasa de medio círculo", () => {
    let doc = shaped("vault", 90);
    const form = ceilingForm(doc, spaceOf(doc));
    expect(form).toMatchObject({ kind: "vault", from: 2400, deg: 90 });
    expect(heights(doc)[1]).toEqual(["Clave", 3000]);
    expect(sectionOf(doc, spaceOf(doc)).ends).toEqual(["Arriba", "Abajo"]);
    doc = move(doc, "crown", 2700);
    expect((ceilingForm(doc, spaceOf(doc)) as { top: number }).top).toBeCloseTo(2700, -1);
    doc = move(doc, "crown", 15000);
    const [ceiling] = Object.values(doc.ceilings);
    const shape = ceiling!.shape;
    if (shape.kind !== "profile") throw new Error("no es un perfil");
    expect(shape.points[0]!.bulge).toBe(-1);
  });

  it("muestra la cenefa colgando y la viga a su altura, y se corrigen ahí", () => {
    const base = plan();
    const room = spaceOf(base);
    const [x, y] = [room.inside[0]!.x + 100, room.inside[0]!.y + 100];
    const xs = room.inside.map((p) => p.x);
    const ys = room.inside.map((p) => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    let doc = changed(base, [
      {
        op: "soffit.add",
        id: "s1",
        polygon: [
          { x: cx - 300, y: cy - 300 },
          { x: cx + 300, y: cy - 300 },
          { x: cx + 300, y: cy + 300 },
          { x: cx - 300, y: cy + 300 },
        ],
        drop: 250,
      },
      {
        op: "element.add",
        id: "k1",
        type: "beam",
        path: [
          { x: cx - 500, y: cy },
          { x: cx + 500, y: cy },
        ],
        section: { kind: "rect", w: 200, d: 300 },
        base_z: 2100,
      },
    ]);
    const section = () => sectionOf(doc, spaceOf(doc));
    const [soffit, beam] = section().hanging;
    expect(soffit).toMatchObject({ kind: "soffit", value: 250 });
    expect(Math.min(...soffit!.outline.map((p) => p.h))).toBe(room.height - 250);
    expect(beam).toMatchObject({ kind: "beam", value: 2100 });
    doc = changed(doc, moveHanging(spaceOf(doc), soffit!, 400));
    doc = changed(doc, moveHanging(spaceOf(doc), beam!, 2200));
    expect(section().hanging.map((item) => item.value)).toEqual([400, 2200]);
    expect(moveHanging(spaceOf(doc), section().hanging[0]!, 400)).toEqual([]);
  });
});

describe("un recinto sin nombre", () => {
  const nameless = (text: string): PlanDoc => {
    const doc = plan();
    const anchor = spaceOf(doc).inside[0]!;
    const { x, y } = { x: anchor.x + 500, y: anchor.y + 500 };
    return {
      ...doc,
      spaces: {},
      notes: { n1: { id: "n1", position: { x, y }, text, stroke_ids: [] } },
    };
  };
  const shape = (doc: PlanDoc) => {
    const named = namedSpace(doc, spaceOf(doc));
    const ops = setCeilingForm(doc, named.space, { kind: "gable", from: 2400, top: 3000, deg: 0 });
    return changed(doc, [...named.ops, ...ops]);
  };

  it("toma su nombre de la nota que lo nombra, en la misma orden", () => {
    const next = shape(nameless("Cocina"));
    expect(Object.values(next.spaces).map((s) => s.name)).toEqual(["Cocina"]);
    expect(next.notes).toEqual({});
    expect(ceilingForm(next, spaceOf(next))).toMatchObject({ kind: "gable" });
    expect(namedSpace(next, spaceOf(next)).ops).toEqual([]);
  });

  it("una nota que no es un nombre se queda donde está", () => {
    const next = shape(nameless("cambiar el piso a 2,40"));
    expect(Object.values(next.spaces).map((s) => s.name)).toEqual(["Recinto"]);
    expect(Object.keys(next.notes)).toEqual(["n1"]);
  });
});

describe("un recinto en L sin nombre, con un vecino en el hueco", () => {
  const wall = (id: string, ax: number, ay: number, bx: number, by: number): Op => ({
    op: "wall.add",
    id,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thickness: 150,
  });
  const base = changed(
    { ...plan(), walls: {}, openings: {}, spaces: {}, notes: {}, equipment: {} },
    [
      // La L (20 m²) y, en su hueco, un recinto de 41 m².
      wall("w1", 0, 0, 10000, 0),
      wall("w2", 10000, 0, 10000, 8400),
      wall("w3", 10000, 8400, 0, 8400),
      wall("w4", 0, 8400, 0, 0),
      wall("w5", 1400, 8400, 1400, 1400),
      wall("w6", 1400, 1400, 10000, 1400),
    ],
  );

  it("el nombre y el cielo quedan en la L", () => {
    const spaces = describePlan(base, emptyScene("p")).spaces;
    const [ell, other] = [...spaces].sort((a, b) => a.inside.length - b.inside.length).reverse();
    expect(ell!.inside.length).toBeGreaterThan(other!.inside.length);
    const named = namedSpace(base, ell!);
    const ops = setCeilingForm(base, named.space, { kind: "gable", from: 2400, top: 3000, deg: 0 });
    const next = changed(base, [...named.ops, ...ops]);
    const after = describePlan(next, emptyScene("p")).spaces;
    const shaped = after.filter((space) => ceilingForm(next, space).kind === "gable");
    expect(shaped.map((space) => space.inside.length)).toEqual([ell!.inside.length]);
  });
});
