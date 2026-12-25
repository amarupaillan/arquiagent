import { reachPx } from "../reach";
import type { Command, Target } from "./contract";
import {
  add,
  along,
  boxPolygon,
  centroid,
  clipConvex,
  convexHull,
  cross,
  crossing,
  direction,
  dist,
  dot,
  lineAngle,
  lineCrossing,
  polygonArea,
  type Pt,
  scale,
  sharedArea,
  signedDistance,
  sub,
  unit,
} from "./geometry";
import { enclosed } from "./lasso";
import {
  type Arrow,
  arrowOf,
  boxOf,
  circleCenter,
  grade,
  type Line,
  lineOf,
  type Loop,
  type Shape,
  shapeOf,
  sweep,
} from "./shapes";
import { boundsGap, boundsOf, groupStrokes, pathLength, simplify, type Stroke } from "./strokes";
import {
  CLEAR_LEAD,
  covered,
  distanceTo,
  type InkDoc,
  type InkTarget,
  type InkWall,
  type Scene,
  sceneOf,
  underMark,
} from "./targets";

/**
 * Lee marcas de lápiz sobre el plano sin llamar a la IA. Regla que manda sobre todas: una orden
 * equivocada es mucho peor que una pregunta. Lo que no está claro se pregunta, y lo que no se
 * entiende sale como `unknown` para que lo lea la IA.
 */
export interface AskOption {
  label: string;
  /** Sin orden: la respuesta es que no era eso, o falta escribir algo. */
  command?: Command;
}

export type Reading =
  | { kind: "command"; command: Command; confidence: number; targets: string[] }
  | { kind: "select"; ids: string[] }
  | {
      kind: "ask";
      text: string;
      options: AskOption[];
      /** Rectángulo dibujado: con el nombre que responda se arma `placeCommand`. */
      place?: Place;
    }
  | { kind: "unknown"; nearby: string[] };

export interface Place {
  position: Pt;
  footprint: { w: number; d: number };
  rotation: 0;
}

export interface InkReading {
  result: Reading;
  strokes: Stroke[];
}

export interface RecogniseOptions {
  /** Zoom: cuántos px de pantalla mide un milímetro del plano (`pxPerMm` de la matriz del SVG). */
  pxPerMm: number;
  /** Pausa que separa dos marcas; sin dato, `GROUP_GAP_MS`. */
  gapMs?: number;
}

/** Menos que esto es un toque o el lápiz que se apoyó, no una marca. */
const DOT_PX = 8;

/** Desde aquí se hace sin preguntar. */
export const SURE = 0.6;
/** Entre esto y `SURE` se pregunta; más abajo no se entiende. */
export const MAYBE = 0.3;

export const NEW_WALL_MM = 100;
const MIN_WALL_MM = 300;
const DEFAULT_OPENING_MM = 900;
const MIN_OPENING_MM = 500;

const cm = (mm: number): number => Math.round(mm / 10) * 10;
/** Sin -0 ni colas de coma flotante. */
const clean = (p: Pt): { x: number; y: number } => ({
  x: Math.round(p.x * 10) / 10 + 0,
  y: Math.round(p.y * 10) / 10 + 0,
});

/**
 * Una flecha casi horizontal o casi vertical se dibujó para correr derecho. Un desvío de más de 4°, o
 * que se nota en la pantalla, es a propósito.
 */
const STRAIGHT = Math.tan((4 * Math.PI) / 180);
const STRAIGHT_PX = 14;
const straightened = ({ x, y }: Pt): Pt => {
  const small = (off: number, along: number): boolean =>
    Math.abs(off) <= Math.min(STRAIGHT_PX, Math.abs(along) * STRAIGHT);
  return { x: small(x, y) ? 0 : x, y: small(y, x) ? 0 : y };
};

export const placeCommand = (place: Place, label: string): Command => ({
  verb: "raw",
  ops: [
    {
      op: "equipment.place",
      label,
      position: { ...place.position },
      rotation: place.rotation,
      footprint: { ...place.footprint },
    },
  ],
});

interface Context {
  scene: Scene;
  shapes: Shape[];
  px: number;
  unknown: Reading;
}

/** Lee una sola marca: uno o varios trazos que van juntos (ver `groupStrokes`). */
export function recognise(
  strokes: readonly Stroke[],
  doc: InkDoc,
  options: RecogniseOptions,
): Reading {
  const scene = sceneOf(doc, options.pxPerMm);
  const shapes = strokes.map((stroke) => shapeOf(stroke, options.pxPerMm));
  const context: Context = {
    scene,
    shapes,
    px: options.pxPerMm,
    unknown: { kind: "unknown", nearby: nearbyIds(scene, shapes) },
  };
  if (shapes.length === 0) return context.unknown;
  if (shapes.every((shape) => shape.size < DOT_PX)) return readDot(context);
  return (
    readCross(context) ??
    readTicks(context) ??
    readBox(context) ??
    readScribble(context) ??
    readArrow(context) ??
    readLoop(context) ??
    readLine(context) ??
    context.unknown
  );
}

/** Lee todo lo dibujado desde la última pausa: una lectura por marca, en el orden en que se hizo. */
export function readInk(
  strokes: readonly Stroke[],
  doc: InkDoc,
  options: RecogniseOptions,
): InkReading[] {
  const groups = joinTicks(groupStrokes(strokes, options), doc, options);
  const readings = groups.map((group) => ({
    strokes: group,
    result: recognise(group, doc, options),
  }));
  // Un punto en lo vacío no es nada: no se le pregunta a nadie por él.
  const marks = readings.filter((r) => r.result.kind !== "unknown" || isInk(r, options));
  return joinSelections(holdAnnotated(marks, doc, options));
}

