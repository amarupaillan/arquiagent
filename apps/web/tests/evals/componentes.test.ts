import { createFakeAiProvider } from "@arquiagent/ai-adapter";
import { describe, expect, it } from "vitest";

import {
  type Case,
  CASES,
  type Compared,
  decide,
  judge,
  runCase,
  type Verdict,
} from "../../evals/componentes-run.ts";

const by = (start: string): Case => {
  const found = CASES.find((item) => item.said.startsWith(start));
  if (!found) throw new Error(start);
  return found;
};
async function verdictOf(item: Case, reply: object): Promise<Verdict> {
  const empty = { edit: null, question: null, explain: null, other: null, confidence: 0.9 };
  const output = { ...empty, ...reply };
  const ai = createFakeAiProvider({ replies: [{ output }, { output }, { output }] });
  return judge(item, await runCase(item, (request) => ai.generateObject(request), "x"));
}
const edit = (...changes: object[]) => ({ edit: { id: "ex", changes } });
const all = (verdict: Verdict): Verdict[] => [verdict, verdict, verdict];
const row = (before: Verdict, after: Verdict, held = false): Compared => ({
  held,
  before: all(before),
  after: all(after),
});

describe("medición de componentes", () => {
  it("un tercio queda en reserva", () => {
    expect(CASES.filter((item) => item.held)).toHaveLength(CASES.length / 3);
  });

  it("todas las frases llegan a la IA que cambia piezas", async () => {
    for (const item of CASES) {
      const asked = runCase(item, async ({ toolName }) => Promise.reject(new Error(toolName)), "x");
      await expect(asked, item.said).rejects.toThrow("change_piece");
    }
  });

  it("pone nota mirando cómo quedó la pieza", async () => {
    const granite = by("que la cubierta sea de granito");
    expect(await verdictOf(granite, edit({ part: "top", material: "granito" }))).toBe("right");
    expect(await verdictOf(granite, edit({ part: "shelf", material: "granito" }))).toBe("wrong");
    expect(await verdictOf(granite, { explain: "No entendí." })).toBe("safe");
  });

  it("cuenta las partes agregadas y las que se repiten", async () => {
    const hooks = (count?: number) =>
      edit({
        part: "side_hook",
        name: "ganchos",
        shape: {
          kind: "tube",
          axis: "x",
          x: { at: "after", size: 60 },
          y: { at: "center", size: 12 },
          z: { at: "end", size: 12 },
          ...(count ? { repeat: { along: "y", count } } : {}),
        },
      });
    expect(await verdictOf(by("dos ganchos"), hooks(2))).toBe("right");
    expect(await verdictOf(by("dos ganchos"), hooks())).not.toBe("right");
  });

  it("preguntar o contestar vale solo donde corresponde", async () => {
    expect(await verdictOf(by("¿cuántas repisas"), { explain: "Tiene una." })).toBe("right");
    expect(await verdictOf(by("una cubierta curva"), { explain: "No se puede." })).toBe("right");
  });

  it("la guía entra solo si cumple toda la regla", () => {
    const good = [
      ...Array.from({ length: 4 }, () => row("wrong", "right")),
      ...Array.from({ length: 2 }, () => row("safe", "right", true)),
      ...Array.from({ length: 4 }, () => row("right", "right")),
    ];
    expect(decide(good)).toEqual({ enters: true, reasons: [] });
    const no = (rows: Compared[]) => decide(rows).reasons.join("; ");
    expect(no([...good, row("right", "safe")])).toContain("rompe 1");
    expect(no(good.slice(1))).toContain("solo 5 casos fallan");
    expect(no(good.map((item) => (item.held ? row("safe", "safe", true) : item)))).toContain(
      "en la reserva arregla 0 de 2",
    );
    expect(no([...good, ...Array.from({ length: 13 }, () => row("safe", "wrong"))])).toContain(
      "equivocadas suben",
    );
  });
});
