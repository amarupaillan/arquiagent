import type { Equipment, Op } from "@arquiagent/ops-schema";
import type {
  Command,
  CommandOption,
  Direction,
  Hit,
  PlanDoc,
  View,
} from "@arquiagent/plan-contract";
import { resolveCommand } from "@arquiagent/plan-core";

import { runCommands } from "../plans/run-command.ts";
import { mentioned, onScreen, type Piece, piecesOf, type Point } from "../understand/pieces.ts";
import { wallOn } from "../understand/which.ts";
import { matches, plain } from "./kinds.ts";
import { labelOf, placeProduct, whyNot } from "./place.ts";
import type { Product } from "./types.ts";

/**
 * "Pon un horno Unox contra el muro de la derecha", sin IA. Solo contesta si entiende la frase
 * entera: lo demás sigue su camino de siempre.
 */
export type Said =
  | { kind: "commands"; commands: Command[] }
  | { kind: "question"; text: string; options: CommandOption[] }
  | { kind: "cannot"; message: string };

export interface SayInput {
  said: string;
  doc: PlanDoc;
  view: View;
  hit?: Hit | undefined;
  /** Lo guardado y las piezas genéricas. */
  products: readonly Product[];
  newId: () => string;
}

type Where =
  | { kind: "unsaid" }
  | { kind: "here" }
  | { kind: "middle" }
  | { kind: "wall"; side: Direction }
  | { kind: "beside"; side: "left" | "right" | null; name: string }
  | { kind: "over"; name: string };

/** "Un" o "otro": lo que falta en el plano. "Pon la campana…" mueve la que ya está. */
const ASKS =
  /^(?:por favor )?(?:ahora |y )?(?:pon|ponme|ponga|pongame|pongamos|poner|agrega|agregame|agregue|agreguemos|agregar|coloca|colocame|coloque|colocar|mete|anade|suma|quiero|necesito|dibuja|dibujame)(?: (?:poner|agregar|colocar))? (?:un|una|otro|otra) (.+?)(?: por favor)?$/;
const WALL = "(?:muro|pared|muralla|tabique)";
const PLACES: ReadonlyArray<readonly [RegExp, (match: RegExpExecArray) => Where]> = [
  [/ (?:aca|aqui|ahi)$/, () => ({ kind: "here" })],
  [
    / (?:al|en el) (?:medio|centro)(?: del? (?:la )?(?:cocina|recinto|local|plano))?$/,
    () => ({ kind: "middle" }),
  ],
  [
    new RegExp(
      ` (?:en|contra|pegad[oa] a|pegad[oa] contra|apoyad[oa] en|junto a|al)(?: el| la|l)? ?${WALL} (?:de |del )?(?:la |el )?(derecha|derecho|izquierda|izquierdo|arriba|abajo|fondo)$`,
    ),
    (match) => ({ kind: "wall", side: SIDES[match[1] ?? ""] ?? "up" }),
  ],
  [
    / (?:al lado|a un lado|a la derecha|a la izquierda|junto) (?:del?|al?) (?:la |el )?([a-zñ ]+)$/,
    (match) => ({
      kind: "beside",
      side: / a la derecha /.test(match[0])
        ? "right"
        : / a la izquierda /.test(match[0])
          ? "left"
          : null,
      name: match[1] ?? "",
    }),
  ],
  [
    / (?:sobre|encima del?|arriba del?) (?:la |el )?([a-zñ ]+)$/,
    (match) => ({ kind: "over", name: match[1] ?? "" }),
  ],
];
const SIDES: Readonly<Record<string, Direction>> = {
  derecha: "right",
  derecho: "right",
  izquierda: "left",
  izquierdo: "left",
  arriba: "up",
  fondo: "up",
  abajo: "down",
};
const SIDE_NAMES = [
  ["up", "de arriba"],
  ["down", "de abajo"],
  ["left", "de la izquierda"],
  ["right", "de la derecha"],
] as const;
/** Palabras que unen y no dicen cuál es. */
const FILLER = /\b(?:de|del|la|el|los|las|para|con|marca|modelo|libreria)\b/g;
const MAX_OPTIONS = 4;

/** ¿Pide poner algo nuevo? Es barato: sirve para no ir a buscar la librería en cada frase. */
export const asksProduct = (said: string): boolean => ASKS.test(plain(said));

export function sayProduct(input: SayInput): Said | null {
  const asked = ASKS.exec(plain(input.said))?.[1];
  if (asked === undefined) return null;
  const { what, where } = split(asked);
  const found = wanted(what, input.products);
  const [first] = found;
  if (!first) return null;

  if (found.length > 1) {
    const options = found.slice(0, MAX_OPTIONS).flatMap((product) => {
      const spot = locate(input, product, where)?.[0];
      return spot ? [{ label: labelOf(product), command: spot.command }] : [];
    });
    // Sin lugar claro, primero se elige cuál y se pone donde quepa: después se corre.
    return options.length > 0 ? { kind: "question", text: "¿Cuál pongo?", options } : null;
  }

  const problem = whyNot(first);
  if (problem) return { kind: "cannot", message: `${labelOf(first)}: ${problem.message}` };
  const spots = locate(input, first, where);
  if (spots === null) return null;
  const [spot] = spots;
  if (!spot)
    return { kind: "cannot", message: `No hay espacio ahí para ${article(labelOf(first))}.` };
  if (spot.ask || where.kind === "unsaid" || (where.kind === "here" && !input.hit)) {
    return {
      kind: "question",
      text: `¿Dónde pongo ${article(labelOf(first))}?`,
      options: spots.map(({ label, command }) => ({ label, command })),
    };
  }
  return { kind: "commands", commands: [spot.command] };
}

