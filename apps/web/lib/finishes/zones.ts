import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  type FinishAnswer,
  type FinishOp,
  finishesSaid,
  finishOrder,
  insidePolygon,
  type OrderTalk,
  piecesNamed,
  spacesOf,
} from "@arquiagent/scene-core";

interface Point {
  x: number;
  y: number;
}

/** Una parte del piso, como se dice: junto a una pieza, o en el lugar que se tocó. */
export type ZonePlace =
  | { kind: "around"; piece: string; margin: number }
  /** Lo que ocupa la pieza y lo que tiene delante. */
  | { kind: "front"; piece: string; margin: number }
  | { kind: "here"; at: Point; w: number; d: number };

/** Lo que se deja alrededor de un equipo si no se dice cuánto: donde se para quien lo usa. */
export const USUAL_MARGIN_MM = 600;
const USUAL_FRONT_MM = 1000;
export const USUAL_ZONE_MM = 2000;
const LEAST_SIDE_MM = 50;

/** El contorno de la zona, dentro del recinto donde está. null: no hay piso ahí. */
export function zonePolygon(plan: PlanDoc, place: ZonePlace): Point[] | null {
  let center: Point;
  let corners: Point[];
  if (place.kind === "here") {
    center = place.at;
    const [w, d] = [place.w / 2, place.d / 2];
    corners = [
      { x: center.x - w, y: center.y - d },
      { x: center.x + w, y: center.y - d },
      { x: center.x + w, y: center.y + d },
      { x: center.x - w, y: center.y + d },
    ];
  } else {
    const piece = plan.equipment[place.piece];
    if (!piece) return null;
    center = piece.position;
    const { w, d } = piece.footprint;
    const side = place.kind === "around" ? place.margin : 0;
    const angle = (piece.rotation * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    // Con giro 0, el frente de un equipo mira hacia +y.
    const at = (x: number, y: number): Point => ({
      x: center.x + x * cos - y * sin,
      y: center.y + x * sin + y * cos,
    });
    corners = [
      at(-w / 2 - side, -d / 2 - side),
      at(w / 2 + side, -d / 2 - side),
      at(w / 2 + side, d / 2 + place.margin),
      at(-w / 2 - side, d / 2 + place.margin),
    ];
  }
  const room = spacesOf(plan).find((space) => insidePolygon(center, space.inside));
  if (!room) return null;
  const xs = room.inside.map((p) => p.x);
  const ys = room.inside.map((p) => p.y);
  // Se corta con la caja del recinto: así una zona junto a un muro no asoma en el recinto vecino.
  const inside = [
    { axis: "x", limit: Math.min(...xs), sign: 1 },
    { axis: "x", limit: Math.max(...xs), sign: -1 },
    { axis: "y", limit: Math.min(...ys), sign: 1 },
    { axis: "y", limit: Math.max(...ys), sign: -1 },
  ] as const;
  const cut = inside.reduce<Point[]>(
    (polygon, { axis, limit, sign }) =>
      polygon.flatMap((a, i) => {
        const b = polygon[(i + 1) % polygon.length] ?? a;
        const [da, db] = [(a[axis] - limit) * sign, (b[axis] - limit) * sign];
        const out = da >= 0 ? [a] : [];
        if (da >= 0 === db >= 0) return out;
        const t = da / (da - db);
        return [...out, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }];
      }),
    corners,
  );
  const polygon = cut
    .map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }))
    .filter((p, i, all) => {
      const next = all[(i + 1) % all.length] ?? p;
      return p.x !== next.x || p.y !== next.y;
    });
  const wide = (axis: "x" | "y"): number =>
    Math.max(...polygon.map((p) => p[axis])) - Math.min(...polygon.map((p) => p[axis]));
  if (polygon.length < 3 || polygon.length > 8) return null;
  return wide("x") < LEAST_SIDE_MM || wide("y") < LEAST_SIDE_MM ? null : polygon;
}