/** Rodeó una cosa y después otra, sin pausa: las eligió todas. */
function joinSelections(readings: InkReading[]): InkReading[] {
  const chosen = readings.filter((r) => r.result.kind === "select");
  if (chosen.length < 2) return readings;
  const ids = chosen.flatMap((r) => (r.result.kind === "select" ? r.result.ids : []));
  return [
    ...readings.filter((r) => r.result.kind !== "select"),
    {
      strokes: chosen.flatMap((r) => r.strokes),
      result: { kind: "select", ids: [...new Set(ids)] },
    },
  ];
}

// ---------- Marcas de varios trazos ----------

/** De cerca, las dos rayas de una puerta quedan lejos en la pantalla: se juntan por el muro que cruzan. */
function joinTicks(groups: Stroke[][], doc: InkDoc, options: RecogniseOptions): Stroke[][] {
  const scene = sceneOf(doc, options.pxPerMm);
  const result: Stroke[][] = [];
  for (const group of groups) {
    const before = result.at(-1);
    if (before?.length === 1 && group.length === 1) {
      const pair = [...before, ...group];
      const lines = pair.map((stroke) => shapeOf(stroke, options.pxPerMm).line);
      if (tickPair(scene, lines)) {
        result[result.length - 1] = pair;
        continue;
      }
    }
    result.push(group);
  }
  return result;
}

/**
 * Una flecha con "20 cm" escrito al lado no es la flecha sola. Dos órdenes claras seguidas
 * se hacen las dos; pero si junto a una marca hay algo que no es una orden, todo va junto a la IA y
 * no se hace nada todavía.
 */
function holdAnnotated(
  readings: InkReading[],
  doc: InkDoc,
  options: RecogniseOptions,
): InkReading[] {
  const reach = 150 / options.pxPerMm;
  const ink = readings.filter((r) => isInk(r, options));
  const together = new Set<InkReading>();
  for (const one of ink) {
    for (const other of ink) {
      const { kind } = one.result;
      if (one === other || (kind === other.result.kind && ["command", "select"].includes(kind))) {
        continue;
      }
      if (boundsGap(boundsOf(one.strokes), boundsOf(other.strokes)) > reach) continue;
      together.add(one).add(other);
    }
  }
  if (together.size === 0) return readings;
  const order = readings.flatMap((r) => (together.has(r) ? r.strokes : []));
  const scene = sceneOf(doc, options.pxPerMm);
  const nearby = nearbyIds(
    scene,
    order.map((stroke) => shapeOf(stroke, options.pxPerMm)),
  );
  return [
    ...readings.filter((r) => !together.has(r)),
    { strokes: order, result: { kind: "unknown", nearby } },
  ];
}

const isInk = (reading: InkReading, options: RecogniseOptions): boolean =>
  reading.strokes.some((stroke) => shapeOf(stroke, options.pxPerMm).size >= DOT_PX);

function nearbyIds(scene: Scene, shapes: readonly Shape[]): string[] {
  const points = shapes.flatMap((shape) => simplify(shape.path, 4));
  if (points.length === 0) return [];
  return scene.targets
    .map((target) => ({
      id: target.id,
      gap: Math.min(...points.map((p) => Math.max(0, distanceTo(p, target)))),
    }))
    .filter((item) => item.gap <= 45)
    .sort((p, q) => p.gap - q.gap)
    .slice(0, 12)
    .map((item) => item.id);
}

// ---------- Sacar ----------

function readCross(context: Context): Reading | null {
  const bars = crossBars(context.shapes);
  if (!bars) return null;
  const [p, q] = bars;
  const hit = crossing(p.a, p.b, q.a, q.b);
  if (!hit) return null;
  const angle = lineAngle(sub(p.b, p.a), sub(q.b, q.a));
  // Una cruz recta (+) es otra cosa: puede ser un eje, un centro o un "más".
  const straightCross = [p, q].every((bar) => {
    const lean = lineAngle(sub(bar.b, bar.a), { x: 1, y: 0 });
    return Math.min(lean, 90 - lean) < 13;
  });
  if (straightCross && angle > 60) return context.unknown;
  const balance = Math.min(p.length, q.length) / Math.max(p.length, q.length);
  const quality =
    Math.min(
      grade(angle, 18, 32),
      grade(Math.min(hit.s, 1 - hit.s, hit.t, 1 - hit.t), 0.08, 0.24),
      grade(balance, 0.3, 0.55),
      grade(Math.min(p.length, q.length), 14, 24),
    ) *
    (0.6 + 0.4 * Math.min(p.straight, q.straight));
  return removal(context, hit.at, convexHull([p.a, p.b, q.a, q.b]), quality);
}

/** Las dos barras de una cruz, en dos trazos o en uno sin levantar el lápiz. */
function crossBars(shapes: readonly Shape[]): [Line, Line] | null {
  const [first, second] = shapes;
  if (shapes.length === 2 && first?.line && second?.line) {
    const hit = crossing(first.line.a, first.line.b, second.line.a, second.line.b);
    const middle = (t: number): boolean => t > 0.12 && t < 0.88;
    return hit && middle(hit.s) && middle(hit.t) ? [first.line, second.line] : null;
  }
  if (shapes.length !== 1 || !first || first.path.length < 12) return null;
  const corners = simplify(first.path, Math.max(9, first.size * 0.13));
  if (corners.length !== 4) return null;
  const at = corners.map((p) => first.path.indexOf(p));
  const one = lineOf(first.path.slice(at[0], (at[1] ?? 0) + 1));
  const other = lineOf(first.path.slice(at[2], (at[3] ?? 0) + 1));
  if (!one || !other) return null;
  const hit = crossing(one.a, one.b, other.a, other.b);
  const middle = (t: number): boolean => t > 0.22 && t < 0.78;
  return hit && middle(hit.s) && middle(hit.t) ? [one, other] : null;
}

