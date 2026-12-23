import { type Doc, type Drawing, planDrawing } from "@arquiagent/plan-core";

/** Muros, vanos, equipos, puntos y desniveles que la propuesta borra del plano. null: no borra ninguno. */
export function removedShapes(
  before: Doc,
  after: Doc,
): Pick<Drawing, "walls" | "openings" | "equipment" | "services" | "levels"> | null {
  const old = planDrawing(before);
  const gone = {
    walls: old.walls.filter((item) => !Object.hasOwn(after.walls, item.id)),
    openings: old.openings.filter((item) => !Object.hasOwn(after.openings, item.id)),
    equipment: old.equipment.filter((item) => !Object.hasOwn(after.equipment, item.id)),
    services: old.services?.filter((item) => !Object.hasOwn(after.services ?? {}, item.id)) ?? [],
    levels:
      old.levels?.filter(
        ({ id }) =>
          !Object.hasOwn(after.floor_levels ?? {}, id) && !Object.hasOwn(after.spaces, id),
      ) ?? [],
  };
  const count = Object.values(gone).reduce((sum, items) => sum + items.length, 0);
  return count === 0 ? null : gone;
}

/** De lo que cambió, qué queda marcado para botar: se dibuja en rojo, no en azul. */
export function markedForDemolition(before: Doc, after: Doc, changed: readonly string[]): string[] {
  const stateOf = (doc: Doc, id: string): string | undefined =>
    doc.walls[id]?.kind ??
    (
      doc.openings[id] ??
      doc.equipment[id] ??
      doc.soffits[id] ??
      doc.elements[id] ??
      doc.services?.[id]
    )?.state;
  return changed.filter(
    (id) => stateOf(after, id) === "demolish" && stateOf(before, id) !== "demolish",
  );
}
