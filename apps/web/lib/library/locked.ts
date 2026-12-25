import { type Equipment, isLocked, LIMITS, type Op } from "@arquiagent/ops-schema";
import type { Command, CommandOption, PlanDoc } from "@arquiagent/plan-contract";
import { classifyEquipment, clearFinishes, type Doc, resolveCommand } from "@arquiagent/plan-core";
import { targetParts } from "@arquiagent/scene-core";

import { PLAN_VIEW, runCommands } from "../plans/run-command.ts";
import { plain } from "./kinds.ts";
import { labelOf, swapOps } from "./place.ts";
import { brandIn } from "./brands.ts";
import { isFixed, isOwn, standingOf } from "./tags.ts";
import type { Product } from "./types.ts";

export interface LockedPiece {
  /** Pieza del plano. */
  id: string;
  label: string;
}

/** La pieza del plano sobre la que cae una terminación, si es un equipo. */
const equipmentOf = (op: Op): string | null =>
  op.op === "finish.set" ? (targetParts(op.target).piece.split("/")[0] ?? null) : null;

/**
 * Un original del plano: un producto de la librería, o una pieza que nombra una marca ("Horno Rational",
 * leído de un plano) aunque no se sepa todavía qué producto es. A esa se le corrigen las medidas, que
 * se leyeron y pueden estar mal; ni su forma ni su material.
 */
const isOriginal = (piece: Equipment): boolean => isLocked(piece) || brandIn(piece.label) !== null;

type Dressed = Pick<PlanDoc, "equipment" | "finishes">;

