import type { Trace } from "../../../lib/imports/contract";
import type { Point } from "../geometry";

/** Imán a las puntas de las líneas del dibujo original. Todo en unidades del trazo. */
export interface EndIndex {
  /** La punta más cercana a menos de `reach`. null: no hay ninguna. */
  nearest: (at: Point, reach: number) => Point | null;
}

/** Puntas por cuadrícula: un plano grande trae decenas de miles y se busca con cada roce del dedo. */
export function indexEnds(trace: Pick<Trace, "width" | "height" | "paths">): EndIndex {
  const cell = Math.max(trace.width, trace.height, 1) / 200;
  const cells = new Map<string, Point[]>();
  const slot = (value: number): number => Math.floor(value / cell);
  for (const path of trace.paths) {
    for (let at = 0; at + 1 < path.length; at += 2) {
      const point = { x: path[at] as number, y: path[at + 1] as number };
      const key = `${slot(point.x)},${slot(point.y)}`;
      const near = cells.get(key);
      if (!near) cells.set(key, [point]);
      else if (!near.some((other) => other.x === point.x && other.y === point.y)) near.push(point);
    }
  }
  return {
    nearest(at, reach) {
      let best: Point | null = null;
      let least = reach;
      for (let i = slot(at.x - reach); i <= slot(at.x + reach); i += 1) {
        for (let j = slot(at.y - reach); j <= slot(at.y + reach); j += 1) {
          for (const point of cells.get(`${i},${j}`) ?? []) {
            const away = Math.hypot(point.x - at.x, point.y - at.y);
            if (away <= least) {
              best = point;
              least = away;
            }
          }
        }
      }
      return best;
    },
  };
}

/** El trazo como un solo dibujo de SVG: miles de elementos sueltos trabarían el iPad. */
export function pathData(paths: ReadonlyArray<readonly number[]>): string {
  const n = (value: number | undefined): number => Math.round((value ?? 0) * 100) / 100;
  let data = "";
  for (const path of paths) {
    data += `M${n(path[0])} ${n(path[1])}`;
    for (let at = 2; at + 1 < path.length; at += 2) data += `L${n(path[at])} ${n(path[at + 1])}`;
  }
  return data;
}

/** Las líneas que pasan cerca de un punto, para la lupa. */
export function pathsNear(
  paths: ReadonlyArray<readonly number[]>,
  at: Point,
  reach: number,
): number[][] {
  const near: number[][] = [];
  for (const path of paths) {
    for (let i = 0; i + 3 < path.length; i += 2) {
      const [x0, y0, x1, y1] = [path[i], path[i + 1], path[i + 2], path[i + 3]] as [
        number,
        number,
        number,
        number,
      ];
      if (
        Math.max(x0, x1) >= at.x - reach &&
        Math.min(x0, x1) <= at.x + reach &&
        Math.max(y0, y1) >= at.y - reach &&
        Math.min(y0, y1) <= at.y + reach
      ) {
        near.push([x0, y0, x1, y1]);
      }
    }
  }
  return near;
}

export type Area = [number, number, number, number];

/** Rectángulo entre dos esquinas, sin salirse de la hoja. null: muy chico, fue un toque. */
export function areaBetween(
  a: Point,
  b: Point,
  sheet: { width: number; height: number },
  least: number,
): Area | null {
  const inside = (value: number, max: number): number => Math.min(max, Math.max(0, value));
  const area: Area = [
    inside(Math.min(a.x, b.x), sheet.width),
    inside(Math.min(a.y, b.y), sheet.height),
    inside(Math.max(a.x, b.x), sheet.width),
    inside(Math.max(a.y, b.y), sheet.height),
  ];
  return area[2] - area[0] < least || area[3] - area[1] < least ? null : area;
}
