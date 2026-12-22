import { type Op } from "@arquiagent/ops-schema";
import { apply, type Doc, emptyDoc } from "@arquiagent/plan-core";

/**
 * Croquis con respuesta conocida. Todo se escribe en mm, con el origen en la esquina interior de
 * arriba a la izquierda. De aquí salen el dibujo (`draw.ts`) y la verdad (`truthOf`).
 */
export type Xy = readonly [number, number];

/** Un número escrito: cuánto mide de verdad y cómo quedó en el papel. */
export interface Written {
  mm: number;
  text: string;
  /** Lo que había antes y se tachó. */
  was?: string;
  /** Una mancha lo tapa. */
  smudged?: boolean;
  /** Trampa: el texto no dice lo que mide la pieza. */
  contradicts?: boolean;
}

export interface OpeningSpec {
  type: "door" | "window" | "pass";
  /** Distancia desde la esquina interior de la izquierda o de arriba hasta el inicio del vano. */
  at: number;
  width: number;
  /** Lado de la bisagra: start es izquierda o arriba. */
  hinge?: "start" | "end";
  /** Lado hacia donde abre, como se ve en el papel. Sin él, el croquis no lo dice. */
  opens?: "up" | "down" | "left" | "right";
  /** Falso: la posición no está escrita, solo dibujada. */
  placed?: boolean;
  /** Falso: el ancho no está escrito. */
  sized?: boolean;
}

export interface SketchSpec {
  id: string;
  half: "tune" | "held";
  /** Explicación hablada. */
  said: string;
  /** Contorno interior, en el sentido del reloj, partiendo arriba a la izquierda. */
  room: Xy[];
  thickness?: number;
  /** Vanos por lado del contorno: el lado 0 va del punto 0 al 1. */
  openings?: (OpeningSpec & { side: number })[];
  /** Tabiques por su eje. `a` es el extremo de la izquierda o de arriba. */
  inner?: {
    a: Xy;
    b: Xy;
    thickness?: number;
    kind?: "existing" | "new" | "demolish";
    openings?: OpeningSpec[];
  }[];
  /** `at` es la esquina de arriba a la izquierda. */
  equipment?: { label: string; at: Xy; w: number; d: number; size?: string; placed?: boolean }[];
  elements?: { type: "column" | "duct"; at: Xy; w: number; d: number; note: string }[];
  soffits?: { at: Xy; w: number; d: number; drop: number; note: string }[];
  names?: { text: string; at: Xy }[];
  chains?: {
    place: "top" | "bottom" | "left" | "right";
    /** 1 es la línea más cercana al muro. */
    level: number;
    from?: number;
    parts: Written[];
  }[];
  /** Cotas sueltas dentro de la pieza. */
  dims?: ({ a: Xy; b: Xy } & Written)[];
  trap?: {
    kind: "chain" | "missing" | "unreadable" | "door-side" | "same-name";
    /** Palabras o números que debe nombrar el aviso o la pregunta. */
    about: string[];
    /** Lo que esa trampa deja sin respuesta: ahí el dibujo no se compara. */
    open: ("walls" | "swing" | "openings")[];
  };
}

export interface TruthNumber {
  text: string;
  mm: number;
  state: "clear" | "smudged" | "crossed" | "contradicts";
}

export interface Truth {
  id: string;
  half: "tune" | "held";
  ops: Op[];
  numbers: TruthNumber[];
  /** Vanos y equipos cuya posición o ancho no está escrito: se acepta lo que se vea parecido. */
  loose: { position: string[]; width: string[]; swing: string[]; size: string[] };
  names: string[];
  trap?: NonNullable<SketchSpec["trap"]>;
}

const DEFAULT_WALL = 150;
const DEFAULT_PARTITION = 100;

interface WallLine {
  a: Xy;
  b: Xy;
  /** Esquina interior desde donde se mide `at`. */
  start: Xy;
}

const unitOf = (a: Xy, b: Xy): Xy => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

/** Los muros van de izquierda a derecha y de arriba hacia abajo, como los pide el lector. */
export const forward = (a: Xy, b: Xy): boolean =>
  Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? b[0] > a[0] : b[1] > a[1];

/** Ejes de los muros del contorno: cada lado se corre medio espesor hacia fuera. */
export function outerWalls(spec: SketchSpec): WallLine[] {
  const half = (spec.thickness ?? DEFAULT_WALL) / 2;
  const { room } = spec;
  const at = (index: number): Xy => room[(index + room.length) % room.length] as Xy;
  const corner = (index: number): Xy => {
    const p = unitOf(at(index - 1), at(index));
    const q = unitOf(at(index), at(index + 1));
    const [x, y] = at(index);
    // Hacia fuera de un contorno en el sentido del reloj con y hacia abajo: (uy, -ux).
    const p0: Xy = [x + p[1] * half, y - p[0] * half];
    const q0: Xy = [x + q[1] * half, y - q[0] * half];
    const den = p[0] * q[1] - p[1] * q[0];
    const t = ((q0[0] - p0[0]) * q[1] - (q0[1] - p0[1]) * q[0]) / den;
    return [p0[0] + p[0] * t, p0[1] + p[1] * t];
  };
  return room.map((_, index) => {
    const ends = [corner(index), corner(index + 1)] as const;
    const faces = [at(index), at(index + 1)] as const;
    return forward(faces[0], faces[1])
      ? { a: ends[0], b: ends[1], start: faces[0] }
      : { a: ends[1], b: ends[0], start: faces[1] };
  });
}

