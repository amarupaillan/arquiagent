import type { Equipment, Op } from "@arquiagent/ops-schema";
import { apply, classifyEquipment, type Doc, resolveCommand } from "@arquiagent/plan-core";

import { PLAN_VIEW, runCommands } from "../plans/run-command.ts";
import {
  componentText,
  countsOf,
  hasParts,
  kindOfProduct,
  type Made,
  madeOf,
  partsText,
} from "./component.ts";
import { plain } from "./kinds.ts";
import { backShift, factsOf, labelOf, MAX_CATEGORY, originOf } from "./place.ts";
import { SUGGESTED } from "./suppliers.ts";
import { isOwn, standingOf } from "./tags.ts";
import type { Product } from "./types.ts";

type Place = Extract<Op, { op: "equipment.place" }>;

/** Diferencia con que dos medidas siguen siendo la misma. */
export const SAME_MM = 20;

/** Lo que se busca en la librería, y si el alto se sabe de verdad. */
export interface Wanted extends Made {
  heightSaid: boolean;
}

/**
 * El producto de la librería que ya es esta pieza: mismo tipo, medidas y partes. Primero el propio que
 * es idéntico; después, el propio que ya está en este plano y el guardado más recientemente. Si no hay
 * propio, el original de marca, pero solo si es el único: entre dos no se elige por la persona.
 */
export function bestMatch(doc: Doc, want: Wanted, products: readonly Product[]): Product | null {
  const fitting = products.filter((product) => !product.generic && fits(want, product, products));
  const own = fitting.filter(isOwn);
  const text = componentText(want);
  const used = new Set(Object.values(doc.equipment).map((piece) => piece.library_id));
  const [original, another] = fitting.filter((product) => standingOf(product) === "original");
  return (
    own.find((product) => componentText(madeOf(product)) === text) ??
    own.find(({ id }) => used.has(id)) ??
    own[0] ??
    (original && !another ? original : null)
  );
}

function fits(want: Wanted, product: Product, products: readonly Product[]): boolean {
  const { dims, mount } = product;
  const kind = classifyEquipment(want);
  if (!dims || kind === "unknown" || kindOfProduct(product) !== kind) return false;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= SAME_MM;
  if (!near(want.footprint.w, dims.w) || !near(want.footprint.d, dims.d)) return false;
  if (want.heightSaid && want.height !== undefined && !near(want.height, dims.h)) return false;
  if (want.mount && mount && want.mount !== mount) return false;
  // Si dijo cómo está hecha, tiene que ser así.
  if (hasParts(want) && partsText(want) !== partsText(product)) return false;
  const has = countsOf(product.name);
  if (Object.entries(countsOf(want.label)).some(([part, count]) => has[part] !== count)) {
    return false;
  }
  return brandsIn(want.label, products).every((brand) => brand === plain(product.brand ?? ""));
}

/** Marcas que nombró: "horno Rational" no es el Unox, aunque midan lo mismo. */
function brandsIn(label: string, products: readonly Product[]): string[] {
  const brands = new Set(
    [...products.map(({ brand }) => brand ?? ""), ...SUGGESTED.map(({ name }) => name)].map(plain),
  );
  brands.delete("");
  const text = ` ${plain(label)} `;
  return [...brands].filter((brand) => text.includes(` ${brand} `));
}

export interface Matched {
  ops: Op[];
  /** Qué se usó de la librería. Vacío si nada. */
  said: string;
}

/**
 * Cambia las piezas nuevas que ya están en la librería por esas mismas. Lo que la persona dijo o dibujó
 * no se contradice: un componente propio toma las medidas pedidas, y uno de marca, las de su ficha, que
 * se diferencian en 2 cm o menos. Si con el producto algo deja de caber, la pieza queda como venía.
 */
