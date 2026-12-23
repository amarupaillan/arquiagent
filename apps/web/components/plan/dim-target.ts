import type { Command } from "@arquiagent/plan-contract";
import { clearLengthsOf, type Doc, type Drawing } from "@arquiagent/plan-core";

import { hasCamera, isCamera } from "../../lib/surveys/camera";
import type { Point } from "./geometry";

type Dim = Drawing["dims"][number];
type Direction = Extract<Command, { verb: "move_by" }>["direction"];

/** Qué cambia cuando alguien corrige el número de una cota. */
export interface DimEdit {
  /** Pieza que se va a mover o a cambiar de medida. */
  id: string;
  label: string;
  /** Título de la tarjeta, si no es una medida de la pieza. */
  title?: string;
  current: number;
  command: (mm: number) => Command;
}

const CLOSE_MM = 2;

/** Los muros a los que está pegada una cota y los bordes de sus vanos. */
function alongside(doc: Doc, dim: Dim) {
  const u = unit(dim.a, dim.b);
  const near = (p: Point, q: Point): boolean => Math.abs(dot(sub(p, q), u)) <= CLOSE_MM;
  const parallel = (a: Point, b: Point): boolean => Math.abs(cross(unit(a, b), u)) < 1e-3;

  // Muros a los que está pegada la cota: su cara pasa por los dos puntos.
  const hosts = Object.values(doc.walls).filter(
    (wall) =>
      wall.kind !== "demolish" &&
      parallel(wall.a, wall.b) &&
      Math.abs(Math.abs(cross(sub(dim.a, wall.a), unit(wall.a, wall.b))) - wall.thickness / 2) <=
        CLOSE_MM,
  );
  const hostIds = new Set(hosts.map((wall) => wall.id));
  const edges = Object.values(doc.openings).flatMap((opening) => {
    const wall = doc.walls[opening.wall_id];
    if (!wall || !hostIds.has(wall.id)) return [];
    const along = unit(wall.a, wall.b);
    const start = add(wall.a, along, opening.offset);
    return [{ id: opening.id, start, end: add(start, along, opening.width) }];
  });
  const whole = edges.find(
    ({ start, end }) =>
      (near(start, dim.a) && near(end, dim.b)) || (near(start, dim.b) && near(end, dim.a)),
  );
  const touching = (p: Point) => edges.filter(({ start, end }) => near(start, p) || near(end, p));
  return { u, near, parallel, hosts, whole, atA: touching(dim.a), atB: touching(dim.b) };
}

/**
 * ¿Sale de algo que calculó la cámara? A diferencia de `dimEdit`, no necesita saber qué pieza correr:
 * basta con que un dato del muro, o de sus vanos si la cota llega a uno, sea de cámara.
 */
export function dimFromCamera(doc: Doc, dim: Dim): boolean {
  if (!hasCamera(doc)) return false;
  const { u, hosts, whole, atA, atB } = alongside(doc, dim);
  if (whole) return isCamera(doc.facts[`${whole.id}.width`]);
  const span = (a: Point, b: Point) => [dot(a, u), dot(b, u)].sort((p, q) => p - q);
  const [from = 0, to = 0] = span(dim.a, dim.b);
  const walls = hosts.filter((wall) => {
    const [start = 0, end = 0] = span(wall.a, wall.b);
    return Math.min(end, to) - Math.max(start, from) > CLOSE_MM;
  });
  // Una cota que no va junto a un muro puede depender de cualquier cosa.
  if (walls.length === 0) return true;
  if (walls.some((wall) => isCamera(doc.facts[`${wall.id}.length`]))) return true;
  if (atA.length + atB.length === 0) return false;
  const ids = new Set(walls.map((wall) => wall.id));
  return Object.values(doc.openings).some(
    ({ id, wall_id }) =>
      ids.has(wall_id) &&
      (isCamera(doc.facts[`${id}.offset`]) || isCamera(doc.facts[`${id}.width`])),
  );
}