const round = (value: number): number => Math.round(value * 100) / 100;
const point = ([x, y]: Xy) => ({ x: round(x), y: round(y) });

/** Hacia dónde queda cada lado en el papel. */
export const SIDE: Record<NonNullable<OpeningSpec["opens"]>, Xy> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

export function truthOf(spec: SketchSpec): Truth {
  const ops: Op[] = [];
  const loose: Truth["loose"] = { position: [], width: [], swing: [], size: [] };
  let doors = 0;
  let windows = 0;
  const addOpening = (wallId: string, line: WallLine, opening: OpeningSpec): void => {
    const id = opening.type === "window" ? `v${++windows}` : `p${++doors}`;
    const u = unitOf(line.a, line.b);
    const offset =
      (line.start[0] - line.a[0]) * u[0] + (line.start[1] - line.a[1]) * u[1] + opening.at;
    const to = opening.opens && SIDE[opening.opens];
    // "left" es el lado (-uy, ux) del muro.
    const swing = to && (to[0] * -u[1] + to[1] * u[0] > 0 ? "left" : "right");
    ops.push({
      op: "opening.add",
      id,
      wall_id: wallId,
      offset: round(offset),
      width: opening.width,
      type: opening.type,
      ...(swing ? { swing } : {}),
      ...(opening.hinge ? { hinge: opening.hinge } : {}),
    } as Op);
    if (opening.placed === false) loose.position.push(id);
    if (opening.sized === false) loose.width.push(id);
    if (opening.type === "door" && !opening.opens) loose.swing.push(id);
  };

  const outer = outerWalls(spec);
  outer.forEach((line, index) => {
    ops.push({
      op: "wall.add",
      id: `w${index + 1}`,
      a: point(line.a),
      b: point(line.b),
      thickness: spec.thickness ?? DEFAULT_WALL,
      kind: "existing",
    });
  });
  for (const opening of spec.openings ?? []) {
    addOpening(`w${opening.side + 1}`, outer[opening.side] as WallLine, opening);
  }
  (spec.inner ?? []).forEach((wall, index) => {
    const id = `w${outer.length + index + 1}`;
    ops.push({
      op: "wall.add",
      id,
      a: point(wall.a),
      b: point(wall.b),
      thickness: wall.thickness ?? DEFAULT_PARTITION,
      kind: wall.kind ?? "existing",
    });
    const u = unitOf(wall.a, wall.b);
    const half = (spec.thickness ?? DEFAULT_WALL) / 2;
    const start: Xy = [wall.a[0] + u[0] * half, wall.a[1] + u[1] * half];
    for (const opening of wall.openings ?? []) {
      addOpening(id, { a: wall.a, b: wall.b, start }, opening);
    }
  });
  (spec.equipment ?? []).forEach((item, index) => {
    const id = `e${index + 1}`;
    ops.push({
      op: "equipment.place",
      id,
      label: item.label,
      footprint: { w: item.w, d: item.d },
      position: { x: item.at[0] + item.w / 2, y: item.at[1] + item.d / 2 },
      rotation: 0,
    } as Op);
    if (item.placed === false) loose.position.push(id);
    if (item.size === undefined) loose.size.push(id);
  });
  (spec.elements ?? []).forEach((item, index) => {
    ops.push({
      op: "element.add",
      id: `k${index + 1}`,
      type: item.type,
      path: [{ x: item.at[0] + item.w / 2, y: item.at[1] + item.d / 2 }],
      section: { kind: "rect", w: item.w, d: item.d },
      base_z: 0,
      state: "existing",
    } as Op);
  });
  (spec.soffits ?? []).forEach((item, index) => {
    const [x, y] = item.at;
    ops.push({
      op: "soffit.add",
      id: `s${index + 1}`,
      polygon: [
        { x, y },
        { x: x + item.w, y },
        { x: x + item.w, y: y + item.d },
        { x, y: y + item.d },
      ],
      drop: item.drop,
    } as Op);
  });

  const numbers: TruthNumber[] = [];
  const note = (item: Written): void => {
    const state = item.smudged ? "smudged" : item.contradicts ? "contradicts" : "clear";
    numbers.push({ text: item.text, mm: state === "clear" ? item.mm : readMm(item.text), state });
    if (item.was) numbers.push({ text: item.was, mm: readMm(item.was), state: "crossed" });
  };
  for (const chain of spec.chains ?? []) chain.parts.forEach(note);
  (spec.dims ?? []).forEach(note);

  return {
    id: spec.id,
    half: spec.half,
    ops,
    numbers,
    loose,
    names: (spec.names ?? []).map((name) => name.text),
    ...(spec.trap ? { trap: spec.trap } : {}),
  };
}

/** Cómo se lee un número suelto de croquis: con coma son metros; hasta tres cifras, centímetros. */
export function readMm(text: string): number {
  const value = Number(text.replace(",", "."));
  if (/[.,]/.test(text)) return Math.round(value * 1000);
  return value < 1000 ? value * 10 : value;
}

export function truthDoc(truth: Truth): Doc {
  const result = apply(emptyDoc(), truth.ops);
  if (!result.ok) throw new Error(`${truth.id}: ${result.error.message}`);
  return result.value;
}