export function matchLibrary(doc: Doc, ops: readonly Op[], products: readonly Product[]): Matched {
  let current = [...ops];
  const used = new Set<string>();
  for (const place of ops) {
    if (place.op !== "equipment.place") continue;
    const { footprint } = place;
    if (!footprint || place.catalog_id || place.library_id) continue;
    if (place.state === "existing" || place.state === "demolish") continue;
    if (reshaped(place, ops)) continue;
    const guessed = (field: "footprint" | "height"): boolean =>
      ops.some(
        (op) =>
          op.op === "fact.set" && op.key === `${place.id}.${field}` && op.fact?.sure === "assumed",
      );
    const want = { ...place, footprint, heightSaid: !guessed("height") };
    const product = bestMatch(doc, want, products);
    if (!product) continue;
    const next = isOwn(product)
      ? withOwn(current, want, product, guessed("footprint"))
      : withCertified(current, want, product);
    if (!stands(doc, next, current)) continue;
    current = next;
    used.add(isOwn(product) ? product.name : labelOf(product));
  }
  return { ops: current, said: usedText([...used]) };
}

/** "Usé «A» y «B» de su librería." */
export function usedText(names: readonly string[]): string {
  const quoted = [...new Set(names)].map((name) => `«${name}»`);
  const last = quoted.pop();
  if (last === undefined) return "";
  return `Usé ${quoted.length > 0 ? `${quoted.join(", ")} y ${last}` : last} de su librería.`;
}

/** Más adelante en la misma propuesta se le cambia algo: ya no es la que se puso. */
const reshaped = ({ id }: Place, ops: readonly Op[]): boolean =>
  id !== undefined && ops.some((op) => op.op === "equipment.set" && op.id === id);

type Asked = Place & { footprint: Equipment["footprint"] };

const swap = (ops: readonly Op[], old: Place, next: Place): Op[] =>
  ops.map((op) =>
    op.op === "equipment.place" && op.id === old.id && samePlace(op, old) ? next : op,
  );
const samePlace = (a: Place, b: Place): boolean =>
  a.label === b.label && a.position.x === b.position.x && a.position.y === b.position.y;

function withOwn(ops: readonly Op[], want: Asked, product: Product, guessed: boolean): Op[] {
  const place = placeOf(want);
  const { dims } = product;
  if (!dims) return [...ops];
  // Una medida supuesta no es de nadie: vale la del componente.
  const footprint = guessed ? { w: dims.w, d: dims.d } : want.footprint;
  const sameShape = componentCounts(want.label) === componentCounts(product.name);
  return swap(ops, place, {
    ...place,
    label: sameShape ? want.label : labelOf(product),
    ...originOf(product),
    ...(guessed ? { position: moved(want, footprint) } : {}),
    footprint,
    height: want.height ?? dims.h,
    category: want.category ?? product.category.slice(0, MAX_CATEGORY),
    ...((want.mount ?? product.mount) ? { mount: want.mount ?? product.mount ?? "floor" } : {}),
  });
}

function withCertified(ops: readonly Op[], want: Asked, product: Product): Op[] {
  const { dims } = product;
  if (!dims) return [...ops];
  const { build: _build, component: _component, ...place } = placeOf(want);
  const footprint = { w: dims.w, d: dims.d };
  const { id } = place;
  const facts = id === undefined ? [] : factsOf(product, id);
  const keys = new Set(facts.map((op) => (op.op === "fact.set" ? op.key : "")));
  const next = swap(ops, placeOf(want), {
    ...place,
    label: labelOf(product),
    ...originOf(product),
    position: moved(want, footprint),
    footprint,
    height: dims.h,
    category: product.category.slice(0, MAX_CATEGORY),
    ...(product.mount ? { mount: product.mount } : {}),
  });
  // Las medidas ya no son las que leyó la IA: son las de la ficha.
  return [...next.filter((op) => op.op !== "fact.set" || !keys.has(op.key)), ...facts];
}

const componentCounts = (label: string): string => JSON.stringify(countsOf(label));

function placeOf(want: Asked): Asked {
  const { heightSaid: _said, ...place } = want as Asked & { heightSaid?: boolean };
  return place;
}

/** Con la espalda donde estaba. */
function moved({ position, rotation, footprint }: Asked, next: Equipment["footprint"]) {
  const by = backShift(rotation, (next.d - footprint.d) / 2);
  return { x: position.x + by.x, y: position.y + by.y };
}

/** Sigue cabiendo. Si lo que venía ya tenía un problema, basta con que se pueda aplicar. */
function stands(doc: Doc, next: Op[], before: Op[]): boolean {
  const ok = (ops: Op[]): boolean =>
    runCommands(doc, [{ verb: "raw", ops }], PLAN_VIEW, resolveCommand).kind === "ops";
  return ok(next) || (!ok(before) && apply(doc, next).ok);
}
