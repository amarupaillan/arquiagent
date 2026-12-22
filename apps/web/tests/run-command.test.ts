import type { Command } from "@arquiagent/plan-contract";
import { emptyDoc } from "@arquiagent/plan-core";
import { describe, expect, it, vi } from "vitest";

import { coalesce, continues, PLAN_VIEW, runCommands } from "../lib/plans/run-command";
import { kitchen, stubResolve } from "./stub-resolve";

const move = (
  direction: "left" | "right" | "up" | "down",
  mm: number,
  id = "e1",
): Extract<Command, { verb: "move_by" }> => ({ verb: "move_by", id, direction, mm });

describe("juntar ajustes seguidos", () => {
  it("suma los toques hacia el mismo lado y resta los contrarios", () => {
    expect(coalesce([move("right", 10), move("right", 10), move("left", 5)])).toEqual([
      move("right", 15),
    ]);
    expect(coalesce([move("right", 10), move("left", 30)])).toEqual([move("left", 20)]);
  });
  it("ir y volver no deja ninguna orden", () => {
    expect(coalesce([move("up", 100), move("down", 100)])).toEqual([]);
  });
  it("lleva los dos ejes por separado", () => {
    expect(
      coalesce([move("right", 10), move("down", 20), move("right", 10), move("up", 5)]),
    ).toEqual([move("right", 20), move("down", 15)]);
  });
  it("no junta piezas distintas ni salta una orden de otro tipo", () => {
    const commands: Command[] = [
      move("right", 10),
      move("right", 10, "e2"),
      { verb: "delete", id: "e3" },
      move("right", 10, "e2"),
    ];
    expect(coalesce(commands)).toEqual(commands);
  });
  it("suma los giros y la última medida reemplaza a la anterior", () => {
    const turn = (by_deg: number): Command => ({ verb: "rotate", id: "e1", by_deg });
    expect(coalesce([turn(90), turn(90), turn(90)])).toEqual([turn(-90)]);
    expect(coalesce([turn(90), turn(270)])).toEqual([]);
    const width = (mm: number): Command => ({
      verb: "resize",
      id: "e1",
      dimension: "width",
      mm,
    });
    expect(coalesce([width(1200), width(1300)])).toEqual([width(1300)]);
  });
  it("de varios arrastres vale el último, y no se juntan con los de otra pieza", () => {
    const drag = (x: number, id = "e1"): Command => ({
      verb: "move_to",
      id,
      at: { x, y: 500 },
      rotation: 0,
    });
    expect(coalesce([drag(1000), drag(2000), drag(1500)])).toEqual([drag(1500)]);
    expect(coalesce([drag(1000), drag(2000, "e2")])).toEqual([drag(1000), drag(2000, "e2")]);
    expect(continues([drag(1000)], drag(2000))).toBe(true);
    expect(continues([drag(1000)], move("right", 10))).toBe(false);
  });
  it("sabe si una orden sigue ajustando lo mismo", () => {
    expect(continues([move("right", 10)], move("up", 10))).toBe(true);
    expect(continues([move("right", 10)], move("up", 10, "e2"))).toBe(false);
    expect(continues([], move("up", 10))).toBe(false);
    expect(continues([move("right", 10)], { verb: "delete", id: "e1" })).toBe(false);
    expect(continues([move("right", 10)], { verb: "rotate", id: "e1", by_deg: 90 })).toBe(false);
  });
});

describe("calcular una orden", () => {
  it("cada orden parte de lo que dejó la anterior y el plano original no cambia", () => {
    const doc = kitchen();
    const before = structuredClone(doc);
    const ran = runCommands(doc, [move("right", 100), move("down", 50)], PLAN_VIEW, stubResolve);
    if (ran.kind !== "ops") throw new Error(ran.kind);
    expect(ran.doc.equipment.e1?.position).toEqual({ x: 1400, y: 400 });
    expect(ran.ops).toHaveLength(2);
    expect(doc).toEqual(before);
  });
  it("devuelve la pregunta sin calcular más", () => {
    const ran = runCommands(
      kitchen(),
      [{ verb: "snap_to", id: "e1", target: { kind: "corner" }, angle: 45 }],
      PLAN_VIEW,
      stubResolve,
    );
    expect(ran.kind).toBe("question");
  });
  it("si el cálculo se cae, responde con palabras simples", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const ran = runCommands(emptyDoc(), [move("right", 1)], PLAN_VIEW, () => {
      throw new Error("sin terminar");
    });
    expect(ran).toEqual({ kind: "error", message: expect.stringContaining("no lo sé hacer") });
    quiet.mockRestore();
  });
  it("si las operaciones no se pueden aplicar, dice por qué", () => {
    const ran = runCommands(kitchen(), [move("right", 1)], PLAN_VIEW, () => ({
      kind: "ops",
      ops: [{ op: "equipment.remove", id: "nada" }],
      said: "",
    }));
    expect(ran.kind).toBe("error");
  });
  it("lo dibujado con el lápiz dice qué se agregó, no solo que hubo un cambio", () => {
    const generic = () => ({ kind: "ops" as const, ops: [], said: "Hice el cambio." });
    const said = (op: object) => {
      const command = { verb: "raw", ops: [op] } as unknown as Command;
      const ran = runCommands(kitchen(), [command], PLAN_VIEW, generic);
      return ran.kind === "ops" ? ran.said : null;
    };
    expect(said({ op: "equipment.place", label: "Horno" })).toBe("Agregué: horno.");
    const box = { op: "equipment.place", footprint: { w: 1500, d: 700 } };
    expect(said({ ...box, label: "Mesón" })).toBe("Agregué: mesón (1,50 × 0,70 m).");
    expect(said({ ...box, label: "Tandoor" })).toBe(
      "Agregué: tandoor (1,50 × 0,70 m, dibujado como una caja).",
    );
    expect(said({ op: "wall.add" })).toBe("Agregué el muro.");
    expect(said({ op: "opening.add" })).toBe("Agregué el vano.");
    expect(said({ op: "wall.delete" })).toBe("Hice el cambio.");
  });
});