function readScribble(context: Context): Reading | null {
  const [shape] = context.shapes;
  if (context.shapes.length !== 1 || !shape?.scribble) return null;
  const { hull } = shape;
  const best = underMark(context.scene, centroid(shape.path), hull)[0];
  if (!best) return context.unknown;
  // Un garabato chico sobre una pieza grande puede ser letra: tachar es taparla.
  const fill = best.target.wall
    ? grade(Math.abs(polygonArea(hull)) / Math.max(1, best.target.wall.thickness ** 2), 0.5, 1.2)
    : grade(covered(best.target, hull), 0.25, 0.5);
  return removal(context, centroid(shape.path), hull, fill * grade(shape.scribble.passes, 3, 5));
}

function removal(context: Context, center: Pt, hull: readonly Pt[], quality: number): Reading {
  const found = underMark(context.scene, center, hull);
  const best = found[0];
  if (!best || quality < MAYBE || best.score < MAYBE) return context.unknown;
  const rivals = found.filter((item) => item.score > best.score - CLEAR_LEAD);
  // Tapa enteras a varias piezas: aunque el centro caiga en una, puede ser por todas.
  const whole = context.scene.targets.filter(
    (target) =>
      target.kind !== "wall" &&
      target.kind !== "soffit" &&
      target.id !== best.target.id &&
      covered(target, hull) > 0.75,
  );
  const several = [
    ...new Set([...rivals.map((item) => item.target), ...(best.target.wall ? [] : whole)]),
  ];
  if (several.length > 1) {
    return {
      kind: "ask",
      text: "¿Qué quiere sacar?",
      options: several.slice(0, 4).map((target) => ({
        label: target.name,
        command: removeCommand(target),
      })),
    };
  }
  const { target } = best;
  if (target.state === "demolish" && (target.wall || target.kind === "element")) {
    return {
      kind: "ask",
      text: `Eso ya está marcado para botar (${target.name}). ¿Qué hago?`,
      options: [
        {
          label: "Dejarlo como estaba",
          command: { verb: "set_state", id: target.id, state: "existing" },
        },
        { label: "Sacarlo del plano", command: { verb: "delete", id: target.id } },
      ],
    };
  }
  return decide(
    context,
    removeCommand(target),
    Math.min(quality, best.score),
    [target.id],
    `¿Quiere sacar esto (${target.name})?`,
  );
}

/** Lo construido que ya existe se marca para demoler; lo demás se saca del plano. */
function removeCommand(target: InkTarget): Command {
  const built = target.wall !== undefined || target.kind === "element";
  return built && target.state !== "new"
    ? { verb: "set_state", id: target.id, state: "demolish" }
    : { verb: "delete", id: target.id };
}

function decide(
  context: Context,
  command: Command,
  confidence: number,
  targets: string[],
  question: string,
): Reading {
  if (confidence >= SURE) {
    return { kind: "command", command, confidence: Math.round(confidence * 100) / 100, targets };
  }
  if (confidence < MAYBE) return context.unknown;
  return {
    kind: "ask",
    text: question,
    options: [{ label: "Sí", command }, { label: "No, era otra cosa" }],
  };
}

// ---------- Elegir ----------

function readLoop(context: Context): Reading | null {
  const loops = context.shapes.map((shape) => shape.loop);
  if (loops.length === 0 || loops.some((loop) => loop === null)) return null;
  // Dos lazos que se tocan son dos cosas elegidas. Si a uno no se le entiende qué rodea, a ninguno.
  const found = loops.map((loop) => loopIds(context, (loop as Loop).polygon));
  if (found.some((ids) => ids.length === 0)) return null;
  return { kind: "select", ids: [...new Set(found.flat())] };
}

function loopIds(context: Context, polygon: readonly Pt[]): string[] {
  const region = convexHull([...polygon]);
  const middle = centroid(region);
  const { targets } = context.scene;
  // Con lo que el lazo rodea de verdad: un lazo en L no elige lo que dejó afuera.
  const around = targets.filter(
    (target) => enclosed(target.shapes[0] ?? [], polygon) >= (target.wall ? 0.85 : 0.6),
  );
  // Al rodear una pieza pegada al muro se pasa a llevar su ventana: mandan las piezas, después los
  // vanos, y al final la cenefa y los muros.
  const layers: InkTarget["kind"][][] = [["equipment", "element"], ["opening"], ["soffit", "wall"]];
  const ids =
    layers
      .map((kinds) => around.filter((target) => kinds.includes(target.kind)))
      .find((list) => list.length > 0)
      ?.map((target) => target.id) ?? [];
  if (ids.length > 0) return ids;
  // Un círculo chico sobre una pieza grande también la elige; en un número o una letra, no.
  const under = targets.filter(
    (target) =>
      !target.wall &&
      target.kind !== "soffit" &&
      distanceTo(middle, target) < 0 &&
      covered(target, region) >= 0.15,
  );
  return under.map((target) => target.id);
}

/** El punto de una marca que es solo un toque, en mm. null: es un trazo. */
export function dotAt(strokes: readonly Stroke[], pxPerMm: number): Pt | null {
  if (strokes.some((stroke) => shapeOf(stroke, pxPerMm).size >= DOT_PX)) return null;
  const at = strokes.at(-1)?.points[0];
  return at ? { x: at.x, y: at.y } : null;
}

/** Dos distancias que difieren menos que esto, en px, son la misma: un vano y su muro. */
const SAME_PX = 0.5;

/**
 * Tocar con el lápiz elige como el mouse y el dedo: lo que está bajo la punta y, si no hay nada, lo
 * más cercano dentro del mismo margen. Una pieza gana al muro, y el muro a la hoja abierta de una
 * puerta.
 */
