import type { Ceiling, Element, Equipment, Opening, Soffit, Wall } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  type DetectedRoom,
  detectRooms,
  type Doc,
  emptyDoc,
  interiorRooms,
} from "@arquiagent/plan-core";

import { equipmentSolids } from "./equipment.ts";
import { shortHash } from "./hash.ts";
import {
  area2,
  cleanPolygon,
  distance,
  insidePolygon,
  polygonArea,
  segmentDistance,
} from "./polygon.ts";
import {
  atLeast,
  ceilingProfile,
  flatProfile,
  heightAt,
  heightRange,
  isFlat,
  raise,
  sameProfile,
} from "./profile.ts";
import type {
  Cut,
  EntityType,
  FaceName,
  HeightProfile,
  Phase,
  PrismShape,
  Shape,
  Solid,
  SolidSet,
  SolidWarning,
  State,
  Vec2,
  Vec3,
} from "./types.ts";
import { type WallOutline, wallOutlines } from "./walls.ts";

export const ASSUMED = {
  ceilingH: 2400,
  slab: 100,
  equipmentH: 900,
  doorHead: 2000,
  passHead: 2100,
  windowSill: 1000,
  windowHead: 2000,
  edgeSize: 40,
} as const;

/** Wall left above an opening that would reach the ceiling. */
const LINTEL = 50;
/** Wall left between an opening and the corner. */
const JAMB = 10;

export interface EquipmentParts {
  readonly solids: readonly Solid[];
  readonly assumed: readonly string[];
}

export interface PlanSolidsOptions {
  readonly phase?: Phase;
  /** Pieces of each equipment. By default the detailed ones; `equipmentBox` gives plain boxes. */
  readonly equipment?: (equipment: Equipment) => EquipmentParts;
}

/** Which pieces are there in each view of the plan. */
export const inPhase = (state: State, phase: Phase): boolean =>
  phase === "works" || state === "existing" || state === (phase === "today" ? "demolish" : "new");

export function makeSolid(solid: Omit<Solid, "hash">): Solid {
  return { ...solid, hash: shortHash(solid.shape) };
}

/** Rectangle on plan with its four faces named. `left` follows the same rule as the walls. */
export function box(
  origin: Vec2,
  dir: Vec2,
  range: { s0: number; s1: number; k0: number; k1: number; z0: number; z1: number },
): PrismShape {
  const n = { x: -dir.y, y: dir.x };
  const point = (s: number, k: number): Vec2 => ({
    x: origin.x + dir.x * s + n.x * k,
    y: origin.y + dir.y * s + n.y * k,
  });
  return {
    kind: "prism",
    footprint: [
      point(range.s1, range.k1),
      point(range.s1, range.k0),
      point(range.s0, range.k0),
      point(range.s0, range.k1),
    ],
    edge_faces: ["end", "right", "start", "left"],
    z0: range.z0,
    z1: range.z1,
  };
}

/** The ceiling of a closed space: where it is and how high. */
interface Cover {
  readonly id: string;
  readonly entity: string;
  readonly polygon: Vec2[];
  readonly profile: HeightProfile;
  readonly thickness: number;
  readonly state: State;
  readonly assumed: boolean;
}

interface RoomInfo {
  readonly room: DetectedRoom;
  /** Space the person named, or a name made of its walls. */
  readonly id: string;
  readonly floor_z: number;
  readonly cover: Cover;
}

/**
 * The plan as solids. Pure: the same plan always gives the same solids, in the same order. What the
 * plan does not say is assumed, marked on the solid and told in a warning.
 */
