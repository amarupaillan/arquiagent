import type { Command } from "@arquiagent/plan-contract";
import { apply, type Doc, emptyDoc } from "@arquiagent/plan-core";

import type { Resolver } from "../lib/plans/run-command";

/** Cocina de 5,20 por 3,80 con una puerta, un mesón, una cocina y su campana. */
export function kitchen(): Doc {
  const wall = (id: string, a: [number, number], b: [number, number]) => ({
    op: "wall.add" as const,
    id,
    a: { x: a[0], y: a[1] },
    b: { x: b[0], y: b[1] },
    thickness: 150,
    kind: "existing" as const,
  });
  const piece = (id: string, label: string, x: number, y: number, w: number, d: number) => ({
    op: "equipment.place" as const,
    id,
    label,
    position: { x, y },
    rotation: 0,
    footprint: { w, d },
  });
  const built = apply(emptyDoc(), [
    wall("w1", [-75, -75], [5275, -75]),
    wall("w2", [5275, -75], [5275, 3875]),
    wall("w3", [-75, 3875], [5275, 3875]),
    wall("w4", [-75, -75], [-75, 3875]),
    {
      op: "opening.add",
      id: "p1",
      wall_id: "w3",
      offset: 675,
      width: 900,
      type: "door",
      swing: "right",
      hinge: "start",
    },
    piece("e1", "mesón", 1300, 350, 2600, 700),
    piece("e2", "cocina 4 platos", 4000, 400, 900, 800),
    piece("e3", "campana", 4000, 350, 1200, 700),
  ]);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}

/** Lo justo de `resolveCommand` para probar la pantalla y el servidor sin el cálculo de verdad. */
export const stubResolve: Resolver = (doc, command: Command) => {
  if (command.verb === "delete") {
    return { kind: "ops", ops: [{ op: "equipment.remove", id: command.id }], said: "Lo saqué." };
  }
  if (command.verb === "move_by") {
    const item = doc.equipment[command.id];
    if (!item) return { kind: "error", message: "Esa pieza ya no está en el plano." };
    const sign = command.direction === "left" || command.direction === "up" ? -1 : 1;
    const flat = command.direction === "left" || command.direction === "right";
    return {
      kind: "ops",
      ops: [
        {
          op: "equipment.move",
          id: command.id,
          position: {
            x: item.position.x + (flat ? sign * command.mm : 0),
            y: item.position.y + (flat ? 0 : sign * command.mm),
          },
        },
      ],
      said: `Corrí ${item.label} ${command.mm / 10} cm (${command.direction}).`,
    };
  }
  if (command.verb === "snap_to" && command.angle !== undefined && command.how === undefined) {
    return {
      kind: "question",
      text: "¿Cómo la dejo en la esquina?",
      options: [
        { label: "Girada", command: { ...command, how: "rotated" } },
        { label: "Cruzando la esquina", command: { ...command, how: "diagonal" } },
      ],
    };
  }
  return { kind: "error", message: `Todavía no sé hacer eso (${command.verb}).` };
};
