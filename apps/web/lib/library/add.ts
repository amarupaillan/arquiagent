import type { Op } from "@arquiagent/ops-schema";
import type { Command, CommandOption } from "@arquiagent/plan-contract";
import { classifyEquipment, type EquipmentKind, resolveCommand } from "@arquiagent/plan-core";

import { runCommands } from "../plans/run-command.ts";
import { kindOfProduct, madeOf } from "./component.ts";
import { canonical, GENERIC, isVague, matches, plain } from "./kinds.ts";
import { bestMatch, SAME_MM } from "./match.ts";
import { labelOf, whyNot } from "./place.ts";
import { locate, type Place, type Scene, type Spot, type Wish } from "./spots.ts";
import { isOwn } from "./tags.ts";
import type { Dims, Product } from "./types.ts";

/** Lo que se contesta a "pon una freidora acá": el cambio, una pregunta o por qué no se puede. */
export type Said =
  | { kind: "commands"; commands: Command[] }
  | { kind: "question"; text: string; options: CommandOption[] }
  | { kind: "cannot"; message: string };

export interface AddInput extends Scene {
  /** Ids de lo que tiene elegido. */
  selected: readonly string[];
  /** Lo guardado y las piezas genéricas. */
  products: readonly Product[];
}

/** Una pieza nueva como la entendió la IA. Las medidas van en mm y solo si las dijo. */
export interface NewPiece {
  what: string;
  kind: EquipmentKind;
  width?: number | undefined;
  depth?: number | undefined;
  height?: number | undefined;
  place: Place;
  /** Recinto que nombró. */
  space?: string | undefined;
}

/** Palabras que unen y no dicen cuál es. */
export const FILLER = /\b(?:de|del|la|el|los|las|para|con|marca|modelo|libreria)\b/g;
const MAX_OPTIONS = 4;
/** Alto de una caja sin forma conocida: el de un mesón. */
const BOX_HEIGHT_MM = 900;

/** Sin saber si es "el" o "la", se nombra entre comillas. */
const quoted = (label: string): string => `«${label}»`;

/** Lo guardado manda sobre lo genérico: si tiene un horno, "un horno" es ese. */
export function wanted(what: string, products: readonly Product[], size: Partial<Dims>): Wish[] {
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
  // Un producto de verdad mide lo que mide: si pidió otra medida, no es ese.
  const saved = found.filter((product) => !product.generic && sameSize(product, size));
  // Un componente propio ya se hizo una vez. Van del más nuevo al más antiguo: vale el primero.
  const own = saved.find((product) => isOwn(product) && meant(product, text, size));
  if (own) return [resized(own, size)];
  const real = saved.filter((product) => !isOwn(product));
  if (real.length > 0) return real.map((product) => ({ product }));
  if (isVague(what)) return [];
  // "Descalcificador" es el ablandador de siempre.
  const said = canonical(what);
  if (plain(said) !== plain(what)) {
    const own = wanted(
      plain(said),
      products.filter((product) => !product.generic),
      size,
    );
    if (own.length > 0) return own;
  }
  const called = products.filter((product) => product.generic && product.name === said);
  const generic = called.length > 0 ? called : found.filter((product) => product.generic);
  // "Mesón" es el mesón, aunque también exista el refrigerado.
  const exact = generic.filter((product) => plain(product.name) === plain(said));
  return (exact.length > 0 ? exact : generic).map((product) => resized(product, size));
}

/**
 * "Un mesón" a secas es el de siempre, no el último de 3 m que hizo. Un componente propio se usa si dijo
 * la medida, si lo nombró por lo que tiene de propio, o si mide como el de siempre.
 */
function meant(product: Product, text: string, size: Partial<Dims>): boolean {
  if (Object.values(size).some((mm) => mm !== undefined)) return true;
  const base = GENERIC.find((item) => item.id === `base:${kindOfProduct(product)}`);
  return !base?.dims || !matches(base, text) || sameSize(product, base.dims);
}

