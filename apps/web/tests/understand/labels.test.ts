import type { Command } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { labelOf } from "../../lib/understand/labels.ts";
import { kitchen, PLAN_VIEW } from "./fixture.ts";

const doc = kitchen();
doc.openings.p8 = { id: "p8", wall_id: "w5", offset: 300, width: 800, type: "door" };
doc.openings.p9 = { id: "p9", wall_id: "w5", offset: 2500, width: 800, type: "door" };

describe("labelOf", () => {
  it.each<[Command, string]>([
    [
      { verb: "move_by", id: "e2", direction: "right", mm: 500 },
      "Correr el mesón 50 cm a la derecha",
    ],
    [
      { verb: "move_by", id: "e3", direction: "up", mm: 1050 },
      "Correr la campana 1,05 m hacia arriba",
    ],
    [{ verb: "delete", id: "e3" }, "Borrar la campana"],
    [{ verb: "rotate", id: "e2", by_deg: -45 }, "Girar el mesón 45° a la izquierda"],
    [{ verb: "resize", id: "e2", dimension: "width", mm: 300 }, "Dejar el mesón de 30 cm de ancho"],
    [
      { verb: "resize", id: "w1", dimension: "thickness", mm: 50, keep: "up" },
      "Dejar el muro de arriba de 5 cm de espesor, sin mover el lado de arriba",
    ],
    [
      {
        verb: "snap_to",
        id: "e2",
        target: { kind: "corner", where: "top_left" },
        angle: 45,
        how: "diagonal",
      },
      "Dejar el mesón en la esquina de arriba a la izquierda, a 45°, en diagonal",
    ],
    [
      { verb: "snap_to", id: "e2", target: { kind: "piece", id: "e3" }, gap: 100 },
      "Dejar el mesón a 10 cm de la campana",
    ],
    [{ verb: "replace", id: "e2", label: "horno" }, "Cambiar el mesón por horno"],
    [{ verb: "set_state", id: "w7", state: "demolish" }, "Marcar el muro nuevo para botarlo"],
    [{ verb: "set_ceiling", h: 2400 }, "Dejar el cielo de todo el plano a 2,40 m"],
    [{ verb: "set_ceiling", space_id: "r2", h: 2400 }, "Dejar el cielo de Bodega a 2,40 m"],
  ])("%j", (command, label) => {
    expect(labelOf(command, doc, PLAN_VIEW)).toBe(label);
  });

  it("un muro contra el que va una pieza se nombra por el lado en que queda", () => {
    const against = (wall_id: string): string =>
      labelOf({ verb: "snap_to", id: "e2", target: { kind: "wall", wall_id } }, doc, PLAN_VIEW);
    expect(against("w7")).toBe("Dejar el mesón contra el muro de la derecha");
    expect(against("w6")).toBe("Dejar el mesón contra el muro de la izquierda");
    expect(labelOf({ verb: "delete", id: "w8" }, doc, PLAN_VIEW)).toBe(
      "Borrar el muro que se va a botar",
    );
  });

  it("dos piezas iguales nunca llevan el mismo texto", () => {
    const labels = ["p1", "p8", "p9"].map((id) => labelOf({ verb: "delete", id }, doc, PLAN_VIEW));
    expect(new Set(labels).size).toBe(3);
    expect(labels[2]).toContain("derecha");
  });

  it("un nombre larguísimo no esconde lo que hace la opción", () => {
    const long = kitchen();
    long.equipment.e2!.label = "mesón ".repeat(19).trim();
    const command: Command = { verb: "move_by", id: "e2", direction: "right", mm: 500 };
    expect(labelOf(command, long, PLAN_VIEW)).toMatch(/… 50 cm a la derecha$/);
  });
});
