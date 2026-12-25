import { Equipment, type PartChange } from "@arquiagent/ops-schema";
import type { Command, Resolved, View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  apply,
  changeComponent,
  componentWords,
  type Doc,
  invert,
  resolveCommand,
} from "../src/index.ts";
import { build, fixture, pt } from "./helpers.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };
type SetComponent = Extract<Command, { verb: "set_component" }>;

const kitchen = (label: string, extra: object = {}): Doc =>
  build(
    [
      {
        op: "equipment.place",
        id: "ex",
        label,
        position: pt(1200, 3650),
        rotation: 180,
        footprint: { w: 1200, d: 700 },
        ...extra,
      },
    ],
    fixture("cocina-simple"),
  );
const resolve = (doc: Doc, fields: Partial<SetComponent>): Resolved =>
  resolveCommand(doc, { verb: "set_component", id: "ex", changes: [], ...fields }, PLAN);
function run(doc: Doc, fields: Partial<SetComponent>): { doc: Doc; said: string } {
  const resolved = resolve(doc, fields);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  const result = apply(doc, resolved.ops);
  if (!result.ok) throw new Error(result.error.message);
  // Deshacer deja todo como estaba.
  const back = invert(doc, resolved.ops);
  if (!back.ok) throw new Error(back.error.message);
  expect(apply(result.value, back.value)).toMatchObject({ ok: true, value: doc });
  Equipment.parse(result.value.equipment.ex);
  return { doc: result.value, said: resolved.said };
}