/** "el horno combi": sin saber si es "el" o "la", se nombra entre comillas. */
const article = (label: string): string => `«${label}»`;

function split(asked: string): { what: string; where: Where } {
  for (const [pattern, read] of PLACES) {
    const match = pattern.exec(` ${asked}`);
    if (match) return { what: ` ${asked}`.slice(0, match.index).trim(), where: read(match) };
  }
  return { what: asked, where: { kind: "unsaid" } };
}

/** Lo guardado manda sobre lo genérico: si tiene un horno, "un horno" es ese. */
function wanted(what: string, products: readonly Product[]): Product[] {
  const text = what.replace(FILLER, " ").trim();
  if (text === "") return [];
  // Lo primero que dice es lo que es: "un muro" no es una repisa de muro.
  const [head = ""] = text.split(" ");
  const found = products.filter((product) => {
    const { category, name, brand, model } = product;
    const starts = [category, name].map((item) => plain(item).split(" ")[0] ?? "");
    const named = { ...product, category: starts[0] ?? "", name: starts[1] ?? "", brand, model };
    return matches(product, text) && matches(named, head);
  });
  const saved = found.filter((product) => !product.generic);
  if (saved.length > 0) return saved;
  // "Mesón" es el mesón, aunque también exista el refrigerado.
  const exact = found.filter((product) => plain(product.name) === plain(what));
  return exact.length > 0 ? exact : found;
}

interface Spot {
  label: string;
  command: Command;
  /** No es exactamente lo que dijo: se pregunta antes de proponerlo. */
  ask?: boolean;
}

/** Lugares donde queda bien, el mejor primero. Vacío: no cabe. null: no se entiende el lugar. */
function locate(input: SayInput, product: Product, where: Where): Spot[] | null {
  const { doc, view, hit } = input;
  const put = (
    label: string,
    at: Point,
    more: { wall?: string; rotation?: number } = {},
  ): Spot[] => {
    const [command] = placeProduct(doc, product, { id: input.newId(), at, ...more }) ?? [];
    return command && fits(doc, command, view) ? [{ label, command }] : [];
  };
  switch (where.kind) {
    case "here":
      return hit ? put("Ahí", hit.point) : byWalls(input, put);
    case "unsaid":
      return byWalls(input, put);
    case "middle": {
      const middle = middleOf(doc);
      return middle && put("Al medio", middle, { rotation: 0 });
    }
    case "wall":
      return byWalls(input, put, where.side);
    case "beside":
    case "over": {
      const piece = onlyOne(doc, where.name);
      if (!piece) return null;
      const wall = piece.attach?.to.kind === "wall" ? piece.attach.to.wall_id : undefined;
      const more = wall && doc.walls[wall] ? { wall } : { rotation: piece.rotation };
      if (where.kind === "over") {
        if (product.mount === "floor" || product.mount === null) return null;
        return put("Encima", piece.position, more);
      }
      const sides = besides(piece, product, view);
      const said = sides.filter(({ to }) => where.side === null || to === where.side);
      if (said.length > 0) return said.flatMap(({ at }) => put("Al lado", at, more));
      // Contra un muro del costado, sus lados quedan arriba y abajo en la pantalla.
      return sides.flatMap(({ at, to }) =>
        put(to === "up" ? "Más arriba" : "Más abajo", at, more).map((spot) => ({
          ...spot,
          ask: true,
        })),
      );
    }
  }
}

function onlyOne(doc: PlanDoc, name: string): Equipment | null {
  // "El horno combi" no es el de convección: tienen que estar todas las palabras.
  const words = name.replace(FILLER, " ").split(" ").filter(Boolean);
  const found = mentioned(piecesOf(doc), name).filter((piece) => {
    const have = plain(piece.name).split(" ");
    return (
      piece.type === "equipment" &&
      words.every((word) => have.some((other) => other.startsWith(word)))
    );
  });
  return found.length === 1 ? (doc.equipment[found[0]?.id ?? ""] ?? null) : null;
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
function byWalls(
  { doc, view }: SayInput,
  put: (label: string, at: Point, more: { wall: string }) => Spot[],
  only?: Direction,
): Spot[] {
  const middle = middleOf(doc);
  if (!middle) return [];
  const from: Piece = { id: "", type: "note", name: "", at: middle };
  const walls = piecesOf(doc).filter((piece) => piece.type === "wall");
  return SIDE_NAMES.flatMap(([side, name]) => {
    if (only !== undefined && only !== side) return [];
    const found = wallOn(side, from, walls, doc, view);
    const wall = found && doc.walls[found.id];
    if (!wall) return [];
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    const [dx, dy] = [(wall.b.x - wall.a.x) / length, (wall.b.y - wall.a.y) / length];
    // Hacia adentro: del muro al medio del recinto.
    const inward = Math.sign(-dy * (middle.x - wall.a.x) + dx * (middle.y - wall.a.y)) || 1;
    const off = wall.thickness / 2 + 10;
    for (const along of fromMiddle(length)) {
      const at = {
        x: wall.a.x + dx * along - dy * inward * off,
        y: wall.a.y + dy * along + dx * inward * off,
      };
      const spot = put(`Contra el muro ${name}`, at, { wall: wall.id });
      if (spot.length > 0) return spot;
    }
    return [];
  });
}

const STEP_MM = 100;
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

function middleOf(doc: PlanDoc): Point | null {
  const points = Object.values(doc.walls).flatMap((wall) => [wall.a, wall.b]);
  if (points.length === 0) return null;
  const mean = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
  return { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) };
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
