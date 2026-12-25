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

  it("la mejor respuesta de cada frase saca buena nota", async () => {
    const span = { at: "center", size: 20 };
    const box = { kind: "box", x: span, y: { at: "start" }, z: { at: "start" } };
    const tube = { ...box, kind: "tube", y: span, z: { at: "end", size: 20 } };
    const grid = { surface: { kind: "grid" } };
    const best: object[] = [
      edit(
        { part: "shelf", count: 4 },
        { part: "shelf_4", ...grid },
        { part: "shelf_1", surface: { kind: "hooks" } },
      ),
      edit({ part: "divider", name: "división", shape: box }),
      edit({
        part: "side_hook",
        name: "ganchos",
        shape: {
          ...tube,
          axis: "x",
          x: { at: "after", size: 60 },
          repeat: { along: "y", count: 2 },
        },
      }),
      edit({ part: "shelf", hidden: true }, { part: "top", material: "madera" }),
      edit({ part: "tilted", name: "repisa", shape: box, approx: "se dibuja recta" }),
      edit({ part: "top", material: "granito" }),
      edit({ part: "shelf", ...grid }),
      edit({ part: "shelf_2", surface: { kind: "perforated" } }),
      edit({ part: "bowl", count: 1 }),
      edit({
        part: "notch_1",
        name: "hendidura",
        shape: { ...box, cut: true, y: span, z: { at: "end", size: 20 } },
      }),
      { edit: { id: "ex", changes: [], material: "madera" } },
      { explain: "Tiene una repisa." },
      edit({ part: "shelf", count: 5 }, { part: "shelf_1", surface: { kind: "solid" } }),
      edit({
        part: "rail",
        name: "barra",
        shape: { ...tube, axis: "x", x: { at: "start" }, y: { at: "start", size: 20 } },
      }),
      edit({ part: "shelf_2", hidden: true }),
      edit({ part: "tip", name: "punta", shape: box, approx: "se dibuja recta" }),
      edit({ part: "post", material: "acero-galvanizado" }, { part: "shelf", ...grid }),
      edit({ part: "splashback", hidden: false }),
    ];
    expect(best).toHaveLength(CASES.length);
    for (const [index, item] of CASES.entries()) {
      expect(await verdictOf(item, best[index] as object), item.said).toBe("right");
    }
  });

  it("no poner el respaldo que pidió no es una buena respuesta", async () => {
    const wrong = edit({ part: "top", material: "madera" });
    expect(await verdictOf(by("ponle un respaldo"), wrong)).toBe("wrong");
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