describe("cambiar una pieza por sus partes", () => {
  it("una mesa que pasa a llamarse mesa de trabajo deja de ser mueble", () => {
    const table = kitchen("Mesa", { group: "furniture" });
    table.facts["ex.label"] = { source: "import", sure: "assumed" };
    const worktop = run(table, { label: "Mesa de trabajo" }).doc;
    expect(worktop.equipment.ex).toMatchObject({ label: "Mesa de trabajo" });
    expect(worktop.equipment.ex).not.toHaveProperty("group");
    expect(worktop.facts).not.toHaveProperty(["ex.label"]);
    const round = run(table, { label: "Mesa redonda" }).doc;
    expect(round.equipment.ex?.group).toBe("furniture");
    expect(round.facts["ex.label"]?.sure).toBe("assumed");
  });

  it("a un mueble no se le agregan partes: se dice, no se hace como que se hizo", () => {
    const table = kitchen("Mesa", { group: "furniture" });
    expect(resolve(table, { changes: [{ part: "shelf", count: 2 }] })).toMatchObject({
      kind: "error",
      message: "A un mueble o una planta no se le agregan partes.",
    });
  });

  it("un mueble en blanco se arma desde cero: ya no lo limita la forma de mueble", () => {
    const table = kitchen("Mesa", { group: "furniture", build: { blank: true } });
    const { doc } = run(table, { changes: [{ part: "shelf", count: 2 }] });
    expect(doc.equipment.ex).toMatchObject({ group: "furniture" });
    expect(doc.equipment.ex?.component?.parts.shelf).toMatchObject({ count: 2 });
  });

  it("de un mueble solo se cambian las partes que se dibujan", () => {
    const table = kitchen("Mesa", { group: "furniture" });
    expect(resolve(table, { changes: [{ part: "leg_1", hidden: true }] })).toMatchObject({
      kind: "error",
      message: expect.stringContaining("la cubierta y las patas"),
    });
    expect(resolve(table, { changes: [{ part: "leg", hidden: true }] })).toMatchObject({
      kind: "ops",
      said: expect.stringContaining("Las patas"),
    });
  });

  it("si el nombre nuevo lo vuelve equipo, ya se le pueden agregar", () => {
    const table = kitchen("Mesa", { group: "furniture" });
    const done = run(table, { label: "Mesa de trabajo", changes: [{ part: "shelf", count: 2 }] });
    expect(done.doc.equipment.ex).toMatchObject({ label: "Mesa de trabajo" });
    expect(done.doc.equipment.ex?.group).toBeUndefined();
  });

  it("un mesón sin repisa la recupera al pedirla por partes", () => {
    const bare = kitchen("Mesón de trabajo", { build: { shelf: false } });
    const { doc, said } = run(bare, { changes: [{ part: "shelf", hidden: false }] });
    expect(doc.equipment.ex?.build?.shelf).toBeUndefined();
    expect(said).toBe("Cambié el mesón de trabajo. Le puse una repisa abajo al mesón de trabajo.");
  });

  it("una estantería sin repisas las recupera como cambio de partes", () => {
    const bare = kitchen("Estantería", { build: { shelf: false } });
    const { doc } = run(bare, { changes: [{ part: "shelf", count: 4, hidden: false }] });
    expect(doc.equipment.ex?.component?.parts.shelf).toMatchObject({ count: 4 });
  });

  it("repisa sólida de acero a rejilla: mismas medidas, y dice qué cambió", () => {
    const before = kitchen("Repisa mural", { footprint: { w: 1200, d: 350 } });
    const { doc, said } = run(before, {
      changes: [{ part: "shelf", surface: { kind: "grid", pitch: 25 } }],
    });
    const { component, ...rest } = doc.equipment.ex ?? {};
    expect(component).toEqual({ parts: { shelf: { surface: { kind: "grid", pitch: 25 } } } });
    expect(rest).toEqual(before.equipment.ex);
    expect(said).toBe("Cambié la repisa mural. Los niveles: rejilla, con una varilla cada 25 mm.");
  });

  it("una estantería de tres niveles pasa a cuatro, y cada nivel queda distinto", () => {
    const four = run(kitchen("Estantería"), { changes: [{ part: "shelf", count: 4 }] });
    expect(four.said).toContain("Quedó con 4 niveles.");
    const { doc, said } = run(four.doc, {
      changes: [
        { part: "shelf_4", surface: { kind: "grid" } },
        { part: "shelf_3", material: "acero-inox-304" },
        { part: "shelf_1", surface: { kind: "hooks" } },
      ],
    });
    expect(doc.equipment.ex?.component?.parts).toEqual({
      shelf: { count: 4 },
      shelf_1: { surface: { kind: "hooks" } },
      shelf_3: { material: "acero-inox-304" },
      shelf_4: { surface: { kind: "grid" } },
    });
    expect(said).toContain("El nivel 1 (el de abajo): ganchos para bandejas");
    expect(said).toContain("El nivel 3: de acero inox 304");
    expect(said).toContain("El nivel 4 (el de arriba): rejilla");
  });

  it("mesón con respaldo y dos tazas en un lavafondos", () => {
    const counter = run(kitchen("Mesón"), { changes: [{ part: "splashback", hidden: false }] });
    expect(counter.doc.equipment.ex?.build).toEqual({ splashback: true });
    expect(counter.doc.equipment.ex?.component).toBeUndefined();
    const sink = run(kitchen("Lavafondos 1 taza"), { changes: [{ part: "bowl", count: 2 }] });
    expect(sink.doc.equipment.ex?.component).toEqual({ parts: { bowl: { count: 2 } } });
    expect(sink.said).toContain("Quedó con 2 tazas.");
  });

  it("una campana de otro largo cambia de medida en el plano", () => {
    const { doc } = run(kitchen("Campana", { mount: "wall", base_z: 1900 }), {
      size: { width: 1800 },
      changes: [{ part: "filter", count: 5 }],
    });
    expect(doc.equipment.ex?.footprint.w).toBe(1800);
    expect(doc.equipment.ex?.component?.parts.filter?.count).toBe(5);
  });

  it("lavamanos de cobre: material de toda la pieza", () => {
    const { doc, said } = run(kitchen("Lavamanos"), { material: "cobre" });
    expect(doc.equipment.ex?.component).toEqual({ material: "cobre", parts: {} });
    expect(said).toBe("Cambié el lavamanos. Toda de cobre.");
    expect(componentWords(doc.equipment.ex?.component, "hand_sink")).toEqual(["de cobre"]);
  });

  it("dice lo que no se pudo y lo que se dibuja aproximado", () => {
    const { said } = run(kitchen("Mesón"), {
      changes: [{ part: "top", surface: { kind: "perforated" }, approx: "los hoyos van parejos" }],
      missing: ["el logo grabado"],
    });
    expect(said).toContain("Se dibuja aproximado: los hoyos van parejos.");
    expect(said).toMatch(/No pude: el logo grabado\.$/);
  });

  it("si nada se pudo, no cambia nada y lo dice", () => {
    expect(resolve(kitchen("Mesón"), { missing: ["que suene al tocarlo"] })).toEqual({
      kind: "error",
      message: "No cambié nada. No pude: que suene al tocarlo.",
    });
  });

  it("un producto de marca no se modifica: ofrece una copia propia que ya trae el cambio", () => {
    const doc = kitchen("Repisa Fagor RP-120", { catalog_id: "fagor-rp-120" });
    const resolved = resolve(doc, { changes: [{ part: "shelf", surface: { kind: "grid" } }] });
    if (resolved.kind !== "question") throw new Error(JSON.stringify(resolved));
    expect(resolved.text).toContain("es un producto de marca y no se modifica");
    const [copy] = resolved.options;
    const done = copy && resolveCommand(doc, copy.command, PLAN);
    if (done?.kind !== "ops") throw new Error(JSON.stringify(done));
    const result = apply(doc, done.ops);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.equipment.ex?.catalog_id).toBeUndefined();
    expect(result.value.equipment.ex?.component?.parts.shelf?.surface?.kind).toBe("grid");
  });

  it("tampoco se le cambian las medidas", () => {
    const doc = kitchen("Repisa Fagor RP-120", { catalog_id: "fagor-rp-120" });
    const wider: Command = { verb: "resize", id: "ex", dimension: "width", mm: 1500 };
    expect(resolveCommand(doc, wider, PLAN).kind).toBe("question");
  });
});