export function planSolids(plan: PlanDoc, options: PlanSolidsOptions = {}): SolidSet {
  const phase = options.phase ?? "design";
  const warnings: SolidWarning[] = [];
  const walls = byId(plan.walls).filter((w) => inPhase(w.kind, phase));
  const rooms = roomsOf(plan, phase, warnings);
  const zones = byId(plan.ceilings)
    .filter((c) => c.polygon !== undefined && inPhase(c.state ?? "new", phase))
    .map((c) => coverOf(c, c.polygon as Vec2[]));
  const ceilings = new Ceilings(plan, rooms, zones);

  const solids = [
    ...floorSolids(plan, rooms, walls, warnings),
    ...wallSolids(plan, phase, walls, rooms, ceilings, warnings),
    ...[...rooms.map((r) => r.cover), ...zones].map(coverSolid),
    ...byId(plan.soffits)
      .filter((s) => inPhase(s.state ?? "new", phase))
      .flatMap((s) => soffitSolid(s, walls, ceilings, warnings)),
    ...byId(plan.elements)
      .filter((e) => inPhase(e.state ?? "new", phase))
      .flatMap((e) => elementSolids(e, ceilings)),
    ...byId(plan.equipment).flatMap((e) => equipmentAt(e, phase, options, ceilings, warnings)),
  ];
  if (ceilings.guessed) {
    warnings.unshift({
      code: "CEILING_ASSUMED",
      entity_ids: [],
      message: `Falta la altura del cielo. Mientras tanto se dibuja a ${metres(ASSUMED.ceilingH)}.`,
    });
  }
  return { solids, warnings };
}

const byId = <T extends { id: string }>(items: Record<string, T>): T[] =>
  Object.values(items).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));

const metres = (mm: number): string => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;

// --- Spaces and ceilings ------------------------------------------------------------------------

/** Rooms are the ones of the phase: today with the walls that will go, afterwards without them. */
function phaseDoc(plan: PlanDoc, phase: Phase): Doc {
  const walls: Record<string, Wall> = {};
  for (const wall of Object.values(plan.walls)) {
    const there = phase === "today" ? wall.kind !== "new" : wall.kind !== "demolish";
    if (there) walls[wall.id] = { ...wall, kind: "existing" };
  }
  return { ...emptyDoc(), walls };
}

function roomsOf(plan: PlanDoc, phase: Phase, warnings: SolidWarning[]): RoomInfo[] {
  const detected = detectRooms(phaseDoc(plan, phase));
  const spaces = byId(plan.spaces);
  const ceilings = byId(plan.ceilings)
    .filter((c) => c.polygon === undefined && inPhase(c.state ?? "new", phase))
    .sort((a, b) => Number(a.state === "demolish") - Number(b.state === "demolish"));
  for (const space of spaces) {
    if (detected.some((room) => insidePolygon(space.anchor, room.polygon))) continue;
    warnings.push({
      code: "SPACE_OPEN",
      entity_ids: [space.id],
      message: `El recinto «${space.name}» no está cerrado: faltan muros para dibujar su piso y su cielo.`,
    });
  }
  return detected.map((room) => {
    const inside = spaces.filter((s) => insidePolygon(s.anchor, room.polygon));
    const id = inside[0]?.id ?? `room:${room.boundary_wall_ids.join("-")}`;
    const polygon = cleanPolygon(room.polygon);
    const ceiling = ceilings.find((c) => inside.some((s) => s.id === c.space_id));
    const h = plan.level.ceiling_h ?? ASSUMED.ceilingH;
    return {
      room,
      id,
      floor_z: inside[0]?.floor_z ?? 0,
      cover:
        ceiling === undefined
          ? {
              id: `${id}/ceiling`,
              entity: id,
              polygon,
              profile: flatProfile(h),
              thickness: ASSUMED.slab,
              state: "existing",
              assumed: plan.level.ceiling_h === undefined,
            }
          : coverOf(ceiling, polygon),
    };
  });
}

function coverOf(ceiling: Ceiling, polygon: readonly Vec2[]): Cover {
  const { shape } = ceiling;
  return {
    id: ceiling.id,
    entity: ceiling.id,
    polygon: cleanPolygon(polygon),
    profile: shape.kind === "flat" ? flatProfile(shape.h) : ceilingProfile(shape),
    thickness: ceiling.thickness ?? ASSUMED.slab,
    state: ceiling.state ?? "new",
    assumed: false,
  };
}

class Ceilings {
  /** Some height came out of the default. */
  guessed = false;
  private readonly plan: PlanDoc;
  private readonly rooms: readonly RoomInfo[];
  private readonly zones: readonly Cover[];

  constructor(plan: PlanDoc, rooms: readonly RoomInfo[], zones: readonly Cover[]) {
    this.plan = plan;
    this.rooms = rooms;
    this.zones = zones;
    if (rooms.some((r) => r.cover.assumed)) this.guessed = true;
  }