function readDot(context: Context): Reading {
  const at = context.shapes.at(-1)?.path[0];
  if (!at) return context.unknown;
  const tappable = context.scene.targets
    .filter((target) => target.kind !== "soffit")
    .map((target) => {
      // De una puerta, lo que se toca es el vano: la hoja abierta vale solo si no hay nada más.
      const shapes = target.kind === "opening" ? target.shapes.slice(0, 1) : target.shapes;
      return { target, shapes, away: distanceTo(at, { ...target, shapes }) };
    });
  const select = (found: ReadonlyArray<{ target: InkTarget }>): Reading => ({
    kind: "select",
    ids: found.map(({ target }) => target.id),
  });

  const under = tappable.filter(({ away }) => away < 0);
  const pieces = under.filter(({ target }) => !target.wall);
  if (pieces.length > 0) return select(pieces);
  if (under.length > 0) return select(under.slice(0, 1));
  const leaf = tappable.filter(
    ({ target }) => target.kind === "opening" && distanceTo(at, target) < 0,
  );
  if (leaf.length > 0) return select(leaf);

  const area = ({ shapes }: { shapes: InkTarget["shapes"] }): number =>
    shapes.reduce((sum, shape) => sum + Math.abs(polygonArea(shape)), 0);
  // La escena ya está en px de pantalla.
  const near = tappable
    .filter(({ shapes, away }) => away <= reachOfShapes(shapes))
    .sort((a, b) => (Math.abs(a.away - b.away) > SAME_PX ? a.away - b.away : area(a) - area(b)));
  return near.length > 0 ? select(near.slice(0, 1)) : context.unknown;
}

/** El margen de una pieza cuyas figuras ya están en px de pantalla. */
function reachOfShapes(shapes: InkTarget["shapes"]): number {
  const points = shapes.flat();
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const box = {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
  };
  const area = shapes.reduce((sum, shape) => sum + Math.abs(polygonArea(shape)), 0);
  return reachPx(box, area, 1);
}

// ---------- Mover y girar ----------

function readArrow(context: Context): Reading | null {
  const arrow = arrowOf(context.shapes);
  if (!arrow) return null;
  const turn = sweep(arrow.shaft);
  const chord = dist(arrow.tail, arrow.tip);
  // Una flecha corta y temblorosa parece curva; una curva de verdad vuelve hacia donde partió.
  const curved = Math.abs(turn) > 95 && chord < pathLength(arrow.shaft) * 0.86;
  if (curved) return readTurn(context, arrow, turn);
  const bow =
    Math.max(
      ...arrow.shaft.map((p) =>
        Math.abs(cross(unit(sub(arrow.tip, arrow.tail)), sub(p, arrow.tail))),
      ),
    ) / Math.max(1, chord);
  const quality = Math.min(grade(arrow.head, 0.1, 0.5), 1 - grade(bow, 0.28, 0.42));
  return readMove(context, arrow.tail, arrow.tip, quality, 7);
}

function readTurn(context: Context, arrow: Arrow, turn: number): Reading {
  const middle = circleCenter(arrow.shaft);
  if (!middle) return context.unknown;
  const radii = arrow.shaft.map((p) => dist(p, middle));
  const radius = radii.reduce((sum, r) => sum + r, 0) / radii.length;
  const uneven = Math.max(...radii.map((r) => Math.abs(r - radius))) / Math.max(1, radius);
  const pieces = context.scene.targets.filter(
    (target) =>
      target.kind === "equipment" &&
      dist(target.center, middle) < radius * 0.75 &&
      // La flecha va alrededor de la pieza, o encima, pero de un tamaño parecido.
      radius < Math.max(...(target.shapes[0] ?? []).map((p) => dist(p, target.center))) * 2.2,
  );
  const by = turn > 0 ? 90 : -90;
  const command = (id: string): Command => ({ verb: "rotate", id, by_deg: by });
  if (pieces.length > 1) {
    return {
      kind: "ask",
      text: "¿Qué quiere girar?",
      options: pieces.slice(0, 4).map((piece) => ({
        label: piece.name,
        command: command(piece.id),
      })),
    };
  }
  const [piece] = pieces;
  if (!piece) return context.unknown;
  const quality = Math.min(
    grade(arrow.head, 0.1, 0.5),
    grade(Math.abs(turn), 95, 130),
    1 - grade(Math.abs(turn), 330, 400),
    1 - grade(uneven, 0.4, 0.75),
  );
  return decide(
    context,
    command(piece.id),
    quality,
    [piece.id],
    `¿Lo giro un cuarto de vuelta (${piece.name})?`,
  );
}

const movable = (target: InkTarget): boolean =>
  target.kind === "equipment" || (target.kind === "element" && target.shapes.length === 1);

function readMove(context: Context, from: Pt, to: Pt, quality: number, reach: number): Reading {
  if (quality < MAYBE || dist(from, to) < 24) return context.unknown;
  const near = context.scene.targets
    .filter(movable)
    .map((target) => ({ target, off: distanceTo(from, target) }))
    .filter((item) => item.off <= reach)
    .sort((p, q) => p.off - q.off);
  // Si parte dentro de una, las que están justo al lado no cuentan.
  const within = near.filter((item) => item.off <= -4);
  const pieces = (within.length > 0 ? within : near).map((item) => item.target);
  if (pieces.length === 0) return context.unknown;
  if (pieces.length > 1) {
    return {
      kind: "ask",
      text: "¿Qué quiere mover?",
      options: pieces.slice(0, 4).map((piece) => ({
        label: piece.name,
        command: destination(context, piece, from, to).command,
      })),
    };
  }
  const piece = pieces[0] as InkTarget;
  const goal = destination(context, piece, from, to);
  const other = context.scene.targets.find(
    (target) => movable(target) && target !== piece && distanceTo(to, target) < 4,
  );
  if (other) {
    return {
      kind: "ask",
      text: `¿Dónde lo dejo (${piece.name})?`,
      options: [
        {
          label: `Al lado de ${other.name}`,
          command: { verb: "snap_to", id: piece.id, target: { kind: "piece", id: other.id } },
        },
        { label: "Justo donde llega la flecha", command: goal.command },
      ],
    };
  }
  if (goal.options && quality >= MAYBE) {
    return { kind: "ask", text: `¿Dónde lo dejo (${piece.name})?`, options: goal.options };
  }
  return decide(
    context,
    goal.command,
    quality * goal.sure,
    [piece.id, ...goal.walls],
    `¿Quiere mover esto hasta ahí (${piece.name})?`,
  );
}

