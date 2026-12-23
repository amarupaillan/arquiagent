import type { Equipment, Op } from "@arquiagent/ops-schema";
import type { Command, Direction, Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import { pointInPolygon, resolveCommand } from "@arquiagent/plan-core";

import { runCommands } from "../plans/run-command.ts";
import { onScreen, type Piece, piecesOf, type Point } from "../understand/pieces.ts";
import { outlineOf } from "../understand/rooms.ts";
import { wallOn } from "../understand/which.ts";
import { placeProduct, type SaidSize } from "./place.ts";
import type { Product } from "./types.ts";

/** Dónde se puede poner una pieza nueva sin quedar encima de otra. */
export interface Scene {
  doc: PlanDoc;
  view: View;
  /** Punto que tocó. */
  hit?: Hit | undefined;
  /** Recinto del que habla. Con él, "el muro de abajo" es el de ese recinto. */
  space?: string | undefined;
  /** Desde una punta del muro y no desde su centro: así caben varias. */
  packed?: boolean | undefined;
  newId: () => string;
}

export type Place =
  | { kind: "unsaid" }
  | { kind: "here" }
  | { kind: "middle" }
  | { kind: "wall"; wall_id: string }
  | { kind: "side"; side: Direction }
  | { kind: "beside"; id: string; side: "left" | "right" | null }
  | { kind: "over"; id: string };

/** Qué se pone, y cuáles de sus medidas las dijo él. */
export interface Wish {
  product: Product;
  said?: SaidSize | undefined;
}

const SIDE_NAMES = [
  ["up", "de arriba"],
  ["down", "de abajo"],
  ["left", "de la izquierda"],
  ["right", "de la derecha"],
] as const;

export interface Spot {
  label: string;
  command: Command;
  /** No es exactamente lo que dijo: se pregunta antes de proponerlo. */
  ask?: boolean;
}

type Put = (label: string, at: Point, more?: { wall?: string; rotation?: number }) => Spot[];

/**
 * Lugares donde queda bien, el mejor primero. Vacío: no cabe. null: no se entiende el lugar.
 * `near` es la pieza elegida: sin decir dónde, al lado de ella es lo primero que se ofrece.
 */
export function locate(scene: Scene, wish: Wish, place: Place, near?: string): Spot[] | null {
  const { doc, view, hit } = scene;
  const { product, said } = wish;
  const room = outlineOf(doc, scene.space);
  /** En el recinto que dijo: un muro largo puede dar a dos. */
  const inRoom = (at: Point): boolean => !room || pointInPolygon(at, room);
  const inside: Put = (label, at, more) => (inRoom(at) ? put(label, at, more) : []);
  const put: Put = (label, at, more = {}) => {
    const [command] = placeProduct(doc, product, { id: scene.newId(), at, said, ...more }) ?? [];
    return command && fits(doc, command, view) ? [{ label, command }] : [];
  };
  switch (place.kind) {
    case "here":
      return hit ? put("Ahí", hit.point) : byWalls(scene, inside);
    case "unsaid": {
      const piece = near === undefined ? undefined : doc.equipment[near];
      const beside = piece ? besides(piece, product, view) : [];
      const label = `Al lado de «${piece?.label ?? ""}»`;
      return [
        ...beside.flatMap(({ at }) => put(label, at, leaning(doc, piece))).slice(0, 1),
        ...byWalls(scene, inside),
      ];
    }
    case "middle": {
      const middle = middleOf(scene);
      return middle && put("Al medio", middle, { rotation: 0 });
    }
    case "side":
      return byWalls(scene, inside, place.side);
    case "wall": {
      const middle = middleOf(scene);
      const wall = doc.walls[place.wall_id];
      return middle && wall
        ? alongWall(wall, middle, inside, "Contra ese muro", scene.packed)
        : null;
    }
    case "beside":
    case "over": {
      const piece = doc.equipment[place.id];
      if (!piece) return null;
      const more = leaning(doc, piece);
      if (place.kind === "over") {
        if (product.mount === "floor" || product.mount === null) return null;
        return put("Encima", piece.position, more);
      }
      const sides = besides(piece, product, view);
      // Sin decir a cuál lado sirve cualquiera: se ve en azul y se corre si no era ese.
      const asked = sides.filter(({ to }) => place.side === null || to === place.side);
      if (asked.length > 0) return asked.flatMap(({ at }) => put("Al lado", at, more));
      const [far, near] =
        view.kind === "scene" ? ["Hacia el fondo", "Hacia acá"] : ["Más arriba", "Más abajo"];
      // Contra un muro del costado, sus lados quedan arriba y abajo en la pantalla.
      return sides.flatMap(({ at, to }) =>
        put(to === "up" ? far : near, at, more).map((spot) => ({
          ...spot,
          ask: true,
        })),
      );
    }
  }
}

/** Lo que va junto a una pieza se apoya en su mismo muro, o queda girado como ella. */
function leaning(doc: PlanDoc, piece: Equipment | undefined): { wall?: string; rotation?: number } {
  const wall = piece?.attach?.to.kind === "wall" ? piece.attach.to.wall_id : undefined;
  if (wall !== undefined && doc.walls[wall]) return { wall };
  return piece ? { rotation: piece.rotation } : {};
}

/** Centros a los dos lados de una pieza, con las espaldas a la misma altura. */
function besides(
  { position, rotation, footprint }: Equipment,
  { dims }: Product,
  view: View,
): Array<{ at: Point; to: Direction }> {
  if (!dims) return [];
  const angle = (rotation * Math.PI) / 180;
  const wide = { x: Math.cos(angle), y: Math.sin(angle) };
  const back = { x: wide.y, y: -wide.x };
  const far = (footprint.w + dims.w) / 2;
  const behind = (footprint.d - dims.d) / 2;
  return [1, -1].map((way) => {
    const at = {
      x: position.x + wide.x * far * way + back.x * behind,
      y: position.y + wide.y * far * way + back.y * behind,
    };
    const seen = onScreen({ x: 0, y: 0 }, { x: wide.x * way, y: wide.y * way }, view);
    if (Math.abs(seen.x) >= 0.5) return { at, to: seen.x > 0 ? "right" : "left" };
    return { at, to: seen.y > 0 ? "down" : "up" };
  });
}

/** Un lugar libre contra cada muro, visto desde el medio. */
function byWalls(scene: Scene, put: Put, only?: Direction): Spot[] {
  const { doc, view } = scene;
  const middle = middleOf(scene);
  if (!middle) return [];
  const from: Piece = { id: "", type: "note", name: "", at: middle };
  const walls = piecesOf(doc).filter((piece) => piece.type === "wall");
  return SIDE_NAMES.flatMap(([side, name]) => {
    if (only !== undefined && only !== side) return [];
    const found = wallOn(side, from, walls, doc, view);
    const wall = found && doc.walls[found.id];
    return wall ? alongWall(wall, middle, put, `Contra el muro ${name}`, scene.packed) : [];
  });
}

/** El primer lugar libre contra ese muro, partiendo de su centro. */
function alongWall(
  wall: PlanDoc["walls"][string],
  middle: Point,
  put: Put,
  label: string,
  packed = false,
): Spot[] {
  const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  const [dx, dy] = [(wall.b.x - wall.a.x) / length, (wall.b.y - wall.a.y) / length];
  // Hacia adentro: del muro al medio del recinto.
  const inward = Math.sign(-dy * (middle.x - wall.a.x) + dx * (middle.y - wall.a.y)) || 1;
  const off = wall.thickness / 2 + 10;
  for (const along of packed ? fromStart(length) : fromMiddle(length)) {
    const at = {
      x: wall.a.x + dx * along - dy * inward * off,
      y: wall.a.y + dy * along + dx * inward * off,
    };
    const spot = put(label, at, { wall: wall.id });
    if (spot.length > 0) return spot;
  }
  return [];
}

const STEP_MM = 100;
const PACKED_STEP_MM = 50;
const fromStart = (length: number): number[] =>
  Array.from(
    { length: Math.min(Math.floor(length / PACKED_STEP_MM), 400) },
    (_, i) => i * PACKED_STEP_MM,
  );
/** Del centro del muro hacia los lados. */
function fromMiddle(length: number): number[] {
  const steps = Math.floor(length / 2 / STEP_MM);
  return [
    length / 2,
    ...Array.from({ length: Math.min(steps, 200) }, (_, i) => [
      length / 2 + (i + 1) * STEP_MM,
      length / 2 - (i + 1) * STEP_MM,
    ]).flat(),
  ];
}

export function middleOf(scene: Pick<Scene, "doc" | "space">): Point | null {
  const walls = Object.values(scene.doc.walls).flatMap((wall) => [wall.a, wall.b]);
  const points = outlineOf(scene.doc, scene.space) ?? walls;
  if (points.length === 0) return null;
  const mean = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
  const middle = { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) };
  // El medio de un recinto en L puede quedar afuera de él.
  const anchor = scene.space === undefined ? undefined : scene.doc.spaces[scene.space]?.anchor;
  return anchor && !pointInPolygon(middle, points) ? anchor : middle;
}

