import { describe, expect, it } from "vitest";

import { after, before, CASES, judgeCase, type Verdict } from "../../../evals/resolver-run.ts";
import { kitchen } from "../fixture.ts";

const tally = (verdicts: Verdict[]): Partial<Record<Verdict, number>> =>
  Object.fromEntries(
    [...new Set(verdicts)].map((one) => [one, verdicts.filter((v) => v === one).length]),
  );

describe("30 frases, sin gastar en IA", () => {
  it("trae 30 y entre ellas las 4 que le fallaron al arquitecto", () => {
    expect(CASES).toHaveLength(30);
    expect(CASES.slice(0, 4).map(({ said }) => said)).toEqual([
      "Gris claro, pero con palmetas de 20x20",
      "No aparece",
      "No, que sea el formato 20x20",
      "Ok",
    ]);
  });

  it.each(CASES)("«$said» ($mode)", async (item) => {
    const { got, spent } = await after(item, kitchen());
    expect(["resolved", "asked", "reader"], JSON.stringify(got)).toContain(judgeCase(item, got));
    expect(spent).toEqual([]);
  });

  it("antes la mitad quedaba sin salida; ahora ninguna, y nada cambia sin pedirlo", async () => {
    const old = await Promise.all(
      CASES.map(async (item) => judgeCase(item, await before(item, kitchen()))),
    );
    const now = await Promise.all(
      CASES.map(async (item) => judgeCase(item, (await after(item, kitchen())).got)),
    );
    console.info("antes", tally(old), "ahora", tally(now));
    expect(old.filter((one) => one === "dead" || one === "button").length).toBeGreaterThanOrEqual(
      15,
    );
    expect(now.filter((one) => one === "dead" || one === "wrong" || one === "other")).toEqual([]);
    expect(now.filter((one) => one !== "reader").length).toBeGreaterThanOrEqual(26);
  });
});