  /** Height outside every space. */
  general(): { profile: HeightProfile; assumed: boolean } {
    const h = this.plan.level.ceiling_h;
    if (h === undefined) this.guessed = true;
    return { profile: flatProfile(h ?? ASSUMED.ceilingH), assumed: h === undefined };
  }

  over(p: Vec2): { profile: HeightProfile; assumed: boolean } {
    const cover =
      this.zones.find((z) => insidePolygon(p, z.polygon)) ??
      this.rooms.find((r) => insidePolygon(p, r.room.polygon))?.cover;
    return cover ?? this.general();
  }

  /** What a wall reaches up to: the highest ceiling of the spaces it bounds. */
  overWall(wall: Wall, footprint: readonly Vec2[]): { profile: HeightProfile; assumed: boolean } {
    const middle = { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 };
    const covers = this.rooms
      .filter(
        (r) => r.room.boundary_wall_ids.includes(wall.id) || insidePolygon(middle, r.room.polygon),
      )
      .map((r) => r.cover);
    if (covers.length === 0) return this.general();
    const assumed = covers.some((c) => c.assumed);
    const flat = covers.filter((c) => isFlat(c.profile)).map((c) => c.profile.points[0]?.h ?? 0);
    const curved = covers.filter((c) => !isFlat(c.profile)).map((c) => c.profile);
    const highest = Math.max(...flat, -Infinity);
    const first = curved[0];
    if (first === undefined) return { profile: flatProfile(highest), assumed };
    if (curved.every((p) => sameProfile(p, first))) {
      return { profile: flat.length > 0 ? atLeast(first, highest) : first, assumed };
    }
    const tops = curved.map((p) => heightRange(p, footprint).max);
    return { profile: flatProfile(Math.max(highest, ...tops)), assumed };
  }
}

function coverSolid(cover: Cover): Solid {
  const range = heightRange(cover.profile, cover.polygon);
  const level = range.max - range.min < 0.5;
  const above = raise(cover.profile, cover.thickness);
  return makeSolid({
    id: cover.id,
    entity: cover.entity,
    entity_type: "ceiling",
    state: cover.state,
    look: "ceiling",
    assumed: cover.assumed,
    shape: {
      kind: "prism",
      footprint: cover.polygon,
      edge_faces: cover.polygon.map((): FaceName => "side"),
      z0: range.min,
      z1: range.max + cover.thickness,
      ...(level ? {} : { top: above, bottom: cover.profile }),
    },
  });
}

