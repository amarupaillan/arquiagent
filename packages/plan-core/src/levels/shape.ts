import type { FloorLevel } from "@arquiagent/ops-schema";

import type { Doc } from "../doc.ts";
import { add, clean, cosSin, dot, leftNormal, type Point, scale, sub, unit } from "../geometry.ts";
import { servicePlace } from "../services/place.ts";

/** Trozo plano de una zona del piso. Lo que ocupa de verdad es la zona recortada a `region`. */
export interface LevelPart {
  /** Franja que le toca. Sin ella: la zona entera. */
  region?: Point[];
  /** Altura en `origin`, desde el piso del recinto. */
  z: number;
  origin: Point;
  /** Cuánto sube por cada mm hacia `dir`. 0: parejo. */
  dir: Point;
  slope: number;
}

export const partHeight = (part: LevelPart, p: Point): number =>
  part.slope === 0 ? part.z : clean(part.z + part.slope * dot(sub(p, part.origin), part.dir));

const vector = (deg: number): Point => {
  const [x, y] = cosSin(deg);
  return { x, y };
};

/** De dónde a dónde llega la zona en una dirección. */
export function spanAlong(polygon: readonly Point[], dir: Point): { low: number; high: number } {
  const along = polygon.map((p) => dot(p, dir));
  return { low: Math.min(...along), high: Math.max(...along) };
}

/** Rectángulo que cruza toda la zona entre dos distancias medidas en `dir`. */
function strip(polygon: readonly Point[], dir: Point, from: number, to: number): Point[] {
  const across = leftNormal(dir);
  const { low, high } = spanAlong(polygon, across);
  const at = (u: number, v: number): Point => add(scale(dir, u), scale(across, v));
  const [v0, v1] = [low - 1000, high + 1000];
  return [at(from, v0), at(to, v0), at(to, v1), at(from, v1)];
}

/** Canaleta hacia la que cae un piso. `undefined`: ya no está o no es una canaleta. */
function channelOf(doc: Doc, id: string): { a: Point; b: Point } | undefined {
  const point = doc.services && Object.hasOwn(doc.services, id) ? doc.services[id] : undefined;
  const place = point && servicePlace(doc, point);
  return place?.to === undefined ? undefined : { a: place.at, b: place.to };
}

/** La zona como trozos planos. */
export function partsOf(doc: Doc, { polygon, shape }: FloorLevel): LevelPart[] {
  const flat = (z: number): LevelPart[] => [
    { z, origin: polygon[0] as Point, dir: { x: 1, y: 0 }, slope: 0 },
  ];
  switch (shape.kind) {
    case "flat":
      return flat(shape.z);
    case "ramp": {
      const dir = vector(shape.dir_deg);
      const { low, high } = spanAlong(polygon, dir);
      const slope = (shape.to_z - shape.from_z) / (high - low);
      return [{ z: shape.from_z, origin: scale(dir, low), dir, slope }];
    }
    case "steps": {
      const { count, from_z, to_z } = shape;
      const dir = vector(shape.dir_deg);
      const { low, high } = spanAlong(polygon, dir);
      const tread = (high - low) / count;
      return Array.from({ length: count }, (_, i) => ({
        // La primera y la última se pasan un poco: el borde de la zona es el que corta.
        region: strip(
          polygon,
          dir,
          low + tread * i - (i === 0 ? 1000 : 0),
          low + tread * (i + 1) + (i === count - 1 ? 1000 : 0),
        ),
        z: clean(from_z + ((to_z - from_z) * (i + 1)) / count),
        origin: scale(dir, low),
        dir,
        slope: 0,
      }));
    }
    case "fall": {
      const channel = channelOf(doc, shape.service_id);
      if (channel === undefined) return flat(shape.z);
      const away = leftNormal(unit(sub(channel.b, channel.a)));
      const middle = dot(channel.a, away);
      const { low, high } = spanAlong(polygon, away);
      const slope = shape.percent / 100;
      const bottom = clean(shape.z - slope * Math.max(high - middle, middle - low));
      const side = (sign: 1 | -1): LevelPart => ({
        region:
          sign > 0
            ? strip(polygon, away, middle, Math.max(high, middle) + 1000)
            : strip(polygon, away, Math.min(low, middle) - 1000, middle),
        z: bottom,
        origin: channel.a,
        dir: scale(away, sign),
        slope,
      });
      return [...(high > middle + 1 ? [side(1)] : []), ...(low < middle - 1 ? [side(-1)] : [])];
    }
  }
}
