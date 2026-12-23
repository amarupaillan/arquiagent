import { describe, expect, it } from "vitest";

import { CASES, judgeCase, runCase, type Verdict } from "../../../evals/resolver-run.ts";

describe("30 frases como las diría el arquitecto, sin gastar en IA", () => {
  it("trae 30 distintas, de los tres tipos, y las 4 que le fallaron", () => {
    expect(new Set(CASES.map((one) => JSON.stringify([one.said, one.selected]))).size).toBe(30);
    expect(new Set(CASES.map(({ group }) => group)).size).toBe(3);
    const said = CASES.map((one) => one.said);
    for (const failed of [
      "Gris claro, pero con palmetas de 20x20",
      "No aparece",
      "No, que sea el formato 20x20",
      "Ok",
    ])
      expect(said).toContain(failed);
  });

  it.each(CASES)("«$said» ($mode)", async (item) => {
    const got = await runCase(item);
    const allowed: Verdict[] = item.ai ? ["good", "waits", "reader"] : ["good", "reader"];
    expect(allowed, JSON.stringify(got)).toContain(judgeCase(item, got));
  });

  it("lo simple que no necesita IA sale solo", async () => {
    const simple = CASES.filter((one) => one.group === "simple" && !one.ai);
    const verdicts = await Promise.all(
      simple.map(async (one) => judgeCase(one, await runCase(one))),
    );
    expect(verdicts.filter((one) => one !== "good")).toEqual([]);
  });

  it("una opción de siempre no cuenta como entendida", () => {
    const item = CASES.find((one) => one.said.startsWith("este lavavajillas"))!;
    const got = { kind: "asked" as const, text: "", options: ["Marcar: puerta"] };
    expect(judgeCase(item, got, true)).toBe("wrong");
    expect(judgeCase(item, { ...got, options: ["Ensanchar la puerta a 1,10 m"] }, true)).toBe(
      "good",
    );
  });
});