function floorSolids(
  plan: PlanDoc,
  rooms: readonly RoomInfo[],
  walls: readonly Wall[],
  warnings: SolidWarning[],
): Solid[] {
  const floor = (id: string, polygon: readonly Vec2[], z: number, assumed: boolean): Solid =>
    makeSolid({
      id: `${id}/floor`,
      entity: id,
      entity_type: "floor",
      state: "existing",
      look: "floor",
      assumed,
      shape: {
        kind: "prism",
        footprint: polygon,
        edge_faces: polygon.map((): FaceName => "side"),
        z0: z - ASSUMED.slab,
        z1: z,
      },
    });
  if (rooms.length > 0) {
    return rooms.map((r) => floor(r.id, cleanPolygon(r.room.polygon), r.floor_z, false));
  }
  // Nothing is closed yet: a floor under everything, so there is something to stand on.
  const points = [
    ...walls.flatMap((w) => [w.a, w.b]),
    ...Object.values(plan.equipment).map((e) => e.position),
  ];
  if (points.length === 0) return [];
  if (warnings.length === 0) {
    warnings.push({
      code: "SPACE_OPEN",
      entity_ids: walls.map((w) => w.id),
      message:
        "Los muros todavía no cierran ningún recinto: el piso es provisional y no hay cielo.",
    });
  }
  const pad = 500;
  const x0 = Math.min(...points.map((p) => p.x)) - pad;
  const x1 = Math.max(...points.map((p) => p.x)) + pad;
  const y0 = Math.min(...points.map((p) => p.y)) - pad;
  const y1 = Math.max(...points.map((p) => p.y)) + pad;
  return [
    floor(
      "level",
      [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      0,
      true,
    ),
  ];
}

// --- Walls and openings -------------------------------------------------------------------------

function wallSolids(
  plan: PlanDoc,
  phase: Phase,
  walls: readonly Wall[],
  rooms: readonly RoomInfo[],
  ceilings: Ceilings,
  warnings: SolidWarning[],
): Solid[] {
  const outlines = wallOutlines(walls);
  const openings = byId(plan.openings);
  return walls.flatMap((wall) => {
    const outline = outlines.get(wall.id);
    if (outline === undefined) return [];
    const floors = rooms
      .filter((r) => r.room.boundary_wall_ids.includes(wall.id))
      .map((r) => r.floor_z);
    const z0 = floors.length > 0 ? Math.min(...floors) : 0;
    const cover =
      wall.height === undefined
        ? ceilings.overWall(wall, outline.footprint)
        : { profile: flatProfile(z0 + wall.height), assumed: false };
    const range = heightRange(cover.profile, outline.footprint);
    const own = openings
      .filter((o) => o.wall_id === wall.id && inPhase(o.state ?? wall.kind, phase))
      .flatMap((o) => {
        const cut = cutOf(o, wall, outline, cover.profile, z0, warnings);
        return cut === undefined ? [] : [{ opening: o, cut }];
      });
    const solid = makeSolid({
      id: wall.id,
      entity: wall.id,
      entity_type: "wall",
      state: wall.kind,
      look: "wall",
      assumed: cover.assumed,
      shape: {
        kind: "prism",
        footprint: outline.footprint,
        edge_faces: outline.edge_faces,
        z0,
        z1: range.max,
        ...(range.max - range.min < 0.5 ? {} : { top: cover.profile }),
        axis: { a: wall.a, b: wall.b, thickness: wall.thickness },
        ...(own.length > 0 ? { cuts: own.map((o) => o.cut) } : {}),
      },
    });
    return [solid, ...own.flatMap((o) => openingParts(o.opening, o.cut, wall))];
  });
}

const alongWall = (wall: Wall): Vec2 => {
  const len = distance(wall.a, wall.b);
  return { x: (wall.b.x - wall.a.x) / len, y: (wall.b.y - wall.a.y) / len };
};

const NAMES = { door: "La puerta", window: "La ventana", pass: "El paso" } as const;

function openingHeights(o: Opening): { sill: number; head: number; assumed: boolean } {
  const sill = o.sill ?? (o.type === "window" ? ASSUMED.windowSill : 0);
  const head =
    o.head ??
    (o.type === "window"
      ? Math.max(ASSUMED.windowHead, sill + 600)
      : o.type === "door"
        ? ASSUMED.doorHead
        : ASSUMED.passHead);
  return {
    sill,
    head,
    assumed: o.head === undefined || (o.type === "window" && o.sill === undefined),
  };
}

function cutOf(
  o: Opening,
  wall: Wall,
  outline: WallOutline,
  top: HeightProfile,
  floor: number,
  warnings: SolidWarning[],
): Cut | undefined {
  const { sill, head } = openingHeights(o);
  const dir = alongWall(wall);
  const s0 = Math.max(o.offset, outline.from + JAMB);
  const s1 = Math.min(o.offset + o.width, outline.to - JAMB);
  const at = (s: number): Vec2 => ({ x: wall.a.x + dir.x * s, y: wall.a.y + dir.y * s });
  const lowest = s1 > s0 ? heightRange(top, corners(at(s0), at(s1), wall.thickness)).min : 0;
  const z0 = sill <= floor + 1 ? floor : sill;
  const z1 = Math.min(head, lowest - LINTEL);
  if (s1 - s0 < 100 || z1 - z0 < 100) {
    warnings.push({
      code: "SKIPPED",
      entity_ids: [o.id, wall.id],
      message: `${NAMES[o.type]} ${o.id} no cabe en su muro y no se dibuja en 3D.`,
    });
    return undefined;
  }
  const narrower = o.width - (s1 - s0) > 1;
  const lower = head - z1 > 1;
  if (narrower || lower) {
    const what = narrower
      ? `se sale de su muro: en 3D queda de ${metres(s1 - s0)} de ancho`
      : `es más alta que el cielo en ese lugar: en 3D llega a ${metres(z1)}`;
    warnings.push({
      code: "OPENING_CLAMPED",
      entity_ids: [o.id, wall.id],
      message: `${NAMES[o.type]} ${o.id} ${what}.`,
    });
  }
  return { id: o.id, s0, s1, z0, z1 };
}

function corners(a: Vec2, b: Vec2, thickness: number): Vec2[] {
  const len = distance(a, b);
  const n = { x: (-(b.y - a.y) / len) * (thickness / 2), y: ((b.x - a.x) / len) * (thickness / 2) };
  return [
    { x: a.x + n.x, y: a.y + n.y },
    { x: b.x + n.x, y: b.y + n.y },
    { x: b.x - n.x, y: b.y - n.y },
    { x: a.x - n.x, y: a.y - n.y },
  ];
}

const FRAME = 40;
const PROUD = 5;
const LEAF = 40;
const GAP = 3;

/** Frame, leaf and glass. All of them are picked as the opening, not as the wall. */
function openingParts(o: Opening, cut: Cut, wall: Wall): Solid[] {
  if (o.type === "pass") return [];
  const dir = alongWall(wall);
  const half = wall.thickness / 2;
  const { assumed } = openingHeights(o);
  const part = (
    name: string,
    look: string,
    range: { s0: number; s1: number; k0: number; k1: number; z0: number; z1: number },
  ): Solid =>
    makeSolid({
      id: `${o.id}/${name}`,
      entity: o.id,
      entity_type: "opening",
      state: o.state ?? wall.kind,
      look,
      assumed,
      shape: box(wall.a, dir, range),
    });
  const { s0, s1, z0, z1 } = cut;

  if (o.type === "window") {
    const k = { k0: -30, k1: 30 };
    const inner = { s0: s0 + FRAME, s1: s1 - FRAME, z0: z0 + FRAME, z1: z1 - FRAME };
    const middle = (s0 + s1) / 2;
    return [
      part("frame_start", "window_frame", { s0, s1: inner.s0, ...k, z0, z1 }),
      part("frame_end", "window_frame", { s0: inner.s1, s1, ...k, z0, z1 }),
      part("frame_top", "window_frame", { ...inner, ...k, z0: inner.z1, z1 }),
      part("frame_bottom", "window_frame", { ...inner, ...k, z0, z1: inner.z0 }),
      ...(s1 - s0 > 900
        ? [
            part("mullion", "window_frame", {
              ...inner,
              s0: middle - 20,
              s1: middle + 20,
              k0: -20,
              k1: 20,
            }),
          ]
        : []),
      part("glass", "glass", { ...inner, k0: -3, k1: 3 }),
    ];
  }

  const k = { k0: -half - PROUD, k1: half + PROUD };
  const sign = o.swing === "right" ? -1 : 1;
  const leafK = sign > 0 ? { k0: half - LEAF, k1: half } : { k0: -half, k1: -half + LEAF };
  const inner = { s0: s0 + FRAME + GAP, s1: s1 - FRAME - GAP, z0: z0 + 5, z1: z1 - FRAME - GAP };
  const hingeAtEnd = (o.hinge ?? (o.swing === "right" ? "end" : "start")) === "end";
  const middle = (s0 + s1) / 2;
  const leaves =
    o.swing === "double"
      ? [
          { s0: inner.s0, s1: middle - 1.5, lock: middle - 60 },
          { s0: middle + 1.5, s1: inner.s1, lock: middle + 60 },
        ]
      : [{ s0: inner.s0, s1: inner.s1, lock: hingeAtEnd ? inner.s0 + 60 : inner.s1 - 60 }];
  const lockZ = Math.min(z0 + 1000, (z0 + z1) / 2);
  return [
    // The floor ends at the middle of the wall: this covers the other half.
    part("threshold", "steel", { s0, s1, k0: -half, k1: half, z0: z0 - 20, z1: z0 + 2 }),
    part("frame_start", "window_frame", { s0, s1: s0 + FRAME, ...k, z0, z1 }),
    part("frame_end", "window_frame", { s0: s1 - FRAME, s1, ...k, z0, z1 }),
    part("frame_top", "window_frame", { s0: s0 + FRAME, s1: s1 - FRAME, ...k, z0: z1 - FRAME, z1 }),
    ...leaves.flatMap((leaf, i) => {
      const suffix = leaves.length > 1 ? `_${i + 1}` : "";
      const grip = { s0: leaf.lock - 10, s1: leaf.lock + 10, z0: lockZ - 70, z1: lockZ + 70 };
      return [
        part(`leaf${suffix}`, "door", {
          s0: leaf.s0,
          s1: leaf.s1,
          ...leafK,
          z0: inner.z0,
          z1: inner.z1,
        }),
        part(`grip_left${suffix}`, "steel", { ...grip, k0: leafK.k1, k1: leafK.k1 + 30 }),
        part(`grip_right${suffix}`, "steel", { ...grip, k0: leafK.k0 - 30, k1: leafK.k0 }),
      ];
    }),
  ];
}

// --- Soffits, elements and equipment ------------------------------------------------------------

function soffitSolid(
  soffit: Soffit,
  walls: readonly Wall[],
  ceilings: Ceilings,
  warnings: SolidWarning[],
): Solid[] {
  const footprint = cleanPolygon(soffit.polygon);
  if (footprint.length < 3 || polygonArea(footprint) < 100) return [];
  const cover = ceilings.over(centroid(footprint));
  const range = heightRange(cover.profile, footprint);
  const z0 = range.min - soffit.drop;
  if (z0 < 1000) {
    warnings.push({
      code: "CLASH",
      entity_ids: [soffit.id],
      message: `La cenefa ${soffit.id} baja hasta ${metres(z0)} del piso. Revise cuánto baja.`,
    });
  }
  const { edge } = soffit;
  const sides = footprint.map((p, i) => distance(p, footprint[(i + 1) % footprint.length] as Vec2));
  // The worked edge goes only where the soffit can be seen: not against a wall.
  const free = footprint.flatMap((p, i) => {
    const q = footprint[(i + 1) % footprint.length] as Vec2;
    const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const against = walls.some((w) => segmentDistance(middle, w.a, w.b) < w.thickness / 2 + 30);
    return against ? [] : [i];
  });
  const size = Math.min(edge?.size ?? ASSUMED.edgeSize, soffit.drop * 0.9, Math.min(...sides) / 3);
  const worked = edge !== undefined && edge.kind !== "square" && free.length > 0;
  return [
    makeSolid({
      id: soffit.id,
      entity: soffit.id,
      entity_type: "soffit",
      state: soffit.state ?? "new",
      look: "soffit",
      assumed: cover.assumed || (worked && edge.size === undefined),
      shape: {
        kind: "prism",
        footprint,
        edge_faces: footprint.map((): FaceName => "side"),
        z0,
        z1: range.max,
        ...(range.max - range.min < 0.5 ? {} : { top: cover.profile }),
        ...(worked && edge.kind !== "square"
          ? { bevel: { edges: free, size, kind: edge.kind } }
          : {}),
      },
    }),
  ];
}

function centroid(polygon: readonly Vec2[]): Vec2 {
  const twice = area2(polygon);
  let x = 0;
  let y = 0;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length] as Vec2;
    const w = p.x * q.y - q.x * p.y;
    x += (p.x + q.x) * w;
    y += (p.y + q.y) * w;
  });
  return { x: x / (3 * twice), y: y / (3 * twice) };
}

