import type { Op } from "@arquiagent/ops-schema";
import { readPlan } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, diffDocs, docsEqual, emptyDoc, invert } from "../src/index.ts";

const panel: Op = {
  op: "light.add",
  kind: "panel",
  position: { x: 1000, y: 2000 },
  kelvin: 4000,
};
const done = (ops: readonly Op[], doc = emptyDoc()) => {
  const result = apply(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("luces del plano", () => {
  it("se ponen con id propio, se cambian y se sacan", () => {
    const one = done([panel]);
    expect(one.lights?.l1).toEqual({
      id: "l1",
      kind: "panel",
      position: { x: 1000, y: 2000 },
      kelvin: 4000,
    });
    const warm = done([{ op: "light.set", id: "l1", patch: { kelvin: 3000, off: true } }], one);
    expect(warm.lights?.l1).toMatchObject({ kelvin: 3000, off: true });
    const lit = done([{ op: "light.set", id: "l1", patch: { off: null } }], warm);
    expect(lit.lights?.l1).not.toHaveProperty("off");
  });

  it("sin la última el plano queda como si nunca hubiera tenido, y su id no se repite", () => {
    const none = done([{ op: "light.delete", id: "l1" }], done([panel]));
    expect(none).not.toHaveProperty("lights");
    expect(docsEqual(none, emptyDoc())).toBe(true);
    expect(Object.keys(done([panel], none).lights ?? {})).toEqual(["l2"]);
  });

  it("no acepta una que no existe, una repetida ni una temperatura imposible", () => {
    const one = done([panel]);
    expect(apply(one, [{ op: "light.set", id: "l9", patch: { kelvin: 3000 } }]).ok).toBe(false);
    expect(apply(one, [{ op: "light.delete", id: "l9" }]).ok).toBe(false);
    expect(apply(one, [{ ...panel, id: "l1" }]).ok).toBe(false);
    expect(apply(one, [{ ...panel, kelvin: 1799 }]).ok).toBe(false);
    expect(apply(one, [{ ...panel, kelvin: 10_001 }]).ok).toBe(false);
  });

  it("deshacer vuelve exacto, también la primera y la última", () => {
    const cases: [ReturnType<typeof emptyDoc>, Op[]][] = [
      [emptyDoc(), [panel]],
      [done([panel]), [{ op: "light.delete", id: "l1" }]],
    ];
    for (const [before, ops] of cases) {
      const undo = invert(before, ops);
      if (!undo.ok) throw new Error(undo.error.message);
      const back = apply(done(ops, before), undo.value);
      expect(back.ok && JSON.stringify(back.value)).toBe(JSON.stringify(before));
    }
  });

  it("cuenta como un cambio del plano, y se vuelve a leer", () => {
    const one = done([panel]);
    expect(docsEqual(one, emptyDoc())).toBe(false);
    expect(diffDocs(emptyDoc(), one).lights).toEqual(["l1"]);
    expect(readPlan(JSON.parse(JSON.stringify(one)))).toMatchObject({ ok: true, plan: one });
  });
});