interface Goal {
  command: Command;
  sure: number;
  walls: string[];
  /** Dos destinos igual de posibles: se pregunta cuál. */
  options?: AskOption[];
}

const WALL_REACH_PX = 18;
/** Un poco antes del muro: puede que la quisiera pegada. Se pregunta. */
const WALL_ASK_PX = 28;
const CORNER_REACH_PX = 24;
/** Entre esto y lo anterior la esquina también es posible: se pregunta. */
const CORNER_DOUBT_PX = 44;

/**
 * Dónde termina la flecha: un muro, una esquina o un punto. El punto es el centro de la pieza
 * corrido lo mismo que la flecha: da igual si parte del centro o de un borde.
 */
function destination(context: Context, piece: InkTarget, from: Pt, to: Pt): Goal {
  const { scene, px } = context;
  const snap = (target: Target, walls: string[], sure = 1): Goal => ({
    command: { verb: "snap_to", id: piece.id, target },
    sure,
    walls,
  });
  const way = unit(sub(to, from));
  const walls = scene.walls
    .filter((wall) => wall.state !== "demolish")
    .map((wall) => ({
      wall,
      off: Math.max(0, signedDistance(to, wall.band)),
      before: Math.max(0, signedDistance(from, wall.band)),
    }))
    .filter((item) => item.off <= CORNER_DOUBT_PX);
  const corners = walls.flatMap((p, index) =>
    walls.slice(index + 1).flatMap((q) => {
      const hit = lineCrossing(p.wall.a, p.wall.u, q.wall.a, q.wall.u);
      if (!hit || lineAngle(p.wall.u, q.wall.u) < 25) return [];
      const slack = (p.wall.thickness + q.wall.thickness) / 2 + 4;
      const joined = [p.wall, q.wall].every((wall) => signedDistance(hit.at, wall.band) <= slack);
      // La flecha llega desde adentro del ángulo que forman los dos muros.
      const facing = [p.wall, q.wall].map((wall) => {
        const far = dist(hit.at, wall.a) > dist(hit.at, wall.b) ? wall.a : wall.b;
        return unit(sub(far, hit.at));
      });
      const [u, v] = facing as [Pt, Pt];
      const turn = cross(u, v);
      const back = unit(sub(from, hit.at));
      const open = cross(u, back) / turn >= -0.05 && cross(back, v) / turn >= -0.05;
      if (!joined || !open) return [];
      const [a = "", b = ""] = [p.wall.id, q.wall.id].sort();
      return [{ a, b, off: Math.max(p.off, q.off) }];
    }),
  );
  const [corner] = corners;
  const toCorner =
    corner && corners.length === 1
      ? snap({ kind: "corner", wall_a: corner.a, wall_b: corner.b }, [corner.a, corner.b])
      : null;
  if (toCorner && corner && corner.off <= CORNER_REACH_PX) return toCorner;
  const against = walls
    .filter(({ wall, off, before }) => {
      // Correrse a lo largo de un muro que ya toca no es ir hacia él.
      const heading = lineAngle(way, wall.u) > 22;
      return off <= WALL_REACH_PX && heading && before - off > 12;
    })
    .sort((p, q) => p.off - q.off);
  const [nearest, second] = against;
  if (nearest) {
    const tie = second && second.off - nearest.off < 6;
    const toWall = snap(
      { kind: "wall", wall_id: nearest.wall.id },
      [nearest.wall.id],
      tie ? 0.5 : 1,
    );
    if (!toCorner) return toWall;
    return {
      ...toWall,
      options: [
        { label: "En la esquina", command: toCorner.command },
        { label: "Contra el muro, donde llega la flecha", command: toWall.command },
      ],
    };
  }
  const by = scale(straightened(sub(to, from)), 1 / px);
  const at = add(scale(piece.center, 1 / px), { x: cm(by.x), y: cm(by.y) });
  const point = snap({ kind: "point", at: clean(at) }, []);
  const close = walls.find(
    ({ wall, off, before }) =>
      off <= WALL_ASK_PX && lineAngle(way, wall.u) > 45 && before - off > 24,
  )?.wall;
  if (close) {
    const toWall = snap({ kind: "wall", wall_id: close.id }, [close.id]);
    return {
      ...point,
      options: [
        { label: "Contra el muro", command: toWall.command },
        { label: "Justo donde llega la flecha", command: point.command },
      ],
    };
  }
  // Si ahí la pieza queda montada en un muro, no era exactamente ahí: se pregunta.
  const moved = (piece.shapes[0] ?? []).map((p) => add(p, sub(to, from)));
  const clash = scene.walls.some(
    (wall) =>
      wall.state !== "demolish" &&
      sharedArea(moved, wall.band) > Math.max(30, 0.08 * Math.abs(polygonArea(moved))),
  );
  return clash ? { ...point, sure: 0.5 } : point;
}

// ---------- Líneas: muros, y flechas sin punta ----------