const ELEMENT_LOOK = {
  column: "column",
  beam: "column",
  plinth: "column",
  duct: "duct",
  counter: "counter",
} as const;

function elementSolids(element: Element, ceilings: Ceilings): Solid[] {
  const first = element.path[0];
  if (first === undefined) return [];
  const { section } = element;
  const solid = (id: string, shape: Shape, assumed = false): Solid =>
    makeSolid({
      id,
      entity: element.id,
      entity_type: "element",
      state: element.state ?? "new",
      look: ELEMENT_LOOK[element.type],
      assumed,
      shape,
    });
  const deep = section.kind === "rect" ? section.d : section.diameter;

  if (element.path.length === 1) {
    const z0 = first.z ?? element.base_z;
    const wide = section.kind === "rect" ? section.w : section.diameter;
    const plate = box(
      first,
      { x: 1, y: 0 },
      {
        s0: -wide / 2,
        s1: wide / 2,
        k0: -deep / 2,
        k1: deep / 2,
        z0,
        z1: z0 + (element.height ?? 0),
      },
    );
    const cover = element.height === undefined ? ceilings.over(first) : undefined;
    const range = cover && heightRange(cover.profile, plate.footprint);
    const z1 = Math.max(z0 + 1, range?.max ?? plate.z1);
    if (section.kind === "round") {
      const r = section.diameter / 2;
      const { x, y } = first;
      return [
        solid(
          element.id,
          { kind: "tube", from: { x, y, z: z0 }, to: { x, y, z: z1 }, r0: r, r1: r },
          cover?.assumed,
        ),
      ];
    }
    const sloped = cover !== undefined && range !== undefined && range.max - range.min >= 0.5;
    return [
      solid(
        element.id,
        {
          ...plate,
          edge_faces: ["side", "side", "side", "side"],
          z1,
          ...(sloped ? { top: cover.profile } : {}),
        },
        cover?.assumed,
      ),
    ];
  }

  const out: Solid[] = [];
  const last = element.path.length - 2;
  for (let i = 0; i <= last; i += 1) {
    const a = element.path[i] as Element["path"][number];
    const b = element.path[i + 1] as Element["path"][number];
    const id = element.path.length === 2 ? element.id : `${element.id}/${i + 1}`;
    const from: Vec3 = { x: a.x, y: a.y, z: a.z ?? element.base_z };
    const to: Vec3 = { x: b.x, y: b.y, z: b.z ?? element.base_z };
    const run = distance(from, to);
    if (run < 1 && Math.abs(to.z - from.z) < 1) continue;
    // A leg that turns goes on half a section, so the elbow has no notch.
    const before = i > 0;
    const after = i < last;
    out.push(solid(id, leg(from, to, run, section, before, after)));
  }
  return out;
}

