import { LIMITS } from "@arquiagent/ops-schema";
import { emptyPlan, type Fact, type PlanDoc, readPlan } from "@arquiagent/plan-contract";
import {
  BLOCKING_CODES,
  type Doc,
  interiorRooms,
  pointInPolygon,
  validate,
} from "@arquiagent/plan-core";
import type { MeasuredV2 } from "@arquiagent/scan-contract";

import type { AnyResult } from "./result.ts";
import {
  capital,
  equipmentName,
  type Installation,
  installationName,
  measureText,
} from "./words.ts";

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
      /** Lo que sí pasó, pero conviene mirar, en palabras. */
      check: string[];
    }
  | { ok: false; message: string };

interface Point {
  x: number;
  y: number;
}

const DEFAULT_THICKNESS_MM = 150;
/** Error típico de cada instrumento. */
const ERROR_MM = { laser: 2, huincha: 5 } as const;
/** Error más grande que guarda un plano (`Fact.error_mm`). */
const MAX_ERROR_MM = 1000;
const MAX_LISTED = 12;
/** Buscarle lugar a cada nombre crece muy rápido: 30 equipos ya toman cerca de un segundo. */
export const MAX_NAMED = 25;
/** Más que esto entre lo anotado y lo dibujado, y la medida no se da por comprobada. */
const AGREE_MM = 10;
/** Holgura del control: el plano tiene que devolver las medidas interiores de Levanta. */
const SLACK_MM = 1;
const STRAIGHT = 1e-3;

const TYPES = { puerta: "door", ventana: "window", paso: "pass" } as const;
const NAMES = { puerta: "La puerta", ventana: "La ventana", paso: "El paso" } as const;

const NOT_YET =
  "No pude pasar esta pieza sin cambiar sus medidas. Dibújela como plano nuevo con las medidas de esta página.";

