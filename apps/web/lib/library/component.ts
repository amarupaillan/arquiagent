import type { Equipment } from "@arquiagent/ops-schema";
import {
  BOWL_WORDS,
  BURNER_WORDS,
  canonicalJson,
  classifyEquipment,
  countInLabel,
  DOOR_WORDS,
  type EquipmentKind,
} from "@arquiagent/plan-core";
import { defaultSize } from "@arquiagent/scene-core";

import { GENERIC, plain } from "./kinds.ts";
import type { Dims, Mount, Product } from "./types.ts";

/** Lo que hace que una pieza sea la que es. Dónde está y cómo está girada no cuentan. */
export type Made = Pick<
  Equipment,
  "label" | "category" | "footprint" | "height" | "mount" | "build" | "component"
>;

/** Las tres medidas, con el alto con que se dibuja si el plano no lo dice. */
export function dimsOf(piece: Made): Dims {
  const { height } = defaultSize(classifyEquipment(piece));
  return {
    w: Math.round(piece.footprint.w),
    d: Math.round(piece.footprint.d),
    h: Math.round(piece.height ?? height),
  };
}
export const mountOf = (piece: Made): Mount =>
  piece.mount ?? defaultSize(classifyEquipment(piece)).mount;

/** "6 quemadores", "dos tazas": la maqueta saca la forma del nombre, así que son parte de ella. */
export function countsOf(label: string): Record<string, number> {
  const counts = { burner: BURNER_WORDS, bowl: BOWL_WORDS, door: DOOR_WORDS };
  return Object.fromEntries(
    Object.entries(counts).flatMap(([part, words]) => {
      const count = countInLabel(label, words);
      return count === undefined ? [] : [[part, count]];
    }),
  );
}

/** Sin nombres, notas ni valores vacíos: lo que no cambia el dibujo no hace otro componente. */
export function partsText({ build, component }: Pick<Made, "build" | "component">): string {
  return canonicalJson(
    cleaned({
      // "Con repisa" y "sin respaldo" es lo normal: es igual que no decirlo.
      build: {
        ...build,
        shelf: build?.shelf === false ? false : undefined,
        splashback: build?.splashback === true ? true : undefined,
      },
      component: {
        ...component,
        parts: Object.fromEntries(
          Object.entries(component?.parts ?? {}).map(([id, part]) => [
            id,
            { ...part, name: undefined, approx: undefined },
          ]),
        ),
      },
    }) ?? {},
  );
}

function cleaned(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) return value;
  const kept = Object.entries(value).flatMap(([key, item]) => {
    const next = cleaned(item);
    return next === undefined ? [] : [[key, next] as const];
  });
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

/** Dos piezas con el mismo texto son el mismo componente. */
export function componentText(piece: Made): string {
  const kind = classifyEquipment(piece);
  return canonicalJson({
    kind,
    // De lo que no tiene forma conocida solo se sabe cómo se llama.
    ...(kind === "unknown" ? { what: plain(piece.category ?? piece.label) } : {}),
    ...dimsOf(piece),
    mount: mountOf(piece),
    counts: countsOf(piece.label),
    parts: partsText(piece),
  });
}

export const hasParts = (piece: Pick<Made, "build" | "component">): boolean =>
  partsText(piece) !== partsText({});

/** Una genérica sin cambios, que ya está en la librería como `base:`. */
export function isBase(piece: Made): boolean {
  const base = GENERIC.find((item) => item.id === `base:${classifyEquipment(piece)}`);
  return base !== undefined && componentText(piece) === componentText(madeOf(base));
}

/** Un producto como si estuviera en el plano. */
export function madeOf({ name, category, dims, mount, build, component }: Product): Made {
  return {
    label: name,
    category: category.slice(0, 60),
    footprint: { w: dims?.w ?? 1, d: dims?.d ?? 1 },
    ...(dims ? { height: dims.h } : {}),
    ...(mount ? { mount } : {}),
    ...(build ? { build } : {}),
    ...(component ? { component } : {}),
  };
}

/** Qué es un producto: por su categoría, que la pone la app, y si no dice nada, por su nombre. */
export const kindOfProduct = ({ name, category }: Product): EquipmentKind =>
  classifyEquipment({ label: category, category: name });

/** "1200 × 300, de rejilla", al final del nombre de un componente propio. */
const DETAIL_IN_NAME = / \d+ × \d+(?: × \d+)?(?:, .*)?$/;
export const withoutDetail = (name: string): string => name.replace(DETAIL_IN_NAME, "") || name;

const SURFACES: Readonly<Record<string, readonly [words: string, root: string]>> = {
  grid: ["de rejilla", "rejilla"],
  bars: ["de barras", "barra"],
  perforated: ["con perforaciones", "perfora"],
  rails: ["con correderas", "corredera"],
  hooks: ["con ganchos", "gancho"],
};
const NAME_MAX = 120;

/** "Repisa de rejilla 1200 × 300, de cobre": qué es, cuánto mide y qué la distingue. */
export function nameOfMade(piece: Made): string {
  const what = withoutDetail(piece.label.trim());
  const { w, d, h } = dimsOf(piece);
  const usual = defaultSize(classifyEquipment(piece)).height;
  const size = [w, d, ...(h === usual ? [] : [h])].join(" × ");
  const details = detailsOf(piece).filter(([, root]) => !plain(what).includes(root));
  const end = [` ${size}`, ...details.map(([words]) => words)].join(", ");
  const start = (what.charAt(0).toUpperCase() + what.slice(1)).slice(0, 60).trim();
  return `${start}${end}`.slice(0, NAME_MAX).trim();
}

function detailsOf({ build, component }: Made): Array<readonly [words: string, root: string]> {
  const parts = Object.values(component?.parts ?? {});
  const surfaces = new Set(parts.flatMap(({ surface }) => (surface ? [surface.kind] : [])));
  const some = new Set(parts.flatMap(({ material }) => (material ? [material] : [])));
  const words = (id: string): string => id.replace(/[-_]+/g, " ");
  const all = component?.material;
  return [
    ...[...surfaces].sort().flatMap((kind) => {
      const known = SURFACES[kind];
      return known ? [known] : [];
    }),
    ...(all ? [[`de ${words(all)}`, words(all)] as const] : []),
    ...[...some]
      .filter((id) => id !== all)
      .sort()
      .map((id) => [`con partes de ${words(id)}`, words(id)] as const),
    ...(build?.stand ? [["sin patas", "sin patas"] as const] : []),
    ...(build?.shelf === false ? [["sin repisa", "sin repisa"] as const] : []),
    ...(build?.splashback ? [["con respaldo", "respaldo"] as const] : []),
  ];
}