function leg(
  from: Vec3,
  to: Vec3,
  run: number,
  section: Element["section"],
  before: boolean,
  after: boolean,
): Shape {
  const wide = section.kind === "rect" ? section.w : section.diameter;
  const deep = section.kind === "rect" ? section.d : section.diameter;
  if (run < 1) {
    // Goes straight up. `z` is the underside, so at a turn it covers the whole section above it.
    const low = Math.min(from.z, to.z);
    const high = Math.max(from.z, to.z) + ((to.z > from.z ? after : before) ? deep : 0);
    if (section.kind === "round") {
      const r = wide / 2;
      return { kind: "tube", from: { ...from, z: low }, to: { ...from, z: high }, r0: r, r1: r };
    }
    return {
      ...box(
        from,
        { x: 1, y: 0 },
        {
          s0: -wide / 2,
          s1: wide / 2,
          k0: -wide / 2,
          k1: wide / 2,
          z0: low,
          z1: high,
        },
      ),
      edge_faces: ["side", "side", "side", "side"],
    };
  }
  const d = { x: (to.x - from.x) / run, y: (to.y - from.y) / run };
  const slope = (to.z - from.z) / run;
  const back = before ? wide / 2 : 0;
  const ahead = after ? wide / 2 : 0;
  const lift = section.kind === "round" ? wide / 2 : 0;
  const p: Vec3 = {
    x: from.x - d.x * back,
    y: from.y - d.y * back,
    z: from.z - slope * back + lift,
  };
  const q: Vec3 = { x: to.x + d.x * ahead, y: to.y + d.y * ahead, z: to.z + slope * ahead + lift };
  if (section.kind === "round") return { kind: "tube", from: p, to: q, r0: wide / 2, r1: wide / 2 };
  return {
    kind: "extrusion",
    section: [
      { s: -wide / 2, z: 0 },
      { s: wide / 2, z: 0 },
      { s: wide / 2, z: deep },
      { s: -wide / 2, z: deep },
    ],
    from: p,
    to: q,
  };
}

