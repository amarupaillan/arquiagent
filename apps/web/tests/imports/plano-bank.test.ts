import { describe, expect, it } from "vitest";

import { judge, named, platesIn } from "../../evals/plano-run";
import { DOUBTS_MAX } from "../../lib/imports/crop-plan";
import { KINDS } from "../../lib/imports/crops";

const PLATES = platesIn(new URL("../../evals/planos", import.meta.url).pathname);

describe("banco público de láminas", () => {
  it("cada caso dice qué es y cómo se llama, y hay láminas de reserva", () => {
    expect(PLATES.length).toBeGreaterThan(0);
    for (const { cases, image } of PLATES) {
      expect(image.length).toBeGreaterThan(0);
      expect(cases.length).toBeLessThanOrEqual(DOUBTS_MAX);
      for (const { is, called = "", what } of cases) {
        expect(is.length).toBeGreaterThan(0);
        expect(is.every((kind) => KINDS.includes(kind))).toBe(true);
        // La respuesta anotada pasa por su propia regla.
        const answer = { id: "x", is: is[0]!, name: what, sure: true, why: "" };
        expect(named({ is, called, what }, answer), what).toBe(true);
      }
    }
    const all = PLATES.flatMap(({ cases }) => cases);
    expect(all.filter((item) => item.held).length).toBeGreaterThanOrEqual(all.length / 4);
  });

  it("dudar no es equivocarse", () => {
    const item = { text: "SUBE", is: ["label" as const], what: "" };
    const answer = { id: "x", name: null, why: "" };
    expect(judge(item, { ...answer, is: "label", sure: false })).toBe("right");
    expect(judge(item, { ...answer, is: "equipment", sure: false })).toBe("safe");
    expect(judge(item, { ...answer, is: "equipment", sure: true })).toBe("wrong");
    expect(judge(item, undefined)).toBe("safe");
    expect(named(item, { ...answer, is: "label", sure: true })).toBeNull();
    const spices = { ...item, called: "aliño|baño" };
    const said = (name: string) => named(spices, { ...answer, is: "part", name, sure: true });
    expect(said("Dispensador de Aliños")).toBe(true);
    expect(said("olla")).toBe(false);
  });
});