const NUMBER = String.raw`(\d+(?:[.,]\d+)?|un|medio)`;
const UNIT = String.raw`(metros?|mts?|m|centimetros?|cms?)`;
const MARGIN = new RegExp(
  String.raw`\b(?:a|con|hasta|de|unos)?\s*${NUMBER}\s*${UNIT}\s+(?=alrededor|al\s+rededor)`,
);
const AROUND = /\b(?:alrededor|al\s+rededor|en\s+torno)\s+(?:del?|a|al)\b/;
const FRONT = /\b(?:frente|delante|enfrente)\s+(?:del?|a|al)\b/;
const UNDER = /\b(?:debajo|abajo|bajo)\s+(?:del?\s+)?(?=el\b|la\b|los\b|las\b|[a-z])/;
const HERE = /\b(?:aqui|aca|ahi|esta\s+zona|esta\s+parte|este\s+sector|una\s+zona|un\s+sector)\b/;
const SIZE = new RegExp(
  String.raw`\b(?:zona|sector|area|cuadrado|rectangulo)\s+de\s+${NUMBER}\s*(?:${UNIT}\s*)?(?:x|por)\s*${NUMBER}\s*${UNIT}\b`,
);
const lengthOf = (value: string, unit = "m"): number => {
  const number = value === "un" ? 1 : value === "medio" ? 0.5 : Number(value.replace(",", "."));
  return Math.round(number * (unit.startsWith("c") ? 10 : 1000));
};

/**
 * "Epóxico rojo alrededor de la freidora", "acá una zona de 2 x 3 m de cerámica": una terminación en
 * una parte del piso. undefined: no habla de una parte del piso.
 */
export function zoneOrder(
  phrase: string,
  talk: OrderTalk,
  hit: Point | undefined,
): FinishAnswer | undefined {
  let text = phrase
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .trim();
  const floor = talk.picked?.entity_type === "floor";
  const sized = SIZE.exec(text);
  const beside = [AROUND, FRONT, UNDER].find((shape) => shape.test(text));
  let place: ZonePlace;
  if (beside) {
    const margin = MARGIN.exec(text);
    if (margin) text = text.replace(margin[0], " ");
    const [before = "", after = ""] = text.split(beside);
    // Lo que sigue empieza por el nombre de la pieza: "la freidora, de epóxico rojo".
    const name = /^\s*(?:(?:el|la|los|las|este|esta|ese|esa)\s+)?([a-z]+)/.exec(after);
    const found = piecesNamed(name?.[1] ?? "", talk.plan)?.found ?? [];
    const pieces = found.filter(({ id }) => talk.plan.equipment[id]);
    const [piece, another] =
      pieces.length > 1 && talk.picked
        ? pieces.filter(({ id }) => id === talk.picked?.entity_id)
        : pieces;
    // "El muro frente a la puerta": eso dice cuál muro.
    if (/\b(?:muros?|pared(?:es)?|cielo)\b/.test(before)) return undefined;
    if (!name || !piece || another) return undefined;
    const kind = beside === FRONT ? "front" : "around";
    const usual = beside === UNDER ? 0 : kind === "front" ? USUAL_FRONT_MM : USUAL_MARGIN_MM;
    place = {
      kind,
      piece: piece.id,
      margin: margin?.[1] ? lengthOf(margin[1], margin[2]) : usual,
    };
    text = `${before} ${after.slice(name[0].length)}`;
  } else if (hit && floor && sized) {
    const [, w = "", unitW, d = "", unitD] = sized;
    place = { kind: "here", at: hit, w: lengthOf(w, unitW ?? unitD), d: lengthOf(d, unitD) };
    text = text.replace(sized[0], " ").replace(HERE, " ");
  } else return undefined;

  const { picked: _picked, last: _last, ...rest } = talk;
  void _picked;
  void _last;
  const said = /\bpisos?\b/.test(text) ? text : `el piso ${text}`;
  const answer = finishOrder(said, { ...rest, space: "*" });
  if (!answer || (answer.kind === "ops" && answer.ops.length === 0)) return answer;
  const polygon = zonePolygon(talk.plan, place);
  if (polygon === null) {
    return {
      kind: "question",
      text: "Ahí no hay piso. ¿Me muestra dónde? Toque el piso.",
      options: [],
    };
  }
  const zoned = (ops: readonly FinishOp[]): FinishOp[] =>
    ops.flatMap((op): FinishOp[] =>
      op.op === "finish.set" ? [{ op: "zone.add", polygon, finish: op.finish }] : [],
    );
  switch (answer.kind) {
    case "ops": {
      const ops = zoned(answer.ops);
      return ops.length === 0
        ? undefined
        : { kind: "ops", ops, said: finishesSaid(talk.plan, ops) ?? answer.said };
    }
    case "question":
      return {
        ...answer,
        options: answer.options.map(({ label, ops }) => ({ label, ops: zoned(ops) })),
      };
    case "partial": {
      if (!answer.best) return answer;
      const ops = zoned(answer.best.ops);
      return {
        ...answer,
        best: { label: finishesSaid(talk.plan, ops) ?? answer.best.label, ops },
      };
    }
  }
}