const sameSize = ({ dims }: Product, size: Partial<Dims>): boolean =>
  (["w", "d", "h"] as const).every(
    (key) => size[key] === undefined || (dims && Math.abs(dims[key] - size[key]) <= SAME_MM),
  );

/** Una pieza genérica con las medidas que dijo; las otras siguen supuestas. */
export function resized(product: Product, size: Partial<Dims>): Wish {
  const { dims } = product;
  if (!dims) return { product };
  return {
    product: {
      ...product,
      dims: { w: size.w ?? dims.w, d: size.d ?? dims.d, h: size.h ?? dims.h },
    },
    said: {
      footprint: size.w !== undefined && size.d !== undefined,
      height: size.h !== undefined,
    },
  };
}

/** Pone una pieza. Con varias que calzan, pregunta cuál. null: no se entiende el lugar. */
export function addPiece(input: AddInput, found: readonly Wish[], place: Place): Said | null {
  const [first] = found;
  if (!first) return null;
  const near = input.selected.length === 1 ? input.selected[0] : undefined;

  if (found.length > 1) {
    const options = found.slice(0, MAX_OPTIONS).flatMap((wish) => {
      const spot = locate(input, wish, place, near)?.[0];
      return spot ? [{ label: labelOf(wish.product), command: spot.command }] : [];
    });
    // Sin lugar claro, primero se elige cuál y se pone donde quepa: después se corre.
    return options.length > 0 ? { kind: "question", text: "¿Cuál pongo?", options } : null;
  }

  const label = labelOf(first.product);
  const problem = whyNot(first.product);
  if (problem) return { kind: "cannot", message: `${label}: ${problem.message}` };
  const spots = locate(input, first, place, near);
  if (spots === null) return null;
  const [spot] = spots;
  if (!spot) return noRoom(label);
  if (spot.ask || place.kind === "unsaid" || (place.kind === "here" && !input.hit)) {
    return {
      kind: "question",
      text: `¿Dónde pongo ${quoted(label)}?`,
      options: spots.map((item) => ({ label: item.label, command: item.command })),
    };
  }
  return { kind: "commands", commands: [spot.command] };
}

const noRoom = (label: string): Said => ({
  kind: "cannot",
  message: `No hay espacio ahí para ${quoted(label)}.`,
});

/** Lo que entendió la IA. null: apunta a algo que no existe o no se puede poner así. */
export function addPieces(input: AddInput, pieces: readonly NewPiece[]): Said | null {
  const wishes: Array<{ found: Wish[]; place: Place; space: string | undefined }> = [];
  for (const piece of pieces) {
    const found = wishOf(input, piece);
    if (!Array.isArray(found)) return found;
    wishes.push({ found, place: piece.place, space: piece.space ?? input.space });
  }
  const [only] = wishes;
  if (!only) return null;
  if (wishes.length === 1) return addPiece({ ...input, space: only.space }, only.found, only.place);
  // Con varias a la vez no se pregunta cuál y dónde de cada una: hace falta que esté claro.
  if (wishes.some(({ found }) => found.length !== 1)) return null;
  const all = wishes.flatMap(({ found: [wish], place, space }) =>
    wish ? [{ wish, place, space }] : [],
  );
  if (!all.some(({ place }) => vague(input, place))) {
    const put = together(input, all);
    if (put === null) return null;
    return typeof put === "string" ? noRoom(put) : { kind: "commands", commands: put };
  }
  const options = SIDES.flatMap(([side, name]) => {
    const placed = all.map(({ wish, place, space }) => ({
      wish,
      space,
      place: vague(input, place) ? ({ kind: "side", side } as const) : place,
    }));
    const put = together(input, placed);
    const command = Array.isArray(put) && joined(put);
    return command ? [{ label: `Contra el muro ${name}`, command }] : [];
  });
  return options.length > 0
    ? { kind: "question", text: "¿Dónde las pongo?", options }
    : { kind: "cannot", message: "No encontré un muro con espacio para todas." };
}

const SIDES = [
  ["up", "de arriba"],
  ["down", "de abajo"],
  ["left", "de la izquierda"],
  ["right", "de la derecha"],
] as const;

