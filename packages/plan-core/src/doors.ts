import type { Opening } from "@arquiagent/ops-schema";

import { add, dist, type Point, scale } from "./geometry.ts";

/** Lo que se dibuja de una hoja: rayas y barridos, en mm del plano. */
export interface DoorSymbol {
  lines: Array<[Point, Point]>;
  arcs: Array<{ center: Point; from: Point; to: Point; radius: number }>;
}

interface Hole {
  start: Point;
  end: Point;
  /** A lo largo del muro, de `start` a `end`. */
  u: Point;
  /** Hacia el lado `left`. */
  n: Point;
  thickness: number;
}

/** Hoja de una puerta de cámara, con su aislación. Solo para dibujarla: no sale de ninguna ficha. */
export const COLD_LEAF_MM = 100;
/** Cuánto tapa una hoja corredera a cada lado del vano. */
export const SLIDING_LAP_MM = 50;
const SLIDING_LEAF_MM = 40;
const SLIDING_GAP_MM = 20;
/** Ancho de cada lama de una cortina. */
export const STRIP_MM = 200;

/** ¿Barre piso al abrirse? Una corredera y una cortina de lamas no. */
export const sweeps = ({ leaf }: Pick<Opening, "leaf">): boolean =>
  leaf !== "sliding" && leaf !== "strip";

/** Extremo del vano donde va la bisagra. */
export const hingeEnd = ({ hinge, swing }: Pick<Opening, "hinge" | "swing">): "start" | "end" =>
  hinge ?? (swing === "right" ? "end" : "start");

/** undefined: es una puerta batiente y se dibuja como siempre. */
export function doorSymbol(opening: Opening, hole: Hole): DoorSymbol | undefined {
  const { start, end, u, n, thickness } = hole;
  const width = dist(start, end);
  const side = scale(n, opening.swing === "right" ? -1 : 1);
  const at = (along: number, out: number): Point =>
    add(start, add(scale(u, along), scale(side, out)));
  const box = (s0: number, s1: number, k0: number, k1: number): Array<[Point, Point]> => {
    const [a, b, c, d] = [at(s0, k0), at(s1, k0), at(s1, k1), at(s0, k1)] as const;
    return [
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ];
  };
  const middle = width / 2;
  const atEnd = hingeEnd(opening) === "end";

  switch (opening.leaf) {
    case undefined:
    case "hinged":
      return undefined;
    case "sliding": {
      // Medio abierta, por fuera del muro: así se ve hacia dónde corre.
      const k0 = thickness / 2 + SLIDING_GAP_MM;
      const k1 = k0 + SLIDING_LEAF_MM;
      const leaves =
        opening.swing === "double"
          ? [
              [-middle / 2, middle / 2],
              [middle + middle / 2, width + middle / 2],
            ]
          : [atEnd ? [middle, width + middle] : [-middle, middle]];
      return { lines: leaves.flatMap(([s0 = 0, s1 = 0]) => box(s0, s1, k0, k1)), arcs: [] };
    }
    case "strip": {
      const count = Math.max(3, Math.round(width / STRIP_MM));
      const each = width / count;
      const lines = Array.from({ length: count }, (_, i): [Point, Point] => {
        // Una lama delante y otra detrás, traslapadas.
        const out = i % 2 === 0 ? 15 : -15;
        return [at(i * each, out), at((i + 1) * each, out)];
      });
      return { lines, arcs: [] };
    }
    case "swing": {
      const leaf = (hinge: number, closed: number): DoorSymbol => {
        const radius = Math.abs(closed - hinge);
        const ways = [1, -1] as const;
        return {
          lines: ways.map((way) => [at(hinge, 0), at(hinge, way * radius)]),
          arcs: ways.map((way) => ({
            center: at(hinge, 0),
            from: at(hinge, way * radius),
            to: at(closed, 0),
            radius,
          })),
        };
      };
      const leaves =
        opening.swing === "double"
          ? [leaf(0, middle), leaf(width, middle)]
          : [atEnd ? leaf(width, 0) : leaf(0, width)];
      return {
        lines: leaves.flatMap(({ lines }) => lines),
        arcs: leaves.flatMap(({ arcs }) => arcs),
      };
    }
    case "cold_room": {
      const thick = Math.min(COLD_LEAF_MM, width / 4);
      const leaf = (hinge: number, closed: number): DoorSymbol => {
        const radius = Math.abs(closed - hinge);
        const inner = hinge + Math.sign(closed - hinge) * thick;
        return {
          lines: box(Math.min(hinge, inner), Math.max(hinge, inner), 0, radius),
          arcs: [{ center: at(hinge, 0), from: at(hinge, radius), to: at(closed, 0), radius }],
        };
      };
      const leaves =
        opening.swing === "double"
          ? [leaf(0, middle), leaf(width, middle)]
          : [atEnd ? leaf(width, 0) : leaf(0, width)];
      return {
        lines: leaves.flatMap(({ lines }) => lines),
        arcs: leaves.flatMap(({ arcs }) => arcs),
      };
    }
  }
}
