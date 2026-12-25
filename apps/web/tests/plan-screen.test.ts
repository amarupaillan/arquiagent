import type { Op } from "@arquiagent/ops-schema";
import { apply, type Doc, planDrawing, resolveCommand } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import type { Command } from "@arquiagent/plan-contract";
import { isEquipment, isFurniture, saidFor } from "../components/plan/say";
import { dimEdit } from "../components/plan/dim-target";
import { CHECKED, reviewPlan } from "../components/plan/review";
import { tracesOf } from "../components/plan/traces";
import { PLAN_VIEW, runCommands } from "../lib/plans/run-command";
import { changedIds } from "../lib/plans/state";
import corner from "../../../packages/plan-contract/fixtures/cocina-en-l.json";
import { kitchen } from "./stub-resolve";

const L = corner as unknown as Doc;
const withOps = (doc: Doc, ...ops: Op[]): Doc => {
  const next = apply(doc, ops);
  if (!next.ok) throw new Error(next.error.message);
  return next.value;
};
const view = (doc: Doc) => ({ doc, drawing: planDrawing(doc) });

describe("la huella de lo que se movió", () => {
  const before = kitchen();

  it("dice desde dónde, hasta dónde y cuánto", () => {
    const after = withOps(before, {
      op: "equipment.move",
      id: "e2",
      position: { x: 4300, y: 400 },
    });
    const [trace, ...others] = tracesOf(view(before), view(after), changedIds(before, after));
    expect(others).toEqual([]);
    expect(trace).toMatchObject({
      id: "e2",
      moved: { from: { x: 4000, y: 400 }, to: { x: 4300, y: 400 }, mm: 300 },
    });
  });
  it("un giro deja la figura de antes, sin distancia", () => {
    const after = withOps(before, {
      op: "equipment.move",
      id: "e2",
      position: { x: 4000, y: 400 },
      rotation: 45,
    });
    expect(tracesOf(view(before), view(after), ["e2"])).toMatchObject([{ id: "e2", moved: null }]);
  });
  it("lo nuevo y lo que cambió sin moverse no dejan huella", () => {
    const after = withOps(before, {
      op: "equipment.place",
      id: "e9",
      label: "horno",
      position: { x: 2000, y: 2500 },
      rotation: 0,
    });
    expect(tracesOf(view(before), view(after), ["e9", "e1"])).toEqual([]);
  });
});

describe("corregir una cota", () => {
  const editOf = (doc: Doc, value: number, at?: (dim: { line_a: { x: number } }) => boolean) => {
    const dim = planDrawing(doc).dims.find(
      (item) => Math.abs(item.value - value) < 1 && (at?.(item) ?? true),
    );
    if (!dim) throw new Error(`no hay una cota de ${value}`);
    return dimEdit(doc, dim);
  };

  it("el ancho de una ventana", () => {
    const edit = editOf(L, 1800);
    expect(edit).toMatchObject({ id: "v1", current: 1800 });
    expect(edit?.command(1500)).toEqual({
      verb: "resize",
      id: "v1",
      dimension: "width",
      mm: 1500,
    });
  });
  it("el largo de un muro", () => {
    expect(editOf(L, 3500)?.command(3600)).toEqual({
      verb: "resize",
      id: "w5",
      dimension: "length",
      mm: 3600,
    });
  });
  it("la distancia hasta un vano corre el vano", () => {
    // La ventana está a 0,725 de la esquina izquierda: pedir 0,80 la corre a la derecha.
    expect(editOf(L, 725)?.command(800)).toEqual({
      verb: "move_by",
      id: "v1",
      direction: "right",
      mm: 75,
    });
    expect(editOf(L, 725)?.command(700)).toMatchObject({ direction: "left", mm: 25 });
  });
  it("en un muro que da a dos recintos se corre el que los divide", () => {
    expect(editOf(L, 2375)?.command(2500)).toEqual({
      verb: "move_by",
      id: "w7",
      direction: "left",
      mm: 125,
    });
  });
});

