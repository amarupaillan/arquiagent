import { describe, expect, it } from "vitest";

import { simplifyRdp, segmentIntersection, undirectedAngleDeg } from "../../lib/interpret/geometry";
import { classifyStroke, preclassify } from "../../lib/interpret/preclassify";

const line = (x0: number, y0: number, x1: number, y1: number, steps = 20) =>
  Array.from({ length: steps + 1 }, (_, i) => ({
    x: x0 + ((x1 - x0) * i) / steps,
    y: y0 + ((y1 - y0) * i) / steps,
  }));

describe("simplifyRdp", () => {
  it("reduce una recta a sus extremos y conserva un codo", () => {
    expect(simplifyRdp(line(0, 0, 1000, 0), 10)).toHaveLength(2);
    const elbow = [...line(0, 0, 1000, 0, 10), ...line(1000, 0, 1000, 1000, 10).slice(1)];
    expect(simplifyRdp(elbow, 10)).toHaveLength(3);
  });
});

describe("geometría básica", () => {
  it("interseca dos segmentos que se cruzan y no los que solo se tocan en un extremo", () => {
    expect(
      segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }),
    ).toEqual({ x: 5, y: 5 });
    expect(
      segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }),
    ).toBeNull();
  });

  it("mide el ángulo no dirigido entre dos segmentos", () => {
    expect(
      undirectedAngleDeg({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }),
    ).toBeCloseTo(90, 6);
  });
});

describe("classifyStroke", () => {
  it("detecta una línea recta", () => {
    expect(classifyStroke(line(0, 0, 3000, 40)).kind).toBe("line");
  });

  it("detecta un rectángulo cerrado", () => {
    const rect = [
      ...line(0, 0, 2000, 0, 10),
      ...line(2000, 0, 2000, 1500, 10).slice(1),
      ...line(2000, 1500, 0, 1500, 10).slice(1),
      ...line(0, 1500, 0, 0, 10).slice(1),
    ];
    expect(classifyStroke(rect).kind).toBe("rectangle");
  });

  it("detecta un arco", () => {
    const arc = Array.from({ length: 30 }, (_, i) => {
      const t = (Math.PI / 2) * (i / 29);
      return { x: 2000 * Math.cos(t), y: 2000 * Math.sin(t) };
    });
    expect(classifyStroke(arc).kind).toBe("arc");
  });

  it("detecta un zigzag", () => {
    const zig = [
      { x: 0, y: 0 },
      { x: 500, y: 800 },
      { x: 1000, y: 0 },
      { x: 1500, y: 800 },
      { x: 2000, y: 0 },
      { x: 2500, y: 800 },
    ];
    const dense = zig.flatMap((p, i) =>
      i === 0 ? [p] : line(zig[i - 1]!.x, zig[i - 1]!.y, p.x, p.y, 6).slice(1),
    );
    expect(classifyStroke(dense).kind).toBe("zigzag");
  });

  it("detecta una cruz trazada en un solo trazo", () => {
    const x = [
      ...line(0, 0, 1000, 1000, 10),
      ...line(1000, 1000, 0, 1000, 10).slice(1),
      ...line(0, 1000, 1000, 0, 10).slice(1),
    ];
    expect(classifyStroke(x).kind).toBe("cross");
  });

  it("un trazo muy corto es un punto", () => {
    expect(classifyStroke(line(0, 0, 10, 10, 2)).kind).toBe("dot");
  });
});

describe("preclassify", () => {
  it("dice con qué muro se cruza un trazo y detecta cruces entre trazos", () => {
    const walls = [{ id: "w1", a: { x: 1000, y: -500 }, b: { x: 1000, y: 500 } }];
    const result = preclassify(
      [
        { id: "s1", points: line(0, 0, 2000, 0) },
        { id: "s2", points: line(500, -300, 500, 300) },
      ],
      walls,
    );
    const s1 = result.shapes.find((s) => s.strokeId === "s1")!;
    expect(s1.kind).toBe("line");
    expect(s1.crossesWalls).toEqual([{ wallId: "w1", at: { x: 1000, y: 0 } }]);
    expect(result.crossings).toEqual([{ strokeIds: ["s1", "s2"], at: { x: 500, y: 0 } }]);
  });
});