function readLine(context: Context): Reading | null {
  const [shape] = context.shapes;
  if (context.shapes.length !== 1 || !shape?.line) return null;
  const { line } = shape;
  const { scene } = context;
  const pieces = scene.targets.filter(movable);
  const starts = pieces.filter((piece) => distanceTo(line.a, piece) < -4);
  const ends = pieces.filter((piece) => distanceTo(line.b, piece) < 0);
  const crossed = pieces.filter((piece) => insideShare(line, piece.shapes[0] ?? []) > 10);
  if (starts.length > 0) {
    if (ends.some((piece) => starts.includes(piece))) return context.unknown;
    // La primera raya de una cruz también parte en la pieza: una flecha se aleja de verdad.
    const out = Math.min(...starts.map((piece) => insideShare(line, piece.shapes[0] ?? [])));
    const away = grade((line.length - out) / line.length, 0.3, 0.55);
    const far = Math.min(...starts.map((piece) => distanceTo(line.b, piece)));
    const quality = Math.min(line.straight, away, grade(far, 14, 30)) * 0.85;
    // Hasta donde llegó el lápiz de verdad: la recta que la resume puede terminar corrida.
    const from = shape.path[0] as Pt;
    const to = shape.path.reduce((best, p) => (dist(p, from) > dist(best, from) ? p : best));
    const move = readMove(context, from, to, quality, 0);
    const wall = newWall(context, line);
    const byWall = scene.walls.some((w) => signedDistance(line.a, w.band) < 14);
    if (move.kind === "command" && wall && byWall) {
      return {
        kind: "ask",
        text: "¿Es una flecha o un muro nuevo?",
        options: [
          { label: "Mover la pieza", command: move.command },
          { label: "Muro nuevo", command: wall.command },
        ],
      };
    }
    return move;
  }
  if (crossed.length > 0) {
    const [piece] = crossed;
    const share = piece ? insideShare(line, piece.shapes[0] ?? []) / line.length : 0;
    if (crossed.length !== 1 || !piece || share < 0.45 || ends.length > 0) return context.unknown;
    return decide(context, removeCommand(piece), 0.45, [piece.id], `¿Lo saco (${piece.name})?`);
  }
  const wall = newWall(context, line);
  if (!wall) return context.unknown;
  if (wall.options) {
    return { kind: "ask", text: "¿El muro va derecho o inclinado?", options: wall.options };
  }
  return decide(context, wall.command, wall.sure, wall.walls, "¿Es un muro nuevo?");
}

/** Largo de la línea que cae dentro de una figura convexa. */
function insideShare(line: Line, shape: readonly Pt[]): number {
  const n = scale(unit(sub(line.b, line.a)), 1);
  const side = { x: -n.y * 0.5, y: n.x * 0.5 };
  const strip = [add(line.a, side), add(line.b, side), sub(line.b, side), sub(line.a, side)];
  const cut = clipConvex(strip, shape);
  return cut.length < 3 ? 0 : Math.abs(polygonArea(cut));
}

interface Anchor {
  /** Punta de un muro, o cualquier punto de su eje. */
  kind: "corner" | "axis";
  at: Pt;
  walls: InkWall[];
}

interface NewWall {
  command: Command;
  sure: number;
  walls: string[];
  options?: AskOption[];
}

/** Una punta a menos de esto de un muro se une a él. */
const WALL_END_PX = 24;
/** Más lejos, pero no tanto: puede que la quisiera unida. Se pregunta. */
const WALL_DOUBT_PX = 60;
const STRAIGHTEN_DEG = 6;
const DOUBT_DEG = 11;

function newWall(context: Context, line: Line): NewWall | null {
  const { scene, px } = context;
  if (line.length < 40 || line.length / px < MIN_WALL_MM) return null;
  const standing = scene.walls.filter((wall) => wall.state !== "demolish");
  const drawn = unit(sub(line.b, line.a));
  const beside = scene.walls.some((wall) => runsAlong(line, wall, px));
  if (beside) return null;

  const start = anchorOf(line.a, line, standing);
  const end = anchorOf(line.b, line, standing);
  const hits = [start, end].filter((anchor) => anchor !== null);

  // El sentido más cercano entre 0, 45 y 90 y los de los muros.
  const options = [
    ...[0, 45, 90, 135].map((angle) => direction(angle)),
    ...standing.flatMap((wall) => [wall.u, { x: -wall.u.y, y: wall.u.x }]),
  ];
  const nearest = options.reduce((best, u) =>
    lineAngle(u, drawn) < lineAngle(best, drawn) - 0.01 ? u : best,
  );
  const lean = lineAngle(nearest, drawn);
  const straight = dot(nearest, drawn) < 0 ? scale(nearest, -1) : nearest;

  const fixed = start?.kind === "corner" && end?.kind === "corner";
  const direct = placeWall(context, line, start, end, drawn);
  const squared = fixed ? direct : placeWall(context, line, start, end, straight);
  // De la cara del muro, donde se detiene el lápiz, hasta su eje.
  const slack = (anchor: Anchor | null): number =>
    34 + Math.max(0, ...(anchor?.walls ?? []).map((wall) => wall.thickness / 2));
  const usable = (wall: { a: Pt; b: Pt } | null): boolean =>
    wall !== null &&
    dist(wall.a, wall.b) >= MIN_WALL_MM &&
    !crossesWall(wall, standing, hits, px) &&
    // Enderezar no puede llevar una punta lejos de donde se dibujó.
    dist(scale(wall.a, px), line.a) < slack(start) &&
    dist(scale(wall.b, px), line.b) < slack(end);

  const command = (wall: { a: Pt; b: Pt }): Command => ({
    verb: "raw",
    ops: [
      { op: "wall.add", a: clean(wall.a), b: clean(wall.b), thickness: NEW_WALL_MM, kind: "new" },
    ],
  });
  const walls = [...new Set(hits.flatMap((anchor) => anchor.walls.map((wall) => wall.id)))];
  const size = Math.min(
    grade(line.length, 34, 54),
    0.4 + 0.6 * line.straight,
    // El temblor no crece con el largo: una línea larga con panza no es un muro recto.
    1 - grade(line.bow, 18, 45),
  );
  const almost = [
    [line.a, start],
    [line.b, end],
  ].some(
    ([p, anchor]) =>
      anchor === null &&
      standing.some(
        (wall) =>
          lineAngle(wall.u, drawn) > 25 && signedDistance(p as Pt, wall.band) < WALL_DOUBT_PX,
      ),
  );
  const blocked = almost || hits.some((anchor) => onOpening(scene, anchor));

  if (fixed || lean <= STRAIGHTEN_DEG) {
    if (!squared || !usable(squared)) return null;
    let sure = size;
    // Sin tocar ningún muro puede ser un subrayado o una cota: se exige un largo de muro.
    if (hits.length === 0) {
      sure = Math.min(sure, grade(line.length, 50, 85), grade(line.length / px, 400, 800));
      if (standing.length > 0 && outdoors(line, standing)) sure = Math.min(sure, 0.4);
    }
    return { command: command(squared), sure: blocked ? Math.min(sure, 0.5) : sure, walls };
  }
  if (hits.length === 2 && direct && usable(direct)) {
    if (lean >= DOUBT_DEG) {
      return { command: command(direct), sure: blocked ? 0.5 : size, walls };
    }
    if (squared && usable(squared) && size >= MAYBE) {
      return {
        command: command(squared),
        sure: 0.5,
        walls,
        options: [
          { label: "Derecho", command: command(squared) },
          { label: "Inclinado, como lo dibujé", command: command(direct) },
        ],
      };
    }
  }
  // Suelta de un lado y chueca: puede ser muro, pero no hay cómo saber el ángulo.
  return hits.length > 0 && direct && usable(direct)
    ? { command: command(direct), sure: Math.min(size, 0.45), walls }
    : null;
}