const vague = ({ hit }: Scene, { kind }: Place): boolean =>
  kind === "unsaid" || (kind === "here" && !hit);

function wishOf(input: AddInput, piece: NewPiece): Wish[] | Said {
  const size: Partial<Dims> = {
    ...(piece.width === undefined ? {} : { w: piece.width }),
    ...(piece.depth === undefined ? {} : { d: piece.depth }),
    ...(piece.height === undefined ? {} : { h: piece.height }),
  };
  const what = piece.what.trim();
  const saved = wanted(
    plain(what),
    input.products.filter((product) => !product.generic),
    size,
  );
  if (saved.length > 0) return saved;

  const name = (what.charAt(0).toUpperCase() + what.slice(1)).slice(0, 120);
  // La maqueta mira primero el nombre: las medidas supuestas tienen que ser de esa misma forma.
  const named = classifyEquipment({ label: name });
  const kind = named === "unknown" ? piece.kind : named;
  const shape = GENERIC.find((product) => product.id === `base:${kind}`);
  if (shape) return [known(input, resized({ ...shape, name }, size), size)];
  if (size.w === undefined || size.d === undefined) {
    return {
      kind: "question",
      text: `No tengo la forma de ${quoted(name)}. ¿Cuánto mide de ancho y de fondo? Va como una caja con esas medidas.`,
      options: [],
    };
  }
  const [any] = GENERIC;
  if (!any) return [];
  const box: Product = {
    ...any,
    id: "base:unknown",
    name,
    category: what.toLowerCase().slice(0, 80),
    dims: { w: size.w, d: size.d, h: BOX_HEIGHT_MM },
    mount: "floor",
  };
  return [resized(box, size)];
}

/** La misma pieza, si ya está en la librería aunque se llame distinto. */
function known({ doc, products }: AddInput, wish: Wish, size: Partial<Dims>): Wish {
  const made = { ...madeOf(wish.product), heightSaid: size.h !== undefined };
  const product = bestMatch(doc, made, products);
  if (!product) return wish;
  return isOwn(product) ? resized(product, size) : { product };
}

interface Placement {
  wish: Wish;
  place: Place;
  space: string | undefined;
}

/** Una tras otra sobre el mismo plano, para que no se tapen. Un texto: esa pieza no cupo. */
function together(input: AddInput, all: readonly Placement[]): Command[] | string | null {
  const put = inTurn(input, all);
  // Partiendo del centro a veces no caben todas: entonces, desde una punta.
  return typeof put === "string" ? inTurn({ ...input, packed: true }, all) : put;
}

function inTurn(input: AddInput, all: readonly Placement[]): Command[] | string | null {
  let { doc } = input;
  const commands: Command[] = [];
  const last = new Map<string, string>();
  for (const { wish, place, space } of all) {
    if (whyNot(wish.product)) return labelOf(wish.product);
    const key = JSON.stringify(place);
    const before = last.get(key);
    // "Dos freidoras acá": la segunda va al lado de la primera.
    const side = place.kind === "beside" ? place.side : null;
    const next: Place =
      before !== undefined && (place.kind === "here" || place.kind === "beside")
        ? { kind: "beside", id: before, side }
        : place;
    const spots = locate({ ...input, doc, space }, wish, next);
    if (spots === null) return null;
    const spot: Spot | undefined = spots[0];
    if (!spot) return labelOf(wish.product);
    const ran = runCommands(doc, [spot.command], input.view, resolveCommand);
    if (ran.kind !== "ops") return null;
    const id = placedId(spot.command);
    if (id !== undefined) last.set(key, id);
    ({ doc } = ran);
    commands.push(spot.command);
  }
  return commands;
}

const placedId = (command: Command): string | undefined =>
  command.verb === "raw"
    ? command.ops.find(
        (op): op is Extract<Op, { op: "equipment.place" }> => op.op === "equipment.place",
      )?.id
    : undefined;

/** Una opción lleva una sola orden. */
const joined = (commands: readonly Command[]): Command => ({
  verb: "raw",
  ops: commands.flatMap((command) => (command.verb === "raw" ? command.ops : [])),
});
