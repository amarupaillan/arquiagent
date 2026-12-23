import type { Doc, Drawing } from "@arquiagent/plan-core";

import { dimEdit, dimFromCamera } from "./dim-target";
import { boxOf, type Box, inside, type Point } from "./geometry";
import { labelBox } from "./label-layout";
import { assumedIds, elementShapes, isAssumed } from "./pieces";
import type { PlanExtras, PlanFrame } from "./plan-view";

/** Lo que se dibuja encima de `planDrawing`: elementos, nombres de recintos y lo supuesto. */
export function planExtras(
  doc: Doc,
  drawing: Drawing,
  /** Con el encuadre, los nombres de recintos esquivan lo que ya está escrito. */
  frame?: PlanFrame,
  minTextMm = 0,
): PlanExtras {
  const elements = elementShapes(doc).map((item) => ({
    ...item,
    state: doc.elements[item.id]?.state ?? null,
  }));
  const text = Math.max(drawing.text_mm, minTextMm * 0.92);
  const taken: Box[] = [
    ...drawing.equipment.map((item) => boxOf(item.polygon)),
    ...drawing.walls.map((item) => boxOf(item.polygon)),
    ...elements.flatMap((item) => item.shapes.map(boxOf)),
    ...(frame?.dims ?? drawing.dims.map((dim) => dim.text)).map(({ at, size }) =>
      around(at, size * 2.5, size * 2.5),
    ),
    ...(frame?.labels ?? []).map(labelBox),
  ];
  const rooms: PlanExtras["rooms"] = [];
  for (const space of Object.values(doc.spaces)) {
    const room = drawing.rooms.find((item) => inside(space.anchor, item.polygon));
    // Una nota adentro ya lo nombra: escribirlo dos veces confunde.
    if (room && drawing.notes.some((note) => inside(note.at, room.polygon))) continue;
    const at = room ? freeSpot(space.name, space.anchor, room.polygon, taken, text) : space.anchor;
    rooms.push({
      id: space.id,
      name: space.name,
      at: { x: at.x, y: at.y },
      ...(room ? { area_m2: room.area_m2 } : {}),
    });
  }
  const assumed = assumedIds(doc);
  const assumedDims = new Set<number>();
  if (assumed.size > 0) {
    drawing.dims.forEach((dim, index) => {
      if (dimFromCamera(doc, dim)) {
        assumedDims.add(index);
        return;
      }
      const edit = dimEdit(doc, dim);
      if (!edit) return;
      const command = edit.command(edit.current);
      const field = command.verb === "resize" ? command.dimension : "offset";
      if (isAssumed(doc, edit.id, field)) assumedDims.add(index);
    });
  }
  return { elements, rooms, lights: lightMarks(doc, drawing), assumed, assumedDims };
}

/** Las luces del plano, numeradas dentro de cada recinto igual que en Propiedades. */
function lightMarks(doc: Doc, drawing: Drawing): PlanExtras["lights"] {
  const counts = new Map<number, number>();
  return Object.values(doc.lights ?? {})
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }))
    .map(({ id, position, off }) => {
      const room = drawing.rooms.findIndex((item) => inside(position, item.polygon));
      const number = (counts.get(room) ?? 0) + 1;
      counts.set(room, number);
      return { id, at: position, number, off: off === true };
    });
}

const around = (p: Point, width: number, height: number): Box => ({
  x0: p.x - width / 2,
  y0: p.y - height / 2,
  x1: p.x + width / 2,
  y1: p.y + height / 2,
});
const touch = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** El lugar libre más cercano al ancla donde el nombre cabe dentro del recinto. */
function freeSpot(
  name: string,
  anchor: Point,
  room: readonly Point[],
  taken: readonly Box[],
  text: number,
): Point {
  const size = { width: Math.max(name.length * 0.62, 4) * text, height: text * 2.8 };
  const fits = (p: Point): boolean => {
    // El texto parte en la primera línea: la caja queda corrida hacia abajo.
    const box = around({ x: p.x, y: p.y + text * 0.4 }, size.width, size.height);
    const corners = [
      { x: box.x0, y: box.y0 },
      { x: box.x1, y: box.y0 },
      { x: box.x1, y: box.y1 },
      { x: box.x0, y: box.y1 },
    ];
    return corners.every((p2) => inside(p2, room)) && !taken.some((other) => touch(box, other));
  };
  if (fits(anchor)) return anchor;
  const area = boxOf(room);
  const step = text * 1.2;
  let best = anchor;
  let least = Infinity;
  for (let x = area.x0 + step; x < area.x1; x += step) {
    for (let y = area.y0 + step; y < area.y1; y += step) {
      const away = Math.hypot(x - anchor.x, y - anchor.y);
      if (away < least && fits({ x, y })) {
        best = { x, y };
        least = away;
      }
    }
  }
  return best;
}