function anchorOf(end: Pt, line: Line, walls: readonly InkWall[]): Anchor | null {
  const u = sub(line.b, line.a);
  const tips = walls
    .flatMap((wall) => [wall.a, wall.b])
    .filter((tip) => dist(tip, end) <= 20)
    .sort((p, q) => dist(p, end) - dist(q, end));
  const [tip] = tips;
  if (tip) {
    return { kind: "corner", at: tip, walls: walls.filter((w) => signedDistance(tip, w.band) < 3) };
  }
  const touched = walls
    .filter((wall) => lineAngle(wall.u, u) > 25 && signedDistance(end, wall.band) <= WALL_END_PX)
    .sort((p, q) => signedDistance(end, p.band) - signedDistance(end, q.band))[0];
  if (!touched) return null;
  const hit = lineCrossing(touched.a, sub(touched.b, touched.a), end, u);
  if (!hit || hit.s < 0 || hit.s > 1) return null;
  return { kind: "axis", at: hit.at, walls: [touched] };
}

/**
 * Lleva la línea dibujada a un muro con dirección `u`, en mm: apoyado en los ejes que toca y con un
 * número entero de centímetros en lo que queda libre.
 */
function placeWall(
  context: Context,
  line: Line,
  start: Anchor | null,
  end: Anchor | null,
  u: Pt,
): { a: Pt; b: Pt } | null {
  const mm = (p: Pt): Pt => scale(p, 1 / context.px);
  if (start?.kind === "corner" && end?.kind === "corner") return { a: mm(start.at), b: mm(end.at) };
  // Por dónde pasa la recta: una esquina manda; si no, el medio de lo dibujado.
  const corner = start?.kind === "corner" ? start.at : end?.kind === "corner" ? end.at : null;
  let through = mm(corner ?? scale(add(line.a, line.b), 0.5));
  const axis = (anchor: Anchor, from: Pt): Pt | null => {
    const wall = anchor.walls[0];
    if (!wall) return null;
    const hit = lineCrossing(mm(wall.a), wall.u, from, u);
    return hit && hit.s >= 0 && hit.s <= wall.length / context.px ? hit.at : null;
  };
  if (!corner) {
    // La posición a lo ancho queda en centímetros enteros.
    const n = { x: -u.y, y: u.x };
    const off = dot(through, n);
    through = add(through, scale(n, cm(off) - off));
  }
  const reach = line.length / context.px;
  const settle = (anchor: Anchor | null): Pt | null =>
    anchor === null ? null : anchor.kind === "corner" ? mm(anchor.at) : axis(anchor, through);
  const a = settle(start);
  const b = settle(end);
  if ((start && !a) || (end && !b)) return null;
  if (a && b) return { a, b };
  if (a) return { a, b: add(a, scale(u, cm(dot(sub(mm(line.b), a), u)))) };
  if (b) return { a: sub(b, scale(u, cm(dot(sub(b, mm(line.a)), u)))), b };
  const from = dot(sub(mm(line.a), through), u);
  const origin = dot(through, u);
  const first = add(through, scale(u, cm(origin + from) - origin));
  return { a: first, b: add(first, scale(u, cm(reach))) };
}

/** ¿Va pegada a un muro, a lo largo? Entonces es una cota, un subrayado o un repaso, no otro muro. */
function runsAlong(line: Line, wall: InkWall, px: number): boolean {
  const u = sub(line.b, line.a);
  if (lineAngle(u, wall.u) > 14) return false;
  const middle = scale(add(line.a, line.b), 0.5);
  const off = Math.abs(cross(wall.u, sub(middle, wall.a)));
  if (off > wall.thickness / 2 + Math.max(24, 300 * px)) return false;
  const ends = [line.a, line.b].map((p) => dot(sub(p, wall.a), wall.u));
  const shared = Math.min(wall.length, Math.max(...ends)) - Math.max(0, Math.min(...ends));
  return shared > line.length * 0.35;
}

