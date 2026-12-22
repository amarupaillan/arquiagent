import { LIMITS } from "@arquiagent/ops-schema";
import { emptyPlan, type Fact, type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import {
  BLOCKING_CODES,
  type Doc,
  interiorRooms,
  pointInPolygon,
  validate,
} from "@arquiagent/plan-core";

import type { Measured, SurveyResult } from "./result.ts";

/**
 * De lo medido con Levanta a un plano. Es geometría, sin IA. Levanta mide por las caras interiores y
 * con la y hacia arriba; el plano guarda los ejes de los muros y la y hacia abajo.
 */
export type SurveyPlan =
  | {
      ok: true;
      doc: Doc;
      /** Lo que no cabe en un plano y quedó fuera, en palabras. */
      left: string[];
    }
  | { ok: false; message: string };

interface Point {
  x: number;
  y: number;
}

const DEFAULT_THICKNESS_MM = 150;
/** Error típico de cada instrumento. */
const ERROR_MM = { laser: 2, huincha: 5 } as const;
/** Más que esto entre lo anotado y lo dibujado, y la medida no se da por comprobada. */
const AGREE_MM = 10;
/** Holgura del control: el plano tiene que devolver las medidas interiores de Levanta. */
const SLACK_MM = 1;
const STRAIGHT = 1e-3;

const TYPES = { puerta: "door", ventana: "window", paso: "pass" } as const;
const NAMES = { puerta: "La puerta", ventana: "La ventana", paso: "El paso" } as const;

const NOT_YET =
  "No pude pasar esta pieza sin cambiar sus medidas. Suele ser un muro o un pilar que entra y es más angosto que el espesor de los muros.";

export function planFromSurvey(result: SurveyResult, name: string, versionId: string): SurveyPlan {
  const ref = `levanta:${versionId}`;
  const doc: PlanDoc = emptyPlan();
  const left: string[] = [];
  const measured = (value: Measured, agrees = true): Fact =>
    value.con && agrees
      ? { source: "survey", sure: "verified", error_mm: ERROR_MM[value.con], ref }
      : { source: "survey", sure: "assumed", ref };

  const inner = result.puntos.map(([x, y]): Point => ({ x, y: y === 0 ? 0 : -y }));
  const count = inner.length;
  const at = (list: readonly Point[], i: number): Point => list[(i + count) % count] as Point;
  const along = inner.map((a, i) => unit(a, at(inner, i + 1)));
  const { thicknessMm: thickness, known } = thicknessOf(result);
  if (result.espesor && !known) left.push("El espesor de los muros es imposible: puse 15 cm.");
  // El recinto queda a la derecha de cada muro: hacia afuera es a la izquierda.
  const out = (i: number): Point => {
    const { x, y } = at(along, i);
    return { x: (y * thickness) / 2, y: (-x * thickness) / 2 };
  };
  const axis = inner.map((corner, i) =>
    meet(add(corner, out(i - 1)), at(along, i - 1), add(corner, out(i)), at(along, i)),
  );

  inner.forEach((corner, i) => {
    const id = `w${i + 1}`;
    doc.walls[id] = { id, a: at(axis, i), b: at(axis, i + 1), thickness, kind: "existing" };
    const wall = result.muros[i] as Measured;
    const agrees = Math.abs(wall.mm - distance(corner, at(inner, i + 1))) <= AGREE_MM;
    doc.facts[`${id}.length`] = measured(wall, agrees);
    doc.facts[`${id}.thickness`] =
      result.espesor && known
        ? measured(result.espesor)
        : { source: "default", sure: "assumed", ref };
  });

  result.vanos.forEach((vano, index) => {
    const id = `o${index + 1}`;
    const { desde, ancho, alto, antepecho } = vano;
    const start = at(inner, vano.muro);
    const from = at(axis, vano.muro);
    const direction = at(along, vano.muro);
    const shift = (start.x - from.x) * direction.x + (start.y - from.y) * direction.y;
    const { min, max } = LIMITS.openingWidthMm;
    const inside = desde.mm + ancho.mm <= distance(start, at(inner, vano.muro + 1)) + SLACK_MM;
    if (ancho.mm < min || ancho.mm > max || !inside) return left.push(leftOut(vano));
    doc.openings[id] = {
      id,
      wall_id: `w${vano.muro + 1}`,
      offset: desde.mm + shift,
      width: ancho.mm,
      type: TYPES[vano.tipo],
      ...(vano.tipo === "puerta"
        ? { swing: "left" as const, hinge: vano.bisagra === "izquierda" ? "start" : "end" }
        : {}),
      sill: antepecho.mm,
      head: antepecho.mm + alto.mm,
    };
    doc.facts[`${id}.offset`] = measured(desde);
    doc.facts[`${id}.width`] = measured(ancho);
    // El antepecho de una puerta es el piso: no se mide.
    const hasSill = vano.tipo === "ventana";
    if (hasSill) doc.facts[`${id}.sill`] = measured(antepecho);
    doc.facts[`${id}.head`] = measured(hasSill && alto.con ? antepecho : alto);
  });

  if (result.altura) {
    const { min, max } = LIMITS.ceilingHeightMm;
    if (result.altura.mm >= min && result.altura.mm <= max) {
      doc.level.ceiling_h = result.altura.mm;
      doc.facts["level.ceiling_h"] = measured(result.altura);
    } else left.push("La altura del cielo es imposible: quedó sin altura.");
  }
  const anchor = pointInside(inner);
  if (anchor) doc.spaces.r1 = { id: "r1", name, anchor };

  // Un vano que choca con otro o con el cielo se saca, y se dice. El resto de la pieza sirve igual.
  for (const { code, ids } of validate(doc as Doc)) {
    if (!BLOCKING_CODES.has(code)) continue;
    const id = [...ids].reverse().find((item) => Object.hasOwn(doc.openings, item));
    if (id === undefined) continue;
    const vano = result.vanos[Number(id.slice(1)) - 1];
    delete doc.openings[id];
    for (const field of ["offset", "width", "sill", "head"]) delete doc.facts[`${id}.${field}`];
    if (vano) left.push(leftOut(vano));
  }

  return readPlan(doc).ok && keepsMeasures(doc as Doc, inner, along)
    ? { ok: true, doc: doc as Doc, left }
    : { ok: false, message: NOT_YET };
}

function thicknessOf({ espesor }: SurveyResult): { thicknessMm: number; known: boolean } {
  const { min, max } = LIMITS.wallThicknessMm;
  const known = espesor !== null && espesor.mm >= min && espesor.mm <= max;
  return { thicknessMm: known ? espesor.mm : DEFAULT_THICKNESS_MM, known };
}

const leftOut = (vano: SurveyResult["vanos"][number]): string =>
  `${NAMES[vano.tipo]} del muro ${vano.muro + 1} no calza con sus medidas: agréguela en el plano.`;

/** ¿El plano devuelve cada medida interior? Los muros en línea se miden juntos. */
function keepsMeasures(doc: Doc, inner: readonly Point[], along: readonly Point[]): boolean {
  const count = inner.length;
  const sides = interiorRooms(doc).flatMap((room) => room.sides);
  return inner.every((_, i) => {
    let first = i;
    let last = i;
    const sameLine = (a: number, b: number): boolean => {
      const p = along[(a + count) % count] as Point;
      const q = along[(b + count) % count] as Point;
      return Math.abs(cross(p, q)) < STRAIGHT && p.x * q.x + p.y * q.y > 0;
    };
    while (last - first < count && sameLine(first - 1, first)) first -= 1;
    while (last - first < count && sameLine(last, last + 1)) last += 1;
    const from = inner[(first + count) % count] as Point;
    const to = inner[(last + 1) % count] as Point;
    // Un muro de la pieza se ve por un solo lado: si aparece en dos, los ejes se cruzaron.
    const [side, other] = sides.filter((item) => item.wall_ids.includes(`w${i + 1}`));
    return side && !other && Math.abs(side.length - distance(from, to)) <= SLACK_MM;
  });
}

const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });
const cross = (p: Point, q: Point): number => p.x * q.y - p.y * q.x;
const distance = (p: Point, q: Point): number => Math.hypot(q.x - p.x, q.y - p.y);
const unit = (p: Point, q: Point): Point => {
  const length = distance(p, q) || 1;
  return { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
};

/** Donde se cruzan los ejes de dos muros seguidos. En línea recta no se cruzan: ahí solo se corre. */
function meet(p: Point, u: Point, q: Point, v: Point): Point {
  const turn = cross(u, v);
  if (Math.abs(turn) < STRAIGHT) return q;
  const t = cross({ x: q.x - p.x, y: q.y - p.y }, v) / turn;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
}

/** Un punto bien adentro: el medio del tramo más ancho, mirando la pieza a varias alturas. */
function pointInside(polygon: readonly Point[]): Point | null {
  const ys = polygon.map((p) => p.y);
  const top = Math.min(...ys);
  const height = Math.max(...ys) - top;
  let best: { point: Point; width: number } | null = null;
  for (let step = 1; step < 12; step += 1) {
    const y = top + (height * step) / 12 + 0.137;
    const cuts = polygon
      .flatMap((a, i) => {
        const b = polygon[(i + 1) % polygon.length] as Point;
        return a.y > y === b.y > y ? [] : [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)];
      })
      .sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const [x0 = 0, x1 = 0] = cuts.slice(i, i + 2);
      const point = { x: (x0 + x1) / 2, y };
      if (x1 - x0 > (best?.width ?? 0) && pointInPolygon(point, polygon)) {
        best = { point, width: x1 - x0 };
      }
    }
  }
  return best?.point ?? null;
}
