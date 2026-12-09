import { describe, expect, it } from "vitest";

import {
  adjustOps,
  adjustOpsChecked,
  anchorWallsToStrokes,
  roundMm,
  alignSegment,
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

describe("alignSegment", () => {
  it("fuerza el segmento a 90° cuando está a 3° y redondea la longitud a 10 mm", () => {
    // (52, 1000) está a ~3° de la vertical: queda exactamente vertical, largo 1.000 mm.
    const b = alignSegment({ x: 0, y: 0 }, { x: 52, y: 1000 });
    expect(b.x).toBeCloseTo(0, 9);
    expect(b.y).toBeCloseTo(1000, 9);
  });

  it("los extremos alineados quedan exactamente en 0, 45 y 90 grados", () => {
    for (const target of [0, 45, 90, 135, 180]) {
      const rad = (target * Math.PI) / 180;
      const jitter = 2 * (Math.PI / 180);
      const b = alignSegment(
        { x: 500, y: 500 },
        { x: 500 + 2000 * Math.cos(rad + jitter), y: 500 + 2000 * Math.sin(rad + jitter) },
      );
      const angle = (Math.atan2(b.y - 500, b.x - 500) * 180) / Math.PI;
      expect(Math.abs(((angle - target + 540) % 360) - 180)).toBeLessThan(1e-9);
    }
  });

  it("regla de 22°: un segmento a 22° no se fuerza a 0 ni a 45 (no está dentro de 5°)", () => {
    const rad = (22 * Math.PI) / 180;
    const b = alignSegment({ x: 0, y: 0 }, { x: 2000 * Math.cos(rad), y: 2000 * Math.sin(rad) });
    const angle = (Math.atan2(b.y, b.x) * 180) / Math.PI;
    expect(angle).toBeGreaterThan(21.5);
    expect(angle).toBeLessThan(22.5);
  });

  it("no toca un segmento a 20° de cualquier eje de 45°: solo redondea el extremo", () => {
    expect(alignSegment({ x: 0, y: 0 }, { x: 1000, y: 364 })).toEqual({ x: 1000, y: 360 });
  });
});

describe("rejilla de 10 mm con muros encadenados", () => {
  it("dos muros encadenados: todos los extremos en múltiplos de 10 y el ángulo del primero exacto", () => {
    const out = adjustOps(
      [
        { op: "wall.add", a: { x: 0, y: 0 }, b: { x: 1000, y: 1050 }, thickness: 150 },
        { op: "wall.add", a: { x: 1037, y: 1030 }, b: { x: 2000, y: 1030 }, thickness: 150 },
      ],
      [],
    );
    const first = out[0] as Extract<Op, { op: "wall.add" }>;
    const second = out[1] as Extract<Op, { op: "wall.add" }>;
    const grid = (p: { x: number; y: number }) => p.x % 10 === 0 && p.y % 10 === 0;
    expect(grid(first.a) && grid(first.b) && grid(second.a) && grid(second.b)).toBe(true);
    // Ángulo del primer muro exacto a 45°.
    expect(first.b.x).toBe(first.b.y);
    expect(first.b.x - first.a.x).toBe(first.b.y - first.a.y);
    // El punto a 7 mm del extremo se pega al extremo anterior (ya en la rejilla).
    expect(second.a).toEqual(first.b);
  });

  it("un muro a 45° con coordenadas sueltas no deja decimales", () => {
    const out = adjustOps(
      [{ op: "wall.add", a: { x: 0, y: 0 }, b: { x: 1000, y: 1050 }, thickness: 150 }],
      [],
    );
    const b = (out[0] as Extract<Op, { op: "wall.add" }>).b;
    expect(Number.isInteger(b.x) && b.x % 10 === 0).toBe(true);
    expect(b.y % 10).toBe(0);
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

  it("la rotación de un equipo está en grados: 22° no se redondea a 20", () => {
    const out = adjustOps(
      [
        {
          op: "equipment.place",
          label: "Mesa",
          position: { x: 0, y: 0 },
          rotation: 22,
          footprint: undefined,
        },
      ],
      [],
    );
    expect(out[0]).toMatchObject({ rotation: 22 });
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

describe("ancla exacta fuera de rejilla", () => {
  it("wall.add con b igual a un ancla fuera de rejilla → ADJUST_OFF_GRID, sin muro emitido", () => {
    const out = adjustOpsChecked(
      [{ op: "wall.add", a: { x: 0, y: 0 }, b: { x: 15, y: 15 }, thickness: 150 }],
      [{ x: 15, y: 15 }],
    );
    expect(out.failures).toEqual([expect.objectContaining({ code: "ADJUST_OFF_GRID", index: 0 })]);
    expect(out.ops[0]).toMatchObject({ op: "wall.add", b: { x: 15, y: 15 } });
  });

  it("wall.add con b igual a un ancla en rejilla emite b exactamente igual al ancla", () => {
    const out = adjustOpsChecked(
      [{ op: "wall.add", a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, thickness: 150 }],
      [{ x: 1000, y: 0 }],
    );
    expect(out.failures).toEqual([]);
    expect(out.ops[0]).toMatchObject({ b: { x: 1000, y: 0 } });
  });
});