/** Se puede aplicar y no queda encima de otra pieza de su misma altura. */
function fits(doc: PlanDoc, command: Command, view: View): boolean {
  if (command.verb !== "raw") return false;
  const place = command.ops.find(
    (op): op is Extract<Op, { op: "equipment.place" }> => op.op === "equipment.place",
  );
  if (!place?.footprint) return false;
  const box = { ...place, footprint: place.footprint };
  const crowded = Object.values(doc.equipment).some(
    (other) => other.state !== "demolish" && high(other) === high(box) && overlap(box, other),
  );
  return !crowded && runCommands(doc, [command], view, resolveCommand).kind === "ops";
}

/** Una campana va sobre la cocina: no le quita su lugar en el piso. */
const high = ({ mount, base_z }: Pick<Equipment, "mount" | "base_z">): boolean =>
  mount === "ceiling" || mount === "wall" || (base_z ?? 0) >= 1200;

type Box = Pick<Equipment, "position" | "rotation" | "footprint">;
/** Tocarse no es estar encima. */
const TOUCH_MM = 5;

function overlap(a: Box, b: Box): boolean {
  const axes = [a, b].flatMap(({ rotation }) => {
    const angle = (rotation * Math.PI) / 180;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    return [
      { x, y },
      { x: -y, y: x },
    ];
  });
  const half = ({ rotation, footprint }: Box, axis: Point): number => {
    const angle = (rotation * Math.PI) / 180;
    const wide = Math.abs(axis.x * Math.cos(angle) + axis.y * Math.sin(angle));
    const deep = Math.abs(-axis.x * Math.sin(angle) + axis.y * Math.cos(angle));
    return (footprint.w * wide + footprint.d * deep) / 2;
  };
  return axes.every((axis) => {
    const apart = (b.position.x - a.position.x) * axis.x + (b.position.y - a.position.y) * axis.y;
    return Math.abs(apart) < half(a, axis) + half(b, axis) - TOUCH_MM;
  });
}
