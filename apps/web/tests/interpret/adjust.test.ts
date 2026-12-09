import { describe, expect, it } from "vitest";

import {
  adjustOps,
  anchorWallsToStrokes,
  roundMm,
  snapSegmentAngle,
  snapToAnchors,
} from "../../lib/interpret/adjust";
import type { StrokeShape } from "../../lib/interpret/preclassify";
import type { Op } from "@arquiagent/ops-schema";

describe("roundMm", () => {
  it("redondea a 10 mm", () => {
    expect(roundMm(1234)).toBe(1230);
    expect(roundMm(1236)).toBe(1240);
  });
});

describe("snapSegmentAngle", () => {
  it("fuerza el segmento a 90° cuando está a 3° y conserva la longitud", () => {
    // (52, 1000) está a ~3° de la vertical: debe quedar exactamente vertical.
    const b = snapSegmentAngle({ x: 0, y: 0 }, { x: 52, y: 1000 });
    expect(b.x).toBeCloseTo(0, 6);
    expect(b.y).toBeCloseTo(Math.hypot(52, 1000), 6);
  });

  it("no toca un segmento a 20° de cualquier eje de 45°", () => {
    const b = { x: 1000, y: 364 };
    expect(snapSegmentAngle({ x: 0, y: 0 }, b)).toEqual(b);
  });

  it("fuerza a 45° cuando está a 2°", () => {
    const b = snapSegmentAngle({ x: 0, y: 0 }, { x: 1000, y: 1035 });
    expect(b.x).toBeCloseTo(b.y, 6);
  });
});

describe("snapToAnchors", () => {
  it("usa el ancla si está a menos de 20 mm", () => {
    expect(snapToAnchors({ x: 1010, y: 5 }, [{ x: 1000, y: 0 }])).toEqual({ x: 1000, y: 0 });
  });

  it("no usa un ancla a 30 mm", () => {
    expect(snapToAnchors({ x: 1030, y: 0 }, [{ x: 1000, y: 0 }])).toEqual({ x: 1030, y: 0 });
  });
});

describe("adjustOps", () => {
  it("redondea medidas de muro, vano y cota a 10 mm sin cambiar el tipo de operación", () => {
    const ops: Op[] = [
      { op: "wall.add", a: { x: 1003, y: 0 }, b: { x: 4997, y: 2 }, thickness: 147 },
      { op: "opening.add", wall_id: "w1", offset: 1234, width: 905, type: "door" },
      { op: "dim.set", id: "d1", value: 2345, anchor: "center" },
    ];
    const out = adjustOps(ops, []);
    expect(out[0]).toMatchObject({ op: "wall.add", a: { x: 1000, y: 0 }, thickness: 150 });
    expect(out[1]).toMatchObject({ op: "opening.add", offset: 1230, width: 910 });
    expect(out[2]).toMatchObject({ op: "dim.set", value: 2350 });
  });

  it("une un extremo nuevo al ancla existente", () => {
    const out = adjustOps(
      [{ op: "wall.add", a: { x: 2008, y: 1002 }, b: { x: 3000, y: 1000 }, thickness: 150 }],
      [{ x: 2000, y: 1000 }],
    );
    expect(out[0]).toMatchObject({ a: { x: 2000, y: 1000 } });
  });

  it("redondea la rotación de un equipo a 45° cuando está a menos de 5°", () => {
    const out = adjustOps(
      [
        {
          op: "equipment.place",
          label: "Horno",
          position: { x: 0, y: 0 },
          rotation: 47,
          footprint: undefined,
        },
      ],
      [],
    );
    expect(out[0]).toMatchObject({ rotation: 45 });
  });
});

describe("anchorWallsToStrokes", () => {
  it("toma los extremos del trazo recto más cercano", () => {
    const shapes: StrokeShape[] = [
      {
        strokeId: "s1",
        kind: "line",
        simplified: [
          { x: 0, y: 0 },
          { x: 3000, y: 0 },
        ],
        crossesWalls: [],
      },
      {
        strokeId: "s2",
        kind: "arc",
        simplified: [
          { x: 0, y: 0 },
          { x: 0, y: 10 },
        ],
        crossesWalls: [],
      },
    ];
    const ops: Op[] = [
      { op: "wall.add", a: { x: 10, y: 3 }, b: { x: 2990, y: 5 }, thickness: 150 },
    ];
    const out = anchorWallsToStrokes(ops, shapes);
    expect(out[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 3000, y: 0 } });
  });

  it("no toca las operaciones que no son muros", () => {
    const op: Op = { op: "note.add", position: { x: 1, y: 1 }, text: "nota", stroke_ids: [] };
    expect(anchorWallsToStrokes([op], [])).toEqual([op]);
  });
});