/** ¿El muro nuevo atraviesa otro que no es donde se apoya? */
function crossesWall(
  wall: { a: Pt; b: Pt },
  walls: readonly InkWall[],
  hits: readonly Anchor[],
  px: number,
): boolean {
  const a = scale(wall.a, px);
  const b = scale(wall.b, px);
  const resting = new Set(hits.flatMap((anchor) => anchor.walls));
  return walls.some((other) => {
    const hit = crossing(a, b, other.a, other.b);
    if (!hit) return false;
    const edge = Math.min(dist(hit.at, a), dist(hit.at, b));
    return !(resting.has(other) && edge < 4) && edge > 2;
  });
}

const onOpening = (scene: Scene, anchor: Anchor): boolean =>
  scene.targets.some(
    (target) => target.kind === "opening" && signedDistance(anchor.at, target.shapes[0] ?? []) < 2,
  );

const outdoors = (line: Line, walls: readonly InkWall[]): boolean => {
  const house = convexHull(walls.flatMap((wall) => wall.band));
  return [line.a, line.b].every((p) => signedDistance(p, house) > -2);
};

// ---------- Vanos y piezas nuevas ----------

function readTicks(context: Context): Reading | null {
  const pair = tickPair(
    context.scene,
    context.shapes.map((shape) => shape.line),
  );
  if (!pair) return null;
  const { px, scene } = context;
  const { wall } = pair;
  const long = wall.length / px;
  const from = Math.min(...pair.at) / px;
  const to = Math.max(...pair.at) / px;
  let width = cm(to - from);
  let offset = cm(from);
  if (width < MIN_OPENING_MM) {
    // Muy juntas para ser los bordes: marcan el lugar, con el ancho de siempre.
    width = Math.min(DEFAULT_OPENING_MM, long);
    offset = cm((from + to) / 2 - width / 2);
  }
  offset = Math.max(0, Math.min(offset, long - width));
  const busy = scene.targets.some((target) => {
    if (target.host !== wall) return false;
    const gap = (target.shapes[0] ?? []).map((p) => dot(sub(p, wall.a), wall.u) / px);
    return Math.min(...gap) < offset + width && Math.max(...gap) > offset;
  });
  if (busy || width > 6000 || width > long) return context.unknown;
  const option = (label: string, type: "door" | "window" | "pass"): AskOption => ({
    label,
    command: { verb: "raw", ops: [{ op: "opening.add", wall_id: wall.id, offset, width, type }] },
  });
  return {
    kind: "ask",
    text: "¿Qué va en ese muro?",
    options: [option("Puerta", "door"), option("Ventana", "window"), option("Paso", "pass")],
  };
}

/** Dos rayas cortas y paralelas que cruzan el mismo muro, y dónde lo cruzan (px desde `a`). */
function tickPair(
  scene: Scene,
  lines: ReadonlyArray<Line | null>,
): { wall: InkWall; at: [number, number] } | null {
  const [p, q] = lines;
  if (lines.length !== 2 || !p || !q) return null;
  if (lineAngle(sub(p.b, p.a), sub(q.b, q.a)) > 28) return null;
  if (Math.min(p.length, q.length) < Math.max(p.length, q.length) * 0.4) return null;
  for (const wall of scene.walls) {
    if (wall.state === "demolish") continue;
    const most = Math.max(90, wall.thickness * 2.6);
    const cuts = [p, q].map((tick) => {
      if (tick.length > most || lineAngle(sub(tick.b, tick.a), wall.u) < 55) return null;
      const hit = lineCrossing(wall.a, sub(wall.b, wall.a), tick.a, sub(tick.b, tick.a));
      if (!hit || hit.s < 0 || hit.s > 1 || hit.t < 0.1 || hit.t > 0.9) return null;
      return along(hit.at, wall.a, wall.b) * wall.length;
    });
    const [s, t] = cuts;
    if (s == null || t == null || Math.abs(s - t) < 6) continue;
    return { wall, at: [s, t] };
  }
  return null;
}

function readBox(context: Context): Reading | null {
  const { shapes, scene, px } = context;
  if (shapes.length > 4 || shapes.some((shape) => shape.scribble)) return null;
  if (shapes.length === 1 && !shapes[0]?.loop) return null;
  const box = boxOf(shapes.map((shape) => shape.path));
  if (!box) return null;
  const w = cm((box.max.x - box.min.x) / px);
  const d = cm((box.max.y - box.min.y) / px);
  const middle = scale(add(box.min, box.max), 0.5);
  const region = boxPolygon(middle, w * px, d * px, 0);
  // Alrededor o encima de algo no es una pieza nueva: puede ser un círculo cuadrado.
  const taken = scene.targets.some((target) => {
    const shared = sharedArea(target.shapes[0] ?? [], region);
    if (target.wall) return shared > 0.12 * Math.abs(polygonArea(region));
    return target.kind !== "soffit" && shared > 0.06 * Math.abs(polygonArea(region));
  });
  if (taken) return shapes.length === 1 ? null : context.unknown;
  if (Math.min(w, d) < 200 || Math.max(w, d) > 5000 || Math.min(w, d) > 2000) {
    return context.unknown;
  }
  return {
    kind: "ask",
    text: "¿Qué es esto que dibujó?",
    options: [],
    place: {
      position: { x: cm(middle.x / px), y: cm(middle.y / px) },
      footprint: { w, d },
      rotation: 0,
    },
  };
}