describe("Revíselo", () => {
  const texts = (doc: Doc) => reviewPlan(doc).map((finding) => finding.text);

  it("lo que solo parece un mueble se avisa hasta que alguien diga qué es", () => {
    const doc = withOps(
      kitchen(),
      {
        op: "equipment.place",
        id: "f1",
        label: "Mesa",
        position: { x: 2700, y: 2400 },
        rotation: 0,
        footprint: { w: 800, d: 800 },
        group: "furniture",
      },
      { op: "fact.set", key: "f1.label", fact: { source: "import", sure: "assumed" } },
    );
    const doubt = "«Mesa» parece un mueble, pero puede ser un equipo.";
    const told = (from: Doc, command: Command) => {
      const ran = runCommands(from, [command], PLAN_VIEW, resolveCommand);
      if (ran.kind !== "ops") throw new Error(ran.kind);
      return ran;
    };
    expect(texts(doc).join()).toContain(doubt);
    const settled = told(doc, isFurniture("f1"));
    expect(settled.said).toBe("Quedó como mueble: no va en la lista de equipos.");
    expect(texts(settled.doc).join()).not.toContain(doubt);
    expect(settled.doc.equipment.f1?.group).toBe("furniture");
    const moved = told(doc, isEquipment("f1"));
    expect(moved.said).toContain("Ahora es un equipo.");
    expect(moved.doc.equipment.f1).not.toHaveProperty("group");
    expect(saidFor(isEquipment("f1"), doc)).toBe("Es un equipo: Mesa");
    expect(saidFor(isFurniture("f1"), doc)).toBe("Es un mueble: Mesa");
  });

  it("dice lo que choca con nombres, nunca con ids", () => {
    const doc = withOps(
      kitchen(),
      { op: "equipment.move", id: "e2", position: { x: 1100, y: 3500 } },
      {
        op: "equipment.place",
        id: "e9",
        label: "horno",
        position: { x: 2700, y: 400 },
        rotation: 0,
        footprint: { w: 800, d: 800 },
      },
    );
    const found = reviewPlan(doc);
    expect(found.map((finding) => finding.text)).toEqual(
      expect.arrayContaining([
        "«cocina 4 platos» tapa el paso de la puerta.",
        "«mesón» y «horno» se pisan.",
      ]),
    );
    expect(found.every((finding) => !/\b[a-z]\d+\b/.test(finding.text))).toBe(true);
    expect(found[0]?.level).toBe("fix");
  });
  it("lo que está pegado no es un pasillo angosto", () => {
    // El mesón queda pegado al muro, y la campana cuelga: por debajo se pasa igual.
    expect(texts(kitchen()).some((text) => text.includes("pasillo"))).toBe(false);
  });
  it("avisa un pasillo angosto con su medida", () => {
    const doc = withOps(kitchen(), {
      op: "equipment.place",
      id: "e9",
      label: "isla",
      position: { x: 1300, y: 1750 },
      rotation: 0,
      footprint: { w: 1200, d: 700 },
    });
    expect(texts(doc)).toContain(
      "El pasillo entre «mesón» y «isla» es de 70 cm. Lo mínimo son 90 cm.",
    );
  });
  it("compara con lo que decía el croquis", () => {
    const target = { kind: "room_side", wall_id: "w1" } as const;
    const written = (mm: number) => [{ text: "5,40", mm, what: "ancho de la cocina", target }];
    const ofSketch = (mm: number) =>
      reviewPlan(kitchen(), written(mm)).filter(({ level }) => level === "look");
    expect(ofSketch(5400)).toEqual([]);
    expect(reviewPlan(kitchen(), written(5000))[0]).toMatchObject({ level: "look", ids: ["w1"] });
  });
  it("un plano completo y sin choques no tiene nada que decir", () => {
    const doc: Doc = { ...kitchen(), level: { ceiling_h: 2600 } };
    for (const item of Object.values(doc.equipment)) item.height = 900;
    // La cocina se despega del muro y la campana la cubre con su saliente, a su altura.
    const { e2: range, e3: hood } = doc.equipment;
    if (!range || !hood) throw new Error("faltan la cocina y su campana");
    range.position.y += 60;
    Object.assign(hood, { base_z: 2000, height: 500 });
    hood.position = { x: range.position.x, y: range.position.y + 45 };
    hood.footprint = { w: range.footprint.w + 300, d: range.footprint.d + 210 };
    expect(reviewPlan(doc)).toEqual([]);
    expect(CHECKED.length).toBeGreaterThan(5);
  });
});

describe("corregir el número de una cota, con el cálculo de verdad", () => {
  const doc = kitchen();
  const cases = planDrawing(doc).dims.flatMap((dim) => {
    const edit = dimEdit(doc, dim);
    return edit ? [{ dim, edit }] : [];
  });

  it("hay cotas que se pueden corregir", () => {
    expect(cases.length).toBeGreaterThan(2);
  });

  it.each(cases.map(({ dim, edit }) => [edit.label, dim.value, edit] as const))(
    "%s de %d queda en lo escrito",
    (_label, value, edit) => {
      const wanted = Math.round(value) + 100;
      const first = runCommands(doc, [edit.command(wanted)], PLAN_VIEW, resolveCommand);
      // Un muro unido por los dos lados pregunta por dónde se alarga: cualquiera sirve.
      const command = first.kind === "question" ? first.options[0]?.command : undefined;
      const ran = command ? runCommands(doc, [command], PLAN_VIEW, resolveCommand) : first;
      if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
      const now = planDrawing(ran.doc).dims.map((dim) => Math.round(dim.value));
      expect(now).toContain(wanted);
    },
  );
});
