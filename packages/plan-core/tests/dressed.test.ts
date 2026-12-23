import type { Op } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  apply,
  comparePlans,
  type Doc,
  dressedComponent,
  invert,
  resolveCommand,
} from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

type SetComponent = Extract<Command, { verb: "set_component" }>;

const kitchen = (): Doc =>
  build(
    [
      {
        op: "equipment.place",
        id: "ex",
        label: "Estantería",
        position: pt(1200, 3650),
        rotation: 180,
        footprint: { w: 1200, d: 500 },
      },
    ],
    fixture("cocina-simple"),
  );
/** Aplica, y revisa que deshacer deje todo igual. */
function run(doc: Doc, ops: readonly Op[]): Doc {
  const done = apply(doc, [...ops]);
  if (!done.ok) throw new Error(done.error.message);
  const back = invert(doc, ops);
  if (!back.ok) throw new Error(back.error.message);
  expect(apply(done.value, back.value)).toMatchObject({ ok: true, value: doc });
  return done.value;
}
const paint = (doc: Doc, target: string, material: string): Doc =>
  run(doc, [{ op: "finish.set", target, finish: { material } }]);
function parts(doc: Doc, fields: Partial<SetComponent>): Doc {
  const command: Command = { verb: "set_component", id: "ex", changes: [], ...fields };
  const resolved = resolveCommand(doc, command, { kind: "plan", rotation_deg: 0 });
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  return run(doc, resolved.ops);
}
const seen = (doc: Doc) => dressedComponent(doc, "ex", doc.equipment.ex?.component);

describe("el material de una pieza, por partes o como terminación: manda lo último", () => {
  it("por partes después de una terminación: la terminación se va", () => {
    const before = paint(paint(kitchen(), "ex/shelf_2", "cobre"), "ex/shelf_1:top", "laton");
    const doc = parts(before, { changes: [{ part: "shelf", material: "acero-inox-304" }] });
    expect(doc.finishes).toBeUndefined();
    expect(seen(doc)?.parts.shelf?.material).toBe("acero-inox-304");
  });

  it("una sola parte no se lleva las terminaciones de las demás", () => {
    const before = paint(paint(kitchen(), "ex", "cobre"), "ex/shelf_2", "laton");
    const doc = parts(before, { changes: [{ part: "shelf_1", material: "acero-inox-304" }] });
    expect(doc.finishes).toEqual({
      ex: { material: "cobre" },
      "ex/shelf_2": { material: "laton" },
    });
    expect(seen(doc)).toEqual({
      material: "cobre",
      parts: { shelf_1: { material: "acero-inox-304" }, shelf_2: { material: "laton" } },
    });
  });

  it("toda la pieza se lleva todas, aunque el material por partes ya fuera ese", () => {
    const steel = parts(kitchen(), { material: "acero-inox-304" });
    const doc = parts(paint(steel, "ex/post", "cobre"), { material: "acero-inox-304" });
    expect(doc.finishes).toBeUndefined();
    expect(doc.equipment.ex?.component).toEqual({ material: "acero-inox-304", parts: {} });
  });

  it("una terminación después saca el material de esa parte, y deja cómo está armada", () => {
    const grid = { kind: "grid", pitch: 25 } as const;
    const before = parts(kitchen(), {
      changes: [{ part: "shelf_2", surface: grid, material: "cobre" }],
    });
    const doc = paint(before, "ex/shelf_2", "laton");
    expect(doc.equipment.ex?.component).toEqual({ parts: { shelf_2: { surface: grid } } });
    expect(seen(doc)?.parts.shelf_2).toEqual({ surface: grid, material: "laton" });
  });

  it("sacar la terminación también saca el material elegido por partes", () => {
    const before = parts(kitchen(), { material: "cobre" });
    const doc = run(before, [{ op: "finish.clear", target: "ex" }]);
    expect(doc.equipment.ex).toEqual(kitchen().equipment.ex);
    expect(apply(doc, [{ op: "finish.clear", target: "ex" }]).ok).toBe(false);
  });

  it("un cambio de forma no toca las terminaciones", () => {
    const before = paint(kitchen(), "ex/shelf", "cobre");
    const doc = parts(before, { changes: [{ part: "shelf", count: 3 }] });
    expect(doc.finishes).toEqual(before.finishes);
  });
});

describe("comparar una pieza cambiada por partes", () => {
  it("dice qué parte cambió, y deja el material a la comparación de terminaciones", () => {
    const before = kitchen();
    const doc = parts(before, { changes: [{ part: "shelf", surface: { kind: "grid" } }] });
    const told = comparePlans(before, doc).changes.map(({ text }) => text);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/cambió por partes .*rejilla/);
    expect(comparePlans(doc, before).changes[0]?.text).toMatch(/ya no tiene un cambio/);
    expect(comparePlans(before, parts(before, { material: "cobre" })).changes).toEqual([]);
  });
});