describe("changeComponent", () => {
  const mixed = {
    parts: { shelf: { count: 4 }, shelf_2: { material: "cobre" }, shelf_4: { hidden: true } },
  };
  const change = (...changes: PartChange[]) => changeComponent(mixed, changes);

  it("lo que se dice al grupo vale también para las que tenían algo propio", () => {
    expect(change({ part: "shelf", material: "vidrio" })?.parts).toEqual({
      shelf: { count: 4, material: "vidrio" },
      shelf_4: { hidden: true },
    });
  });

  it("salvo la que se nombra en la misma orden", () => {
    expect(
      change({ part: "shelf_2", material: "bronce" }, { part: "shelf", material: "vidrio" })?.parts,
    ).toMatchObject({ shelf: { material: "vidrio" }, shelf_2: { material: "bronce" } });
  });

  it("menos partes: se olvida lo propio de las que ya no están", () => {
    expect(change({ part: "shelf", count: 2 })?.parts).toEqual({
      shelf: { count: 2 },
      shelf_2: { material: "cobre" },
    });
  });

  it("null la devuelve a lo normal", () => {
    expect(change({ part: "shelf", reset: true })).toBeNull();
    expect(changeComponent({ material: "cobre", parts: {} }, [], null)).toBeNull();
  });
});

describe("el material de una parte y las terminaciones de la maqueta", () => {
  const painted = (finishes: Doc["finishes"] = {}): Doc => {
    const result = apply(
      kitchen("Repisa mural"),
      Object.entries(finishes).map(([target, finish]) => ({ op: "finish.set", target, finish })),
    );
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  const copper = { material: "cobre" };

  it("cambiar la pieza entera saca las terminaciones que la tapaban", () => {
    const before = painted({ ex: copper, "ex/shelf:top": copper, w1: copper });
    const { doc } = run(before, { material: "madera" });
    expect(doc.equipment.ex?.component?.material).toBe("madera");
    expect(doc.finishes).toEqual({ w1: copper });
  });

  it("cambiar una parte saca la suya y deja las otras", () => {
    const before = painted({ "ex/shelf_1": copper, "ex/shelf_10": copper, "ex/bracket": copper });
    const { doc } = run(before, { changes: [{ part: "shelf_1", material: "madera" }] });
    expect(doc.finishes).toEqual({ "ex/shelf_10": copper, "ex/bracket": copper });
  });

  it("si la pieza entera tiene una, la parte lleva la suya encima", () => {
    const { doc } = run(painted({ ex: copper }), {
      changes: [{ part: "shelf_1", material: "madera" }],
    });
    expect(doc.finishes).toEqual({ ex: copper, "ex/shelf_1": { material: "madera" } });
  });

  it("sin cambio de material no toca las terminaciones", () => {
    const { doc } = run(painted({ ex: copper }), {
      changes: [{ part: "shelf", surface: { kind: "grid" } }],
    });
    expect(doc.finishes).toEqual({ ex: copper });
  });

  it("pedir el material que ya tenía debajo igual lo deja a la vista", () => {
    const wood = run(painted(), { material: "madera" }).doc;
    const covered = apply(wood, [{ op: "finish.set", target: "ex", finish: copper }]);
    if (!covered.ok) throw new Error(covered.error.message);
    const { doc, said } = run(covered.value, { material: "madera" });
    expect(doc.finishes).toBeUndefined();
    expect(said).toMatch(/madera/i);
  });
});