export function planFromSurvey(result: AnyResult, name: string, versionId: string): SurveyPlan {
  const ref = `levanta:${versionId}`;
  const doc: PlanDoc = emptyPlan();
  const left: string[] = [];
  const assumed = (error?: number): Fact => ({
    source: "survey",
    sure: "assumed",
    // Un error más grande que el que acepta el plano no se achica: queda sin número.
    ...(error !== undefined && error <= MAX_ERROR_MM ? { error_mm: error } : {}),
    ref,
  });
  const measured = (value: MeasuredV2, agrees = true): Fact =>
    value.con && agrees
      ? { source: "survey", sure: "verified", error_mm: ERROR_MM[value.con], ref }
      : assumed(value.estimada?.error_mm);
  /** Donde termina una ventana: el antepecho más el alto, con el error de los dos. */
  const headOf = (sill: MeasuredV2, height: MeasuredV2): Fact => {
    if (!sill.estimada && !height.estimada) return measured(height.con ? sill : height);
    const [a, b] = [errorOf(sill), errorOf(height)];
    return assumed(a === undefined || b === undefined ? undefined : a + b);
  };

  const inner = result.puntos.map(([x, y]): Point => ({ x, y: y === 0 ? 0 : -y }));
  const count = inner.length;
  const at = (list: readonly Point[], i: number): Point => list[(i + count) % count] as Point;
  const along = inner.map((a, i) => unit(a, at(inner, i + 1)));
  const { thicknessMm: thickness, known } = thicknessOf(result);
  if (result.espesor && !known) left.push("El espesor de los muros es imposible: puse 15 cm.");
  // Un tabique o pilar que entra se dibuja por sus dos caras. Con el espesor de los demás muros se
  // cruzarían; con medio frente cada una, se juntan justo al medio y queda del ancho medido.
  const thin = new Map<number, { half: number; front: MeasuredV2 }>();
  inner.forEach((corner, i) => {
    const [before, front, after] = [at(along, i - 1), at(along, i), at(along, i + 1)];
    const enters = cross(before, front) < -STRAIGHT && cross(front, after) < -STRAIGHT;
    const back = before.x * after.x + before.y * after.y < -1 + STRAIGHT;
    const width = distance(corner, at(inner, i + 1));
    if (!enters || !back || width >= thickness * 2 || width / 2 < LIMITS.wallThicknessMm.min)
      return;
    const measure = result.muros[i] as MeasuredV2;
    for (const wall of [i - 1, i, i + 1]) {
      thin.set((wall + count) % count, { half: width / 2, front: measure });
    }
  });
  const thicknessAt = (i: number): number => thin.get((i + count) % count)?.half ?? thickness;
  // El recinto queda a la derecha de cada muro: hacia afuera es a la izquierda.
  const out = (i: number): Point => {
    const { x, y } = at(along, i);
    const half = thicknessAt(i) / 2;
    return { x: y * half, y: -x * half };
  };
  const axis = inner.map((corner, i) =>
    meet(add(corner, out(i - 1)), at(along, i - 1), add(corner, out(i)), at(along, i)),
  );

  inner.forEach((corner, i) => {
    const id = `w${i + 1}`;
    doc.walls[id] = {
      id,
      a: at(axis, i),
      b: at(axis, i + 1),
      thickness: thicknessAt(i),
      kind: "existing",
    };
    const wall = result.muros[i] as MeasuredV2;
    const agrees = Math.abs(wall.mm - distance(corner, at(inner, i + 1))) <= AGREE_MM;
    doc.facts[`${id}.length`] = measured(wall, agrees);
    // El de un tabique sale de su frente, que sí es una medida de la pieza: cada cara lleva la mitad.
    const estimated = thin.get(i)?.front.estimada;
    if (estimated) doc.facts[`${id}.thickness`] = assumed(estimated.error_mm / 2);
    if (!thin.has(i)) {
      doc.facts[`${id}.thickness`] =
        result.espesor && known
          ? measured(result.espesor)
          : { source: "default", sure: "assumed", ref };
    }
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
    const hasSill = vano.tipo === "ventana" || antepecho.estimada !== undefined;
    if (hasSill) doc.facts[`${id}.sill`] = measured(antepecho);
    doc.facts[`${id}.head`] = hasSill ? headOf(antepecho, alto) : measured(alto);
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

  const check: string[] = [];
  const { equipos = [], instalaciones = [] } = result;
  if (equipos.length > MAX_NAMED) {
    check.push("Son muchos equipos: el dibujo va sin sus nombres. Están en la lista de medidas.");
  }
  equipos.forEach((item, index) => {
    const id = `e${index + 1}`;
    const label = equipmentName(item);
    const { ancho, fondo, alto, base } = item;
    const { equipmentSideMm: side, heightMm: height, baseZMm: floor } = LIMITS;
    if (![ancho, fondo].every(({ mm }) => within(mm, side)) || !within(base.mm, floor)) {
      return left.push(`${capital(label)}: su tamaño es imposible y quedó fuera del plano.`);
    }
    const position = { x: item.x, y: item.y === 0 ? 0 : -item.y };
    if (!pointInPolygon(position, inner)) {
      return left.push(`${capital(label)}: está fuera de los muros y quedó fuera del plano.`);
    }
    const tall = within(alto.mm, height);
    if (!tall) left.push(`${capital(label)}: su alto es imposible y quedó sin alto.`);
    const product = item.confirmado ? item.producto : undefined;
    doc.equipment[id] = {
      id,
      label,
      ...(product === undefined ? {} : { catalog_id: product }),
      provisional: product === undefined,
      position,
      // Los dos parten mirando hacia abajo; Levanta gira contra el reloj y el plano, a favor.
      rotation: item.giro === 0 ? 0 : -item.giro,
      footprint: { w: ancho.mm, d: fondo.mm },
      ...(tall ? { height: alto.mm } : {}),
      base_z: base.mm,
      state: "existing",
    };
    doc.facts[`${id}.footprint.w`] = measured(ancho);
    doc.facts[`${id}.footprint.d`] = measured(fondo);
    if (tall) doc.facts[`${id}.height`] = measured(alto);
    doc.facts[`${id}.base_z`] = measured(base);
    // Lo reconoció la IA: aunque sus medidas sean buenas, qué es sigue siendo un supuesto.
    if (!item.confirmado) doc.facts[`${id}.label`] = assumed();
  });
  const doubtful = equipos.filter(
    ({ confirmado }, index) => !confirmado && doc.equipment[`e${index + 1}`],
  );
  if (doubtful.length > 0) {
    const names = listed(doubtful.map(equipmentName));
    check.push(`Nadie ha confirmado estos equipos y pasan al plano como supuestos: ${names}.`);
  }
  left.push(...instalaciones.map(installationOut));

  // Un vano que choca con otro o con el cielo se saca, y se dice. El resto de la pieza sirve igual.
  // Un equipo que choca se queda donde se midió: suele ser el error de la cámara.
  const clashes = { wall: [] as string[], ceiling: [] as string[], overlap: [] as string[] };
  for (const { code, ids } of validate(doc as Doc)) {
    if (!BLOCKING_CODES.has(code)) continue;
    const names = ids.flatMap((item) => doc.equipment[item]?.label ?? []);
    if (code === "EQUIPMENT_WALL_CLASH") {
      const wall = ids.find((item) => Object.hasOwn(doc.walls, item));
      clashes.wall.push(`${names.join("")} (muro ${wall?.slice(1)})`);
    } else if (code === "EQUIPMENT_ABOVE_CEILING") clashes.ceiling.push(...names);
    else if (code === "EQUIPMENT_OVERLAP") clashes.overlap.push(names.join(" y "));
    const id = [...ids].reverse().find((item) => Object.hasOwn(doc.openings, item));
    if (id === undefined) continue;
    const vano = result.vanos[Number(id.slice(1)) - 1];
    delete doc.openings[id];
    for (const field of ["offset", "width", "sill", "head"]) delete doc.facts[`${id}.${field}`];
    if (vano) left.push(code === "OPENING_OUT_OF_WALL" ? byCorner(vano) : leftOut(vano));
  }

  for (const [what, names] of [
    ["Se meten en un muro", clashes.wall],
    ["Pasan el cielo", clashes.ceiling],
    ["Ocupan el mismo lugar", clashes.overlap],
  ] as const) {
    if (names.length > 0) check.push(`${what}: ${listed(names)}. Revíselo en el plano.`);
  }

  return readPlan(doc).ok && keepsMeasures(doc as Doc, inner, along)
    ? { ok: true, doc: doc as Doc, left, check }
    : { ok: false, message: NOT_YET };
}

const errorOf = ({ con, estimada }: MeasuredV2): number | undefined =>
  con ? ERROR_MM[con] : estimada?.error_mm;

/** Los primeros, y cuántos más hay. */
const listed = (names: readonly string[]): string =>
  names.length > MAX_LISTED
    ? `${names.slice(0, MAX_LISTED).join(", ")} y ${names.length - MAX_LISTED} más`
    : names.join(", ");

const within = (mm: number, { min, max }: { min: number; max: number }): boolean =>
  mm >= min && mm <= max;

const installationOut = (item: Installation): string =>
  `El plano todavía no dibuja instalaciones. ${installationName(item)}, a ${measureText(item.altura)} del piso${item.confirmado ? "" : ", sin confirmar"}${item.nota ? `: ${item.nota}` : ""}.`;

function thicknessOf({ espesor }: AnyResult): { thicknessMm: number; known: boolean } {
  const { min, max } = LIMITS.wallThicknessMm;
  const known = espesor !== null && espesor.mm >= min && espesor.mm <= max;
  return { thicknessMm: known ? espesor.mm : DEFAULT_THICKNESS_MM, known };
}

const leftOut = (vano: AnyResult["vanos"][number]): string =>
  `${NAMES[vano.tipo]} del muro ${vano.muro + 1} no calza con sus medidas: agréguela en el plano.`;

/** Junto a una esquina que entra, el eje del muro es más corto que su cara y el vano no cabe en él. */
const byCorner = (vano: AnyResult["vanos"][number]): string =>
  `${NAMES[vano.tipo]} del muro ${vano.muro + 1} está casi pegada a una esquina que entra y no la pude poner: agréguela en el plano.`;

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
