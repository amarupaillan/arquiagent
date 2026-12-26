import { describe, expect, it } from "vitest";

import { type Place, proposalFrom, type SectionReading } from "../lib/section/proposal.ts";

const reading = (
  heights: [Place, number][],
  extra: Partial<SectionReading> = {},
): SectionReading => ({
  heights: heights.map(([at, mm]) => ({ at, mm, cota: String(mm / 10) })),
  flat: false,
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

describe("la forma del cielo que dicen las cotas", () => {
  it("plano, inclinado, dos aguas y bóveda", () => {
    expect(form(reading([["left", 2500]], { flat: true }))).toEqual({ kind: "flat", h: 2500 });
    const slope = reading([
      ["left", 2400],
      ["right", 3000],
    ]);
    expect(form(slope)).toEqual({ kind: "slope", from: 2400, to: 3000 });
    const peak: [Place, number][] = [
      ["left", 2400],
      ["middle", 3200],
      ["right", 2400],
    ];
    expect(form(reading(peak))).toEqual({ kind: "gable", from: 2400, top: 3200 });
    expect(form(reading(peak, { curved: true }))).toEqual({ kind: "vault", from: 2400, top: 3200 });
  });

  it("lo que no está en las cotas se pregunta", () => {
    expect(asked(reading([]))).toContain("No encontré cotas");
    expect(asked(reading([], { unreadable: ["alto?"] }))).toContain("«alto?»");
    expect(asked(reading([["left", 2400]]))).toContain("derecha");
    expect(asked(reading([["middle", 3000]]))).toContain("lados");
    expect(
      asked(
        reading([
          ["left", 2100],
          ["left", 2400],
        ]),
      ),
    ).toContain("2,10 m y 2,40 m");
    const both = reading([
      ["left", 2400],
      ["right", 2400],
    ]);
    expect(asked(both)).toContain("al medio");
    const oneEave = reading([
      ["left", 2400],
      ["middle", 3200],
    ]);
    expect(asked(oneEave)).toContain("derecha");
  });
});
