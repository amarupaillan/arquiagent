import { describe, expect, it } from "vitest";

import { type Place, proposalFrom, type SectionReading } from "../lib/section/proposal.ts";

type Line = [number, number];
/** Las cotas y las líneas del dibujo; aquí el dibujo está en mm, así que `drawn` es la cota. */
const reading = (
  heights: [Place, number][],
  lines: Line[] = [],
  extra: Partial<SectionReading> = {},
): SectionReading => ({
  heights: heights.map(([at, mm]) => ({ at, mm, cota: String(mm / 10), drawn: mm })),
  lines,
  curved: false,
  ...extra,
});
const form = (r: SectionReading) => {
  const found = proposalFrom(r);
  return found.kind === "form" ? found.form : null;
};
const asked = (r: SectionReading): string => {
  const found = proposalFrom(r);
  return found.kind === "question" ? found.text : "";
};

const sides = (left: number, right: number): [Place, number][] => [
  ["left", left],
  ["right", right],
];
const peak: [Place, number][] = [
  ["left", 2400],
  ["middle", 3200],
  ["right", 2400],
];

describe("la forma del cielo que dicen las cotas", () => {
  it("plano, inclinado, dos aguas y bóveda", () => {
    const level: Line[] = [[2500, 2500]];
    expect(form(reading([["left", 2500]], level))).toEqual({ kind: "flat", h: 2500 });
    expect(form(reading(sides(2400, 3000), [[2400, 3000]]))).toEqual({
      kind: "slope",
      from: 2400,
      to: 3000,
    });
    expect(form(reading(peak))).toEqual({ kind: "gable", from: 2400, top: 3200 });
    expect(form(reading(peak, [], { curved: true }))).toEqual({
      kind: "vault",
      from: 2400,
      top: 3200,
    });
  });

  it("lo que no está en las cotas se pregunta", () => {
    expect(asked(reading([]))).toContain("No encontré cotas");
    expect(asked(reading([["left", 2400]]))).toContain("derecha");
    expect(asked(reading([["middle", 3000]]))).toContain("lados");
    const twice: [Place, number][] = [
      ["left", 2100],
      ["left", 2400],
    ];
    expect(asked(reading(twice))).toContain("2,10 m y 2,40 m");
    expect(asked(reading(sides(2400, 2400)))).toContain("al medio");
  });

  it("una puerta o la losa acotadas no hacen un cielo inclinado", () => {
    // Cielo parejo a 2,40: la puerta a 2,10 a un lado, o la losa a 2,70 al otro.
    const ceiling: Line[] = [[2400, 2400]];
    expect(asked(reading(sides(2100, 2400), ceiling))).toContain("no veo una línea");
    const slab: Line[] = [...ceiling, [2700, 2700]];
    expect(asked(reading(sides(2400, 2700), slab))).toContain("no veo una línea");
    const middle: [Place, number][] = [
      ["left", 2400],
      ["middle", 2700],
      ["right", 2400],
    ];
    expect(asked(reading(middle, slab))).toContain("cielo parejo");
  });

  it("dos aguas sin cota en la cumbrera se pregunta, y lo que no se entendió se dice", () => {
    expect(asked(reading(sides(2400, 2800)))).toContain("no veo una línea");
    const rough = reading(sides(2400, 2800), [], { unreadable: ["3,60 aprox"] });
    expect(asked(rough)).toContain("«3,60 aprox»");
    const proposed = proposalFrom(
      reading([["left", 2500]], [[2500, 2500]], { unreadable: ["alto?"] }),
    );
    expect(proposed).toMatchObject({ kind: "form", cotas: expect.stringContaining("«alto?»") });
  });
});