function equipmentAt(
  equipment: Equipment,
  phase: Phase,
  options: PlanSolidsOptions,
  ceilings: Ceilings,
  warnings: SolidWarning[],
): Solid[] {
  const moved = equipment.moved_from;
  // Something that changes place was already there, whatever else the plan says.
  const state = equipment.state ?? (moved === undefined ? "new" : "existing");
  if (!inPhase(state, phase)) return [];
  const placed: Equipment =
    phase === "today" && moved !== undefined
      ? { ...equipment, position: moved.position, rotation: moved.rotation }
      : equipment;
  const height = placed.height ?? ASSUMED.equipmentH;
  const cover = ceilings.over(placed.position);
  const ceiling = heightAt(cover.profile, placed.position);
  const known: Equipment =
    placed.base_z === undefined && placed.mount === "ceiling"
      ? { ...placed, base_z: Math.max(0, ceiling - height) }
      : placed;
  const draw = options.equipment ?? ((e) => equipmentSolids(e, { hash: shortHash }));
  const parts = draw({ ...known, state });
  if (parts.assumed.length > 0) {
    warnings.push({
      code: "HEIGHT_ASSUMED",
      entity_ids: [equipment.id],
      message: `Falta la altura de «${equipment.label}». Se dibuja con una supuesta.`,
    });
  }
  if ((known.base_z ?? 0) + height > ceiling + 1 && !cover.assumed) {
    warnings.push({
      code: "CLASH",
      entity_ids: [equipment.id],
      message: `«${equipment.label}» llega a ${metres((known.base_z ?? 0) + height)} y ahí el cielo está a ${metres(ceiling)}.`,
    });
  }
  return [...parts.solids];
}

