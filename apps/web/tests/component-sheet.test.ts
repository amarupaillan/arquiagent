import type { Command } from "@arquiagent/plan-contract";
import { type FormNode, pieceForm, resolveCommand } from "@arquiagent/plan-core";
import { pieceParts, planSolids } from "@arquiagent/scene-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ComponentSheet, countOf, materialsFor } from "../components/plan/component-sheet";
import { runCommands } from "../lib/plans/run-command";
import { kitchen, PLAN_VIEW } from "./understand/fixture";

type Doc = ReturnType<typeof kitchen>;
const kitchenWith = (change: object = {}): Doc => {
  const doc = kitchen();
  Object.assign(doc.equipment.e2!, change);
  return doc;
};
const show = (doc: Doc, id: string): string =>
  renderToStaticMarkup(
    createElement(ComponentSheet, {
      doc,
      id,
      disabled: false,
      onCommand: () => undefined,
      onPick: () => undefined,
    }),
  );
const run = (doc: Doc, command: Command): Doc => {
  const ran = runCommands(doc, [command], PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  return ran.doc as Doc;
};
const nodesOf = (doc: Doc, id: string): FormNode[] =>
  pieceForm(doc, id, pieceParts(doc, id))?.nodes ?? [];
const node = (doc: Doc, id: string, part: string): FormNode => {
  const found = nodesOf(doc, id).find((item) => item.id === part);
  if (!found) throw new Error(`${part}: ${nodesOf(doc, id).map((item) => item.id)}`);
  return found;
};

describe("la ficha por partes", () => {
  it("un mesón tiene cubierta, patas, uniones y hendiduras", () => {
    const html = show(kitchen(), "e2");
    for (const text of ["Cubierta", "Patas", "Uniones", "Agregar hendidura", "Material"]) {
      expect(html, text).toContain(text);
    }
  });

  it("una estantería, sus niveles uno por uno, sus pilares y sus uniones", () => {
    const doc = kitchenWith({ label: "Estantería", height: 1800 });
    const html = show(doc, "e2");
    for (const text of ["Pilares", "Uniones", "Cuántas"]) expect(html, text).toContain(text);
    const levels = nodesOf(doc, "e2").find((item) => item.id === "shelf")!.children;
    expect(levels.length).toBeGreaterThan(2);
  });

  it("lo que se marca o se agrega queda en el plano y se dibuja", () => {
    let doc = kitchen();
    doc = run(doc, node(doc, "e2", "joint").toggle!(true));
    expect(node(doc, "e2", "joint").on).toBe(true);
    expect(planSolids(doc).solids.some((s) => s.part === "joint_1")).toBe(true);
    doc = run(doc, node(doc, "e2", "notch").add!.command);
    expect(node(doc, "e2", "notch").children[0]).toMatchObject({ assumed: true });
    expect(show(doc, "e2")).toContain("≈ supuesto");
  });

  it("un muro: capas, puertas y ventanas; sus desagües viejos se leen y se sacan", () => {
    let doc = kitchen();
    const id = Object.values(doc.openings)[0]!.wall_id;
    const html = show(doc, id);
    for (const text of ["Construcción", "Revestimiento", "Pintura", "Puertas y ventanas"]) {
      expect(html, text).toContain(text);
    }
    // Los puntos son de Instalaciones: aquí no se ofrece un segundo lugar donde guardarlos.
    expect(html).not.toMatch(/desagüe|ventilación/i);
    const tube = {
      kind: "tube" as const,
      axis: "y" as const,
      x: { at: "start" as const, gap: 300, size: 50 },
      y: { at: "center" as const },
      z: { at: "start" as const, gap: 400, size: 50 },
    };
    doc = structuredClone(doc);
    doc.walls[id]!.component = { parts: { drain_1: { name: "desagüe", shape: tube } } };
    expect(planSolids(doc).solids.some((s) => s.id === `${id}/drain_1`)).toBe(true);
    expect(node(doc, id, "drain").add).toBeUndefined();
    doc = run(doc, node(doc, id, "drain").children[0]!.toggle!(false));
    expect(doc.walls[id]?.component).toBeUndefined();
  });

  it("un producto de marca se lee, no se edita, y se cambia por otro modelo", () => {
    const html = show(kitchenWith({ catalog_id: "11111111-1111-4111-8111-111111111111" }), "e2");
    expect(html).toContain("Ver otros modelos");
    for (const tag of ["<select", "<input", "Agregar"]) expect(html, tag).not.toContain(tag);
  });

  it("una pieza sin marca también ofrece los otros modelos", () => {
    expect(show(kitchen(), "e2")).toContain("Ver otros modelos");
  });

  it("un material que el catálogo no conoce se sigue mostrando", () => {
    expect(materialsFor(false, "titanio")[0]).toEqual({ value: "titanio", label: "titanio" });
    expect(materialsFor(true, null).length).toBeGreaterThan(5);
  });

  it("la cantidad es un número entero dentro de lo que se puede", () => {
    expect(countOf("5", 1, 10)).toBe(5);
    for (const text of ["", "2,5", "-1", "11", "cinco"]) expect(countOf(text, 1, 10)).toBeNull();
  });
});
