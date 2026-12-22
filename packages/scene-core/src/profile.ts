import type { Ceiling } from "@arquiagent/ops-schema";

import type { HeightProfile, Vec2 } from "./types.ts";

/** An arc is cut into pieces that turn this much at most. */
const ARC_STEP = (6 * Math.PI) / 180;

type ProfileCeiling = Extract<Ceiling["shape"], { kind: "profile" }>;

/**
 * Drawn section of a ceiling as a height field. `bulge` follows DXF: the tangent of a quarter of the
 * arc angle, positive when the arc turns anticlockwise from one point to the next. Seen with `u` to
 * the right and `h` up, a positive bulge sags and a negative one is a vault.
 */
export function ceilingProfile(shape: ProfileCeiling): HeightProfile {
  const angle = (shape.dir_deg * Math.PI) / 180;
  const points: { u: number; h: number }[] = [];
  const push = (u: number, h: number): void => {
    const last = points.at(-1);
    // A step in the ceiling becomes a very steep slope, so there is one height per place.
    points.push({ u: last !== undefined && u < last.u + 0.5 ? last.u + 0.5 : u, h });
  };
  shape.points.forEach((point, i) => {
    push(point.u, point.h);
    const next = shape.points[i + 1];
    if (next === undefined || Math.abs(point.bulge ?? 0) < 1e-4) return;
    for (const p of arcPoints(point, next, point.bulge ?? 0)) push(p.u, p.h);
  });
  return {
    origin: { x: shape.origin.x, y: shape.origin.y },
    dir: { x: snapUnit(Math.cos(angle)), y: snapUnit(Math.sin(angle)) },
    points,
  };
}

const snapUnit = (n: number): number => (Math.abs(n) < 1e-12 ? 0 : n);

function arcPoints(
  p: { u: number; h: number },
  q: { u: number; h: number },
  bulge: number,
): { u: number; h: number }[] {
  const chord = Math.hypot(q.u - p.u, q.h - p.h);
  if (chord < 1) return [];
  const sweep = 4 * Math.atan(bulge);
  const radius = chord / (2 * Math.sin(sweep / 2));
  const apothem = radius * Math.cos(sweep / 2);
  // Left normal of the chord: the centre of an anticlockwise arc is on that side.
  const nu = -(q.h - p.h) / chord;
  const nh = (q.u - p.u) / chord;
  const cu = (p.u + q.u) / 2 + nu * apothem;
  const ch = (p.h + q.h) / 2 + nh * apothem;
  const start = Math.atan2(p.h - ch, p.u - cu);
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / ARC_STEP));
  const out: { u: number; h: number }[] = [];
  for (let i = 1; i < steps; i += 1) {
    const a = start + (sweep * i) / steps;
    out.push({
      u: cu + Math.abs(radius) * Math.cos(a),
      h: ch + Math.abs(radius) * Math.sin(a),
    });
  }
  return out;
}

export const flatProfile = (h: number): HeightProfile => ({
  origin: { x: 0, y: 0 },
  dir: { x: 1, y: 0 },
  points: [{ u: 0, h }],
});

export const isFlat = (profile: HeightProfile): boolean =>
  profile.points.every((p) => p.h === profile.points[0]?.h);

export const alongProfile = (profile: HeightProfile, p: Vec2): number =>
  (p.x - profile.origin.x) * profile.dir.x + (p.y - profile.origin.y) * profile.dir.y;

export function heightAtU(profile: HeightProfile, u: number): number {
  const { points } = profile;
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined) return 0;
  if (u <= first.u) return first.h;
  if (u >= last.u) return last.h;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as { u: number; h: number };
    const b = points[i] as { u: number; h: number };
    if (u <= b.u) return a.h + ((b.h - a.h) * (u - a.u)) / (b.u - a.u);
  }
  return last.h;
}

export const heightAt = (profile: HeightProfile, p: Vec2): number =>
  heightAtU(profile, alongProfile(profile, p));

/** Lowest and highest point of the profile over a polygon. */
export function heightRange(
  profile: HeightProfile,
  polygon: readonly Vec2[],
): { min: number; max: number } {
  const us = polygon.map((p) => alongProfile(profile, p));
  const from = Math.min(...us);
  const to = Math.max(...us);
  const heights = [
    ...us.map((u) => heightAtU(profile, u)),
    ...profile.points.filter((p) => p.u > from && p.u < to).map((p) => p.h),
  ];
  return { min: Math.min(...heights), max: Math.max(...heights) };
}

/** The same profile moved up or down. */
export const raise = (profile: HeightProfile, by: number): HeightProfile => ({
  ...profile,
  points: profile.points.map((p) => ({ u: p.u, h: p.h + by })),
});

/** The higher of a profile and a flat height, with a break where they cross. */
export function atLeast(profile: HeightProfile, floor: number): HeightProfile {
  const points: { u: number; h: number }[] = [];
  profile.points.forEach((p, i) => {
    const prev = profile.points[i - 1];
    if (prev !== undefined && prev.h < floor !== p.h < floor && prev.h !== floor && p.h !== floor) {
      const u = prev.u + ((p.u - prev.u) * (floor - prev.h)) / (p.h - prev.h);
      if (u > prev.u + 0.01 && u < p.u - 0.01) points.push({ u, h: floor });
    }
    points.push({ u: p.u, h: Math.max(p.h, floor) });
  });
  return { ...profile, points };
}

/** The same field read along the same direction? Then two profiles can be compared point by point. */
export const sameProfile = (p: HeightProfile, q: HeightProfile): boolean =>
  JSON.stringify(p) === JSON.stringify(q);