/** Lo que una pieza tiene puesto, ella o una parte suya. */
const wornBy = (plan: Dressed, id: string): string =>
  JSON.stringify(
    Object.entries(plan.finishes ?? {})
      .filter(([key]) => key === id || key.startsWith(`${id}/`))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/**
 * Piezas de la librería que quedan con una terminación que antes no tenían así. Se mira cómo queda el
 * plano, y no las órdenes: también se llega poniendo el producto en una pieza que ya era de cobre.
 */
export const newlyDressed = (before: Dressed, after: Dressed): PlanDoc["equipment"][string][] =>
  Object.values(after.equipment).filter((piece) => {
    const worn = wornBy(after, piece.id);
    if (!isOriginal(piece) || worn === "[]") return false;
    const same = before.equipment[piece.id]?.catalog_id === piece.catalog_id;
    return !same || worn !== wornBy(before, piece.id);
  });

/**
 * La pieza, si es un producto de verdad. Se sabe por el plano (`catalog_id` o su nombre), aunque la
 * librería no responda. Una forma de uso libre no se cambia por partes, pero entera sí toma otro material.
 */
export const lockedPiece = (
  piece: PlanDoc["equipment"][string] | undefined,
  products: readonly Product[],
): LockedPiece | null => {
  if (!piece || !isOriginal(piece)) return null;
  const product = products.find((item) => item.id === piece.catalog_id);
  if (product && standingOf(product) === "free") return null;
  return { id: piece.id, label: piece.label };
};

/** La primera pieza bloqueada a la que estos cambios le ponen una terminación. */
export function lockedIn(
  plan: Pick<PlanDoc, "equipment">,
  ops: readonly Op[],
  products: readonly Product[],
): LockedPiece | null {
  for (const op of ops) {
    const id = equipmentOf(op);
    const locked = id === null ? null : lockedPiece(plan.equipment[id], products);
    if (locked) return locked;
  }
  return null;
}

/** Las partes que se le dieron en ArquiAgent. */
const shapeOf = (piece: Equipment | undefined): string =>
  [piece?.build, piece?.component].map((part) => (part ? JSON.stringify(part) : "")).join("");

/**
 * Un cambio que deja un original a medias: sigue nombrando la marca sin serlo, o dice ser un producto y
 * no mide lo que su ficha. null: ninguno. Cómo se ve lo cuida `newlyDressed`; que siga igual, `plan-core`.
 */
export function halfOriginal(
  before: Pick<PlanDoc, "equipment">,
  after: Pick<PlanDoc, "equipment">,
  products: readonly Product[],
): string | null {
  const { min } = LIMITS.equipmentSideMm;
  for (const piece of Object.values(after.equipment)) {
    const was = before.equipment[piece.id];
    const isRead = piece.catalog_id === undefined && brandIn(piece.label) !== null;
    if (was && isRead && shapeOf(piece) !== "" && shapeOf(piece) !== shapeOf(was)) {
      return lockedText({ id: piece.id, label: piece.label });
    }
    if (was?.catalog_id === piece.catalog_id) continue;
    if (piece.catalog_id === undefined) {
      const old = products.find((item) => item.id === was?.catalog_id);
      const brand = old?.brand ? plain(old.brand) : null;
      const said = ` ${plain(piece.label)} `;
      if ((brand && said.includes(` ${brand} `)) || brandIn(piece.label) !== null) {
        return `«${piece.label}» no puede ser una copia propia y llevar el nombre de la marca.`;
      }
      continue;
    }
    const product = products.find((item) => item.id === piece.catalog_id);
    const dims = product && isFixed(product) ? product.dims : null;
    if (!dims) continue;
    const same =
      piece.footprint.w === Math.max(dims.w, min) &&
      piece.footprint.d === Math.max(dims.d, min) &&
      piece.height === dims.h;
    if (!same) return `«${piece.label}» es un producto de marca y va con las medidas de su ficha.`;
  }
  return null;
}

export const lockedText = ({ label }: LockedPiece): string =>
  `«${label}» es un producto de marca y no se modifica. Cámbielo por otro modelo o por una copia propia.`;

/**
 * Piezas que se ven con su propio archivo 3D y a las que se les quiere cambiar solo una parte. El
 * archivo viene de una pieza: no se sabe cuál es la cubierta.
 */
export function wholeOnly(
  plan: Pick<PlanDoc, "equipment">,
  ops: readonly Op[],
  products: readonly Product[],
): { label: string; ops: Op[] } | null {
  let label: string | null = null;
  const whole = ops.map((op): Op => {
    const id = equipmentOf(op);
    const piece = id === null ? undefined : plan.equipment[id];
    if (op.op !== "finish.set" || !piece || op.target === piece.id) return op;
    const product = products.find((item) => item.id === piece.catalog_id);
    if (!product?.model3d?.ready) return op;
    label = piece.label;
    return { ...op, target: piece.id };
  });
  if (label === null) return null;
  const once = new Map(whole.map((op) => [JSON.stringify(op), op]));
  return { label, ops: [...once.values()] };
}

export interface LockedInput {
  doc: Doc;
  /** La pieza bloqueada: tiene `catalog_id`. */
  id: string;
  products: readonly Product[];
  /** Lo que la persona había pedido. Se hace sobre la copia, en el mismo toque. */
  then?: readonly Op[] | undefined;
}

export interface LockedAnswer {
  text: string;
  options: CommandOption[];
}

const MAX_MODELS = 2;
export const COPY_LABEL = "Hacer una copia propia editable";

/**
 * Qué se contesta al querer cambiar un producto de verdad: que no se modifica, otros modelos de la
 * librería que caben en su lugar, y una copia que ya no es de la marca. Toda opción se probó en `doc`.
 */
export function lockedAnswer({ doc, id, products, then = [] }: LockedInput): LockedAnswer {
  const piece = Object.hasOwn(doc.equipment, id) ? doc.equipment[id] : undefined;
  if (!piece) return { text: "Eso ya no está en el plano.", options: [] };
  const product = products.find((item) => item.id === piece.catalog_id);
  const standing = product ? standingOf(product) : "original";
  const why =
    standing === "free"
      ? "es un modelo 3D guardado como archivo y no se modifica."
      : standing === "unsure"
        ? "está por confirmar si es de una marca, y mientras tanto no se modifica."
        : "es un producto de marca y no se modifica.";

  const copy = copyOps(doc, piece, product);
  const changed = tried(doc, [...copy, ...then]);
  const wanted = changed?.equipment[id] ?? piece;
  const options: CommandOption[] = otherModels(doc, id, products, wanted.footprint)
    .slice(0, MAX_MODELS)
    .map(({ name, command }) => ({ label: `Cambiar por «${name}»`, command }));
  // Si lo pedido no se puede ni en la copia, queda la copia sola.
  const ops = changed ? [...copy, ...then] : tried(doc, copy) ? copy : null;
  if (ops) options.push({ label: COPY_LABEL, command: { verb: "raw", ops } });
  return { text: `«${piece.label}» ${why}`, options };
}

export interface OtherModel {
  product: Product;
  name: string;
  /** Lo pone en el lugar de la pieza, con la espalda donde estaba. */
  command: Extract<Command, { verb: "raw" }>;
}

/** Los otros modelos del mismo tipo que caben en su lugar, primero el de medidas más parecidas. */
export function otherModels(
  doc: Doc,
  id: string,
  products: readonly Product[],
  size?: Equipment["footprint"],
): OtherModel[] {
  const piece = Object.hasOwn(doc.equipment, id) ? doc.equipment[id] : undefined;
  if (!piece) return [];
  return similar(piece, products, size ?? piece.footprint)
    .filter((product) => product.id !== piece.library_id)
    .flatMap((product) => {
      const swapped = swapOps(piece, product);
      // El otro viene con sus materiales: los que se le pusieron eran de este.
      const ops = swapped && [...clearFinishes(doc, id), ...swapped];
      return ops && tried(doc, ops)
        ? [{ product, name: nameIn(product), command: { verb: "raw" as const, ops } }]
        : [];
    });
}

/** Lo que queda en el plano. null: no se puede, o choca con algo. */
function tried(doc: Doc, ops: Op[]): Doc | null {
  const ran = runCommands(doc, [{ verb: "raw", ops }], PLAN_VIEW, resolveCommand);
  return ran.kind === "ops" ? ran.doc : null;
}

/** Con sus medidas, que es lo que distingue a dos del mismo modelo o tipo. */
function nameIn(product: Product): string {
  const label = labelOf(product);
  return isOwn(product) ? product.name : label;
}

/** Deja de ser el producto: sin marca, en su lugar, y con las medidas de la ficha como supuestas. */
function copyOps(doc: Doc, piece: Equipment, product: Product | undefined): Op[] {
  const { id } = piece;
  return [
    {
      op: "equipment.set",
      id,
      patch: { label: plainLabel(piece, product), catalog_id: null, library_id: null },
    },
    ...["footprint", "height"]
      .map((field) => `${id}.${field}`)
      .filter((key) => Object.hasOwn(doc.facts, key) && doc.facts[key]?.source === "catalog")
      .map((key): Op => ({ op: "fact.set", key, fact: { source: "default", sure: "assumed" } })),
  ];
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * El nombre sin la marca ni el modelo. Se conserva lo demás ("cocina 6 quemadores"), porque de ahí saca
 * su forma la maqueta. Si no se sabe cuál es la marca, queda solo qué es.
 */
function plainLabel(piece: Equipment, product: Product | undefined): string {
  const { label, category } = piece;
  if (product?.tag === "file" && !product.brand && brandIn(label) === null) return label;
  const kind = classifyEquipment(piece);
  const what = capital(category ?? label.trim().split(/\s+/)[0] ?? label);
  if (!product?.brand) return what;
  const brand = [product.brand, product.model].filter((word) => word !== null).map(escaped);
  // Los textos van escapados: es la marca tal cual, no un patrón de afuera.
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
  const found = new RegExp(`(?<![\\p{L}\\d])(?:${brand.join("|")})(?![\\p{L}\\d])`, "giu");
  const rest = label.replace(found, " ").replace(/\s+/g, " ").trim();
  return rest !== "" &&
    classifyEquipment({ label: rest, ...(category ? { category } : {}) }) === kind
    ? capital(rest)
    : what;
}

/** Los del mismo tipo, primero el de medidas más parecidas a las que se quieren. */
function similar(
  piece: Equipment,
  products: readonly Product[],
  size: Equipment["footprint"],
): Product[] {
  const kind = classifyEquipment(piece);
  const same = ({ name, category }: Product): boolean =>
    kind === "unknown"
      ? piece.category !== undefined && plain(category) === plain(piece.category)
      : classifyEquipment({ label: category, category: name }) === kind;
  const far = ({ dims }: Product): number =>
    dims ? Math.abs(dims.w - size.w) + Math.abs(dims.d - size.d) : Number.POSITIVE_INFINITY;
  return products
    .filter((item) => !item.generic && item.dims !== null && item.id !== piece.catalog_id)
    .filter(same)
    .sort((a, b) => far(a) - far(b));
}