/** An equipment nobody has drawn: its box, the size of its footprint. */
export function equipmentBox(equipment: Equipment): EquipmentParts {
  const angle = (equipment.rotation * Math.PI) / 180;
  const { w, d } = equipment.footprint;
  const z0 = equipment.base_z ?? 0;
  const assumed = equipment.height === undefined;
  return {
    assumed: assumed ? ["height"] : [],
    solids: [
      makeSolid({
        id: equipment.id,
        entity: equipment.id,
        entity_type: "equipment" satisfies EntityType,
        state: equipment.state ?? "new",
        look: "steel",
        assumed,
        shape: box(
          equipment.position,
          { x: Math.cos(angle), y: Math.sin(angle) },
          {
            s0: -w / 2,
            s1: w / 2,
            k0: -d / 2,
            k1: d / 2,
            z0,
            z1: z0 + (equipment.height ?? ASSUMED.equipmentH),
          },
        ),
      }),
    ],
  };
}

/** A closed space of the plan, with what the finishes and the cameras ask about it. */
export interface SpaceInfo {
  readonly id: string;
  readonly name?: string;
  /** Outline along the inner face of its walls. */
  readonly inside: readonly Vec2[];
  /** Solid of its ceiling. */
  readonly ceiling: string;
  readonly floor_z: number;
  readonly height: number;
}

/** The biggest first: with nothing touched, "el piso" is the floor of that one. */
export function spacesOf(plan: PlanDoc, phase: Phase = "design"): SpaceInfo[] {
  const inner = new Map(interiorRooms(phaseDoc(plan, phase)).map((r) => [r.id, r.polygon]));
  const spaces = roomsOf(plan, phase, []).map(({ room, id, floor_z, cover }) => {
    const inside = inner.get(room.id) ?? room.polygon;
    const name = plan.spaces[id]?.name;
    return {
      id,
      ...(name === undefined ? {} : { name }),
      inside,
      ceiling: cover.id,
      floor_z,
      height: heightRange(cover.profile, inside).min - floor_z,
    };
  });
  return spaces.sort((a, b) => polygonArea(b.inside) - polygonArea(a.inside));
}

/**
 * Spaces that see each face of each wall, as `<wall id>:<face>`. Lets a finish given to the walls of
 * a space reach only the faces that look into it.
 */
export function wallSpaces(plan: PlanDoc, phase: Phase = "design"): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { room, id } of roomsOf(plan, phase, [])) {
    room.polygon.forEach((from, i) => {
      const to = room.polygon[(i + 1) % room.polygon.length] as Vec2;
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const wall = room.boundary_wall_ids
        .map((w) => plan.walls[w])
        .filter((w): w is Wall => w !== undefined)
        .sort((a, b) => segmentDistance(middle, a.a, a.b) - segmentDistance(middle, b.a, b.b))[0];
      if (wall === undefined) return;
      const dir = alongWall(wall);
      const probe = { x: middle.x - dir.y * 5, y: middle.y + dir.x * 5 };
      const key = `${wall.id}:${insidePolygon(probe, room.polygon) ? "left" : "right"}`;
      const spaces = out.get(key) ?? [];
      if (!spaces.includes(id)) out.set(key, [...spaces, id]);
    });
  }
  return out;
}