/**
 * Busca de qué es una cota que salió sola del plano: el ancho de un vano, el largo de un muro, o la
 * distancia hasta un vano o hasta un muro que divide. null: depende de varias piezas, y adivinar cuál
 * correr sería cambiar algo que nadie pidió.
 */
export function dimEdit(doc: Doc, dim: Dim): DimEdit | null {
  const { u, near, parallel, hosts, whole, atA, atB } = alongside(doc, dim);
  if (whole) {
    return {
      id: whole.id,
      label: "Ancho del vano",
      current: dim.value,
      command: (mm) => ({ verb: "resize", id: whole.id, dimension: "width", mm }),
    };
  }

  if (atA.length + atB.length > 0) {
    // De un vano a otro: no se sabe cuál correr.
    if (atA.length > 0 && atB.length > 0) return null;
    const opening = (atA[0] ?? atB[0]) as { id: string };
    const away = directionOf(atA.length > 0 ? sub(dim.a, dim.b) : sub(dim.b, dim.a));
    if (away === null) return null;
    return shift(opening.id, "Distancia hasta el vano", dim.value, away);
  }

  const host = hosts.find((wall) =>
    clearLengthsOf(doc, wall.id).some((length) => Math.abs(length - dim.value) <= CLOSE_MM),
  );
  if (!host) return null;
  // Un muro que da a dos recintos no cambia de largo: lo que se corre es el que los divide.
  const dividers = Object.values(doc.walls).filter((wall) => {
    if (wall.kind === "demolish" || wall.id === host.id || parallel(wall.a, wall.b)) return false;
    return [wall.a, wall.b].some(
      (end) =>
        Math.abs(cross(sub(end, host.a), u)) <= host.thickness &&
        ![host.a, host.b].some((corner) => near(corner, end)) &&
        between(end, host.a, host.b, u),
    );
  });
  if (dividers.length === 0) {
    return {
      id: host.id,
      label: "Largo del muro",
      current: dim.value,
      command: (mm) => ({ verb: "resize", id: host.id, dimension: "length", mm }),
    };
  }
  const reaches = (p: Point) =>
    dividers.filter((wall) =>
      [wall.a, wall.b].some(
        (end) => Math.abs(Math.abs(dot(sub(end, p), u)) - wall.thickness / 2) <= CLOSE_MM,
      ),
    );
  const [endA, endB] = [reaches(dim.a), reaches(dim.b)];
  if (endA.length + endB.length !== 1) return null;
  const divider = (endA[0] ?? endB[0]) as { id: string };
  const away = directionOf(endA.length > 0 ? sub(dim.a, dim.b) : sub(dim.b, dim.a));
  return away === null ? null : shift(divider.id, "Distancia hasta el muro", dim.value, away);
}

const OPPOSITE = { left: "right", right: "left", up: "down", down: "up" } as const;

/** Correr la pieza lo que falta para que la cota dé el número escrito. */
const shift = (id: string, label: string, current: number, away: Direction): DimEdit => ({
  id,
  label,
  current,
  command: (mm) => ({
    verb: "move_by",
    id,
    direction: mm >= current ? away : OPPOSITE[away],
    mm: Math.round(Math.abs(mm - current) * 10) / 10,
  }),
});

function directionOf(v: Point): Direction | null {
  const size = Math.hypot(v.x, v.y);
  if (Math.abs(v.y) < size * 0.02) return v.x > 0 ? "right" : "left";
  if (Math.abs(v.x) < size * 0.02) return v.y > 0 ? "down" : "up";
  return null;
}

const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p: Point, u: Point, k: number): Point => ({ x: p.x + u.x * k, y: p.y + u.y * k });
const dot = (p: Point, q: Point): number => p.x * q.x + p.y * q.y;
const cross = (p: Point, q: Point): number => p.x * q.y - p.y * q.x;
const unit = (a: Point, b: Point): Point => {
  const size = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / size, y: (b.y - a.y) / size };
};
const between = (p: Point, a: Point, b: Point, u: Point): boolean => {
  const [s, from, to] = [dot(p, u), dot(a, u), dot(b, u)];
  return s > Math.min(from, to) && s < Math.max(from, to);
};
