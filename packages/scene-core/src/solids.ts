import type { Ceiling, Element, Equipment, Opening, Soffit, Wall } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  type DetectedRoom,
  detectRooms,
  type Doc,
  emptyDoc,
  interiorRooms,
  standingOf,
  standsOnFloor,
} from "@arquiagent/plan-core";

import { equipmentSolids } from "./equipment.ts";
import { shortHash } from "./hash.ts";
import { type Levels, levelsOf } from "./levels.ts";
import { meshSolid, meshVolume } from "./mesh.ts";
import {
  area2,
  cleanPolygon,
  distance,
  insidePolygon,
  isSimple,
  polygonArea,
  segmentDistance,
  triangulate,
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
import { serviceSolids } from "./services/solids.ts";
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
import { subtract } from "./subtract.ts";
import { SHORTEST, type WallOutline, wallOutlines, wallsThatCross } from "./walls.ts";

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
  /** Marks of the services. A photo goes without them: they are signs, not things. */
  readonly services?: boolean;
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
  const standing = byId(plan.walls).filter((w) => inPhase(w.kind, phase));
  const walls = singles(standing);
  for (const wall of standing) {
    if (!walls.includes(wall)) {
      warnings.push(skipped(KIND.wall, wall.id, "hay otro muro igual en el mismo lugar"));
    }
  }
  for (const [p, q] of wallsThatCross(walls)) {
    warnings.push({
      code: "WALLS_CROSS",
      entity_ids: [p.id, q.id],
      message: `Dos muros se cruzan. En 3D quedan uno dentro del otro: corte uno de los dos en el cruce.`,
    });
  }
  const rooms = roomsOf(plan, phase, warnings);
  const zones = byId(plan.ceilings)
    .filter((c) => c.polygon !== undefined && inPhase(c.state ?? "new", phase))
    .filter((c) => hasArea(c.id, "El cielo", c.polygon as Vec2[], warnings))
    .map((c) => coverOf(c, c.polygon as Vec2[]));
  const ceilings = new Ceilings(plan, rooms, zones);
  const walling = wallSolids(plan, phase, walls, rooms, ceilings, warnings);

  const solids = [
    ...floorSolids(plan, rooms, walls, warnings),
    ...walling,
    ...rooms.flatMap((r) => roomCover(r, zones, walling)),
    ...zones.map((z) => coverSolid(z, stepOver(z, zones, rooms))),
    ...byId(plan.soffits)
      .filter((s) => inPhase(s.state ?? "new", phase))
      .flatMap((s) => soffitSolid(s, walls, ceilings, warnings)),
    ...byId(plan.elements)
      .filter((e) => inPhase(e.state ?? "new", phase))
      .flatMap((e) => elementSolids(e, ceilings, warnings)),
    ...byId(plan.equipment).flatMap((e) => equipmentAt(e, phase, options, ceilings, warnings)),
    ...(options.services === false
      ? []
      : serviceSolids(plan, {
          drawn: (state) => inPhase(state, phase),
          floorAt: (p) => ceilings.floorAt(p),
          ceilingAt: (p) => heightAt(ceilings.over(p).profile, p),
          warn: (warning) => warnings.push(warning),
        }).map(makeSolid)),
  ];
  lostPieces(plan, warnings);
  if (ceilings.guessed) {
    warnings.unshift({
      code: "CEILING_ASSUMED",
      entity_ids: [],
      message: `Falta la altura del cielo. Mientras tanto se dibuja a ${metres(ASSUMED.ceilingH)}.`,
    });
  }
  return { solids: drawable(plan, solids, warnings), warnings };
}

/** For the warnings: which one it is goes in `entity_ids`, because its id says nothing to the person. */
const KIND: Readonly<Record<EntityType, string>> = {
  wall: "Un muro",
  opening: "Un vano",
  floor: "Un piso",
  ceiling: "Un cielo",
  soffit: "Una cenefa",
  equipment: "Un equipo",
  element: "Una pieza",
  service: "Un punto de instalación",
};

const skipped = (what: string, id: string, why: string): SolidWarning => ({
  code: "SKIPPED",
  entity_ids: [id],
  message: `${what} no se dibuja en 3D: ${why}.`,
});

/** As the person knows it: never the id of a room that nobody named. */
function nameOf(plan: PlanDoc, { entity, entity_type }: Solid): string {
  const label = entity_type === "equipment" ? plan.equipment[entity]?.label : undefined;
  if (label !== undefined) return `«${label}»`;
  if (entity_type !== "floor" && !entity.startsWith("room:")) return KIND[entity_type];
  const space = plan.spaces[entity]?.name;
  return `${entity_type === "floor" ? "El piso" : "El cielo"} de ${space === undefined ? "un recinto sin nombre" : `«${space}»`}`;
}

/**
 * Shapes already seen to be drawable. While a piece is dragged the plan is raised again in every frame,
 * and almost all of it is the same as before.
 */
const sound = new Set<string>();
const MANY = 5000;

/** One piece that cannot be drawn never takes the others with it. Names are never repeated. */
function drawable(plan: PlanDoc, solids: readonly Solid[], warnings: SolidWarning[]): Solid[] {
  const used = new Set<string>();
  const lost = new Set<string>();
  return solids.flatMap((solid) => {
    try {
      if (!sound.has(solid.hash)) {
        if (meshVolume(meshSolid(solid)) < 1) throw new Error("no volume");
        if (sound.size > MANY) sound.clear();
        sound.add(solid.hash);
      }
    } catch {
      if (!lost.has(solid.entity)) {
        const what = nameOf(plan, solid);
        warnings.push({
          code: "SKIPPED",
          entity_ids: [solid.entity],
          message: `${what} no se dibuja en 3D: su forma no se entiende.`,
        });
      }
      lost.add(solid.entity);
      return [];
    }
    let { id } = solid;
    for (let n = 2; used.has(id); n += 1) id = `${solid.id}~${n}`;
    used.add(id);
    return [id === solid.id ? solid : { ...solid, id }];
  });
}

/** What the plan names and has nowhere to go. */
function lostPieces(plan: PlanDoc, warnings: SolidWarning[]): void {
  for (const wall of byId(plan.walls)) {
    if (distance(wall.a, wall.b) <= SHORTEST) {
      warnings.push(skipped(KIND.wall, wall.id, "no tiene largo"));
    }
  }
  for (const o of byId(plan.openings)) {
    const wall = plan.walls[o.wall_id];
    if (wall === undefined || distance(wall.a, wall.b) <= SHORTEST) {
      warnings.push(skipped(NAMES[o.type], o.id, "le falta su muro"));
    }
  }
  const covered = new Set<string>();
  for (const ceiling of byId(plan.ceilings)) {
    const { space_id } = ceiling;
    if (ceiling.polygon !== undefined || space_id === undefined) continue;
    const there = `${space_id}|${ceiling.state === "demolish" ? "before" : "after"}`;
    if (plan.spaces[space_id] === undefined) {
      warnings.push(skipped(KIND.ceiling, ceiling.id, "le falta su recinto"));
    } else if (covered.has(there)) {
      warnings.push(skipped(KIND.ceiling, ceiling.id, "su recinto ya tiene otro cielo"));
    }
    covered.add(there);
  }
}

function hasArea(
  id: string,
  what: string,
  polygon: readonly Vec2[],
  warnings: SolidWarning[],
): boolean {
  const clean = cleanPolygon(polygon);
  const area = clean.length >= 3 && polygonArea(clean) >= 100;
  if (area && isSimple(clean)) return true;
  warnings.push(skipped(what, id, `su contorno ${area ? "se cruza" : "no encierra nada"}`));
  return false;
}

const byId = <T extends { id: string }>(items: Record<string, T>): T[] =>
  Object.values(items).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));

const metres = (mm: number): string => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;

// --- Spaces and ceilings ------------------------------------------------------------------------

/** Rooms are the ones of the phase: today with the walls that will go, afterwards without them. */
function phaseDoc(plan: PlanDoc, phase: Phase): Doc {
  const walls: Record<string, Wall> = {};
  const there = byId(plan.walls).filter((w) =>
    phase === "today" ? w.kind !== "new" : w.kind !== "demolish",
  );
  for (const wall of singles(there)) walls[wall.id] = { ...wall, kind: "existing" };
  return { ...emptyDoc(), walls };
}

/** A wall drawn twice counts once: two in the same place would leave the room without an outline. */
function singles(walls: readonly Wall[]): Wall[] {
  const near = (p: Vec2, q: Vec2): boolean => distance(p, q) < 1;
  return walls.filter(
    (w, i) =>
      !walls
        .slice(0, i)
        .some((o) => (near(o.a, w.a) && near(o.b, w.b)) || (near(o.a, w.b) && near(o.b, w.a))),
  );
}

/** Lowest ceiling that still leaves a space under it, mm over its floor. */
const LOWEST_CEILING = 500;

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
    const floor_z = inside[0]?.floor_z ?? 0;
    const cover: Cover =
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
        : coverOf(ceiling, polygon);
    const over = heightRange(cover.profile, polygon).min - floor_z;
    if (over >= LOWEST_CEILING) return { room, id, floor_z, cover };
    warnings.push({
      code: "CLASH",
      entity_ids: [cover.entity],
      message: `El cielo de ${inside[0] === undefined ? "un recinto" : `«${inside[0].name}»`} queda a ${metres(over)} del piso. Revise su altura.`,
    });
    const profile = atLeast(cover.profile, floor_z + LOWEST_CEILING);
    return { room, id, floor_z, cover: { ...cover, profile } };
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

  private readonly levels: Levels | undefined;

  constructor(plan: PlanDoc, rooms: readonly RoomInfo[], zones: readonly Cover[]) {
    this.plan = plan;
    this.rooms = rooms;
    this.zones = zones;
    this.levels = levelsOf(plan);
    if (rooms.some((r) => r.cover.assumed)) this.guessed = true;
  }

  /** Heights of openings, equipment and elements are measured from the floor they stand on. */
  floorAt(p: Vec2): number {
    const base = this.rooms.find((r) => insidePolygon(p, r.room.polygon))?.floor_z ?? 0;
    return this.levels === undefined ? base : base + this.levels.heightAt(p);
  }

  /** Where an equipment stands: on the highest floor under it. */
  under(equipment: Equipment): number {
    const { levels } = this;
    if (levels === undefined || !standsOnFloor(equipment)) return this.floorAt(equipment.position);
    return standingOf((p) => ({ z: this.floorAt(p), on: "" }), equipment).z;
  }

  /**
   * Lowest floor seen along a part of a wall, on each side that has a room. Without levels it is the
   * one of the rooms, which is already known: `undefined`.
   */
  floorsBeside(wall: Wall, s0: number, s1: number): number | undefined {
    if (this.levels === undefined) return undefined;
    const dir = alongWall(wall);
    const reach = wall.thickness / 2 + 20;
    const steps = Math.max(2, Math.ceil((s1 - s0) / 100));
    const seen = [reach, -reach].flatMap((k) =>
      Array.from({ length: steps + 1 }, (_, i) => {
        const s = s0 + 5 + ((s1 - s0 - 10) * i) / steps;
        const p = { x: wall.a.x + dir.x * s - dir.y * k, y: wall.a.y + dir.y * s + dir.x * k };
        return this.rooms.some((r) => insidePolygon(p, r.room.polygon)) ? [this.floorAt(p)] : [];
      }).flat(),
    );
    return seen.length > 0 ? Math.min(...seen) : undefined;
  }

  /** Height outside every space. */
  general(): { profile: HeightProfile; assumed: boolean } {
    const h = this.plan.level.ceiling_h;
    if (h === undefined) this.guessed = true;
    return { profile: flatProfile(h ?? ASSUMED.ceilingH), assumed: h === undefined };
  }

  over(p: Vec2): { profile: HeightProfile; assumed: boolean } {
    return this.seenAt(p) ?? this.general();
  }

  /** The ceiling seen from under it: the lowest zone there, or else the one of the room. */
  seenAt(p: Vec2): Cover | undefined {
    const [first, ...rest] = this.zones.filter((z) => insidePolygon(p, z.polygon));
    if (first === undefined) return this.rooms.find((r) => insidePolygon(p, r.room.polygon))?.cover;
    return rest.reduce(
      (low, z) => (heightAt(z.profile, p) < heightAt(low.profile, p) ? z : low),
      first,
    );
  }

  /**
   * Lowest and highest ceiling seen from each side of a part of a wall. A side without a room says
   * nothing: `open` tells that there is one.
   */
  beside(wall: Wall, s0: number, s1: number): { min: number; max: number; open: boolean } {
    const dir = alongWall(wall);
    const reach = wall.thickness / 2 + 20;
    const steps = Math.max(2, Math.ceil((s1 - s0) / 100));
    const seen = [reach, -reach].map((k) =>
      Array.from({ length: steps + 1 }, (_, i) => {
        const s = s0 + 5 + ((s1 - s0 - 10) * i) / steps;
        const p = { x: wall.a.x + dir.x * s - dir.y * k, y: wall.a.y + dir.y * s + dir.x * k };
        const indoors = this.rooms.some((r) => insidePolygon(p, r.room.polygon));
        const cover = indoors ? this.seenAt(p) : undefined;
        return cover === undefined ? [] : [heightAt(cover.profile, p)];
      }).flat(),
    );
    const heights = seen.flat();
    return {
      min: Math.min(...heights),
      max: Math.max(...heights),
      open: seen.some((side) => side.length === 0),
    };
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
    covers.push(
      ...this.zones.filter((z) => covers.some((c) => opens(z, c)) && touches(wall, z.polygon)),
    );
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

/** A zone above the ceiling of its room makes a hole in it. One below only hangs under it. */
const opens = (zone: Cover, room: Cover): boolean =>
  heightRange(zone.profile, zone.polygon).max > heightRange(room.profile, zone.polygon).min + 1;

/** Whether the outline reaches the wall, on either of its faces. */
function touches(wall: Wall, polygon: readonly Vec2[]): boolean {
  const dir = alongWall(wall);
  const length = distance(wall.a, wall.b);
  const reach = wall.thickness / 2 + 20;
  const steps = Math.max(2, Math.ceil(length / 100));
  return Array.from({ length: steps }, (_, i) => ((i + 0.5) * length) / steps).some((s) =>
    [reach, -reach].some((k) =>
      insidePolygon(
        { x: wall.a.x + dir.x * s - dir.y * k, y: wall.a.y + dir.y * s + dir.x * k },
        polygon,
      ),
    ),
  );
}

/**
 * How high a zone has to be filled to meet what is beside it: a higher zone, or the ceiling of the
 * room when the zone starts under it. Without this the step between them is a hole to the sky.
 */
function stepOver(zone: Cover, zones: readonly Cover[], rooms: readonly RoomInfo[]): number {
  const low = heightRange(zone.profile, zone.polygon).min;
  const higher = zones
    .filter((z) => z !== zone && near(z.polygon, zone.polygon))
    .map((z) => heightRange(z.profile, z.polygon).max);
  const around = rooms
    .filter((r) => opens(zone, r.cover) && near(r.cover.polygon, zone.polygon))
    .map((r) => heightRange(r.cover.profile, r.cover.polygon).max);
  return Math.max(-Infinity, ...[...higher, ...around].filter((h) => h > low));
}

/** Whether two outlines overlap or touch, but for a crack. */
function near(p: readonly Vec2[], q: readonly Vec2[]): boolean {
  const reaches = (one: readonly Vec2[], other: readonly Vec2[]): boolean =>
    one.some(
      (v) =>
        insidePolygon(v, other) ||
        other.some((a, i) => segmentDistance(v, a, other[(i + 1) % other.length] as Vec2) < 20),
    );
  const crossed = (): boolean => polygonArea(p) - total(subtract(p, [[...q]])) > 100;
  return reaches(p, q) || reaches(q, p) || crossed();
}

/** The ceiling of a room, open where a higher zone is and thick enough to close its sides. */
function roomCover(
  { room, cover }: RoomInfo,
  zones: readonly Cover[],
  walls: readonly Solid[],
): Solid[] {
  const above = zones.filter((z) => opens(z, cover));
  const whole = polygonArea(cover.polygon) - 100;
  if (above.length === 0 || total(subtract(cover.polygon, polygonsOf(above))) > whole) {
    return [coverSolid(cover)];
  }
  const low = heightRange(cover.profile, cover.polygon).min;
  // Walls that go up to the zone stand in the way of this ceiling: it ends at their face.
  const tall = walls.filter(
    (w) =>
      w.entity_type === "wall" &&
      room.boundary_wall_ids.includes(w.entity) &&
      w.shape.kind === "prism" &&
      w.shape.z1 > low + 1,
  );
  const top = Math.max(...above.map((z) => heightRange(z.profile, z.polygon).max));
  const holes = [
    ...polygonsOf(above),
    ...tall.map((w) => (w.shape as Extract<Shape, { kind: "prism" }>).footprint),
  ];
  return subtract(cover.polygon, holes).map((polygon) => coverSolid({ ...cover, polygon }, top));
}

const polygonsOf = (covers: readonly Cover[]): Vec2[][] => covers.map((c) => c.polygon);
const total = (polygons: readonly Vec2[][]): number =>
  polygons.reduce((sum, p) => sum + polygonArea(p), 0);

function coverSolid(cover: Cover, upTo = -Infinity): Solid {
  const range = heightRange(cover.profile, cover.polygon);
  const level = range.max - range.min < 0.5;
  const raised = raise(cover.profile, cover.thickness);
  const above = upTo > range.min ? atLeast(raised, upTo) : raised;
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
      z1: Math.max(range.max + cover.thickness, upTo),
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
  const levels = levelsOf(plan);
  if (rooms.length > 0) {
    return rooms.flatMap((r) => {
      const polygon = cleanPolygon(r.room.polygon);
      const parts = levels?.floorOf(polygon, r.floor_z, walls);
      if (parts === undefined) return [floor(r.id, polygon, r.floor_z, false)];
      // All of them go down to the same depth: nothing is seen from under a step.
      const bottom = Math.min(...parts.map((part) => part.low)) - ASSUMED.slab;
      return parts.map((part) =>
        makeSolid({
          id: `${part.level ?? r.id}/floor`,
          entity: part.level ?? r.id,
          entity_type: "floor",
          state: "existing",
          look: "floor",
          assumed: false,
          shape: {
            kind: "prism",
            footprint: part.polygon,
            edge_faces: part.polygon.map((): FaceName => "side"),
            z0: bottom,
            z1: part.high,
            ...(part.top ? { top: part.top } : {}),
          },
        }),
      );
    });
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
    const base = floors.length > 0 ? Math.min(...floors) : 0;
    const length = distance(wall.a, wall.b);
    // A wall goes down to a floor that is lower, and its height is still counted from the others.
    const z0 = Math.min(base, ceilings.floorsBeside(wall, 0, length) ?? base);
    const cover =
      wall.height === undefined
        ? ceilings.overWall(wall, outline.footprint)
        : { profile: flatProfile(base + wall.height), assumed: false };
    const range = heightRange(cover.profile, outline.footprint);
    if (wall.height !== undefined) {
      const { max, open } = ceilings.beside(wall, 0, length);
      if (open && max > range.max + 100) {
        warnings.push({
          code: "WALL_SHORT",
          entity_ids: [wall.id],
          message: `Un muro llega a ${metres(range.max)} y el cielo está a ${metres(max)}: queda abierto arriba.`,
        });
      }
    }
    const own = openings
      .filter((o) => o.wall_id === wall.id && inPhase(o.state ?? wall.kind, phase))
      .flatMap((o) => {
        const foot = ceilings.floorsBeside(wall, o.offset, o.offset + o.width) ?? base;
        const cut = cutOf(o, wall, outline, cover.profile, ceilings, foot, warnings);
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
        ...(own.length > 0 ? { cuts: apart(own.map((o) => o.cut)) } : {}),
      },
    });
    return [solid, ...own.flatMap((o) => openingParts(o.opening, o.cut, wall))];
  });
}

/** Openings that overlap (the old door and the new one) as holes that only touch. */
function apart(cuts: readonly Cut[]): Cut[] {
  const out: Cut[] = [];
  for (const cut of cuts) {
    let rest = [cut];
    for (const o of out) {
      rest = rest.flatMap((c) => {
        const [s0, s1] = [Math.max(c.s0, o.s0), Math.min(c.s1, o.s1)];
        const [z0, z1] = [Math.max(c.z0, o.z0), Math.min(c.z1, o.z1)];
        if (s1 - s0 <= 0 || z1 - z0 <= 0) return [c];
        return [
          { ...c, s1: s0 },
          { ...c, s0: s1 },
          { ...c, s0, s1, z1: z0 },
          { ...c, s0, s1, z0: z1 },
        ].filter((p) => p.s1 - p.s0 > 0.1 && p.z1 - p.z0 > 0.1);
      });
    }
    out.push(...rest);
  }
  return out;
}

const alongWall = (wall: Wall): Vec2 => {
  const len = distance(wall.a, wall.b);
  return { x: (wall.b.x - wall.a.x) / len, y: (wall.b.y - wall.a.y) / len };
};

const NAMES = { door: "Una puerta", window: "Una ventana", pass: "Un paso" } as const;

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
  ceilings: Ceilings,
  floor: number,
  warnings: SolidWarning[],
): Cut | undefined {
  const heights = openingHeights(o);
  const [sill, head] = [heights.sill + floor, heights.head + floor];
  const dir = alongWall(wall);
  const s0 = Math.max(o.offset, outline.from + JAMB);
  const s1 = Math.min(o.offset + o.width, outline.to - JAMB);
  const at = (s: number): Vec2 => ({ x: wall.a.x + dir.x * s, y: wall.a.y + dir.y * s });
  // The wall goes up to the highest ceiling it touches; the opening, to the one that is there.
  const lowest =
    s1 > s0
      ? Math.min(
          heightRange(top, corners(at(s0), at(s1), wall.thickness)).min,
          ceilings.beside(wall, s0, s1).min,
        )
      : 0;
  const z0 = heights.sill <= 1 ? floor : sill;
  const z1 = Math.min(head, lowest - LINTEL);
  if (s1 - s0 < 100 || z1 - z0 < 100) {
    warnings.push({
      code: "SKIPPED",
      entity_ids: [o.id, wall.id],
      message: `${NAMES[o.type]} no cabe en su muro y no se dibuja en 3D.`,
    });
    return undefined;
  }
  const narrower = o.width - (s1 - s0) > 1;
  const lower = head - z1 > 1;
  if (narrower || lower) {
    const what = narrower
      ? `se sale de su muro: en 3D queda de ${metres(s1 - s0)} de ancho`
      : `pasa del cielo en ese lugar: en 3D llega a ${metres(z1)}`;
    warnings.push({
      code: "OPENING_CLAMPED",
      entity_ids: [o.id, wall.id],
      message: `${NAMES[o.type]} ${what}.`,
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
  if (!hasArea(soffit.id, KIND.soffit, footprint, warnings)) return [];
  if (soffit.drop < 1) {
    warnings.push(skipped(KIND.soffit, soffit.id, "no se sabe cuánto baja"));
    return [];
  }
  const { cover, range } = hungFrom(footprint, ceilings);
  const z0 = range.min - soffit.drop;
  if (z0 < 1000) {
    warnings.push({
      code: "CLASH",
      entity_ids: [soffit.id],
      message: `Una cenefa baja hasta ${metres(z0)} del piso. Revise cuánto baja.`,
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
        ...(isFlat(cover.profile) || range.max - range.min < 0.5 ? {} : { top: cover.profile }),
        ...(worked && edge.kind !== "square"
          ? { bevel: { edges: free, size, kind: edge.kind } }
          : {}),
      },
    }),
  ];
}

/**
 * The ceiling a soffit hangs from. Across a step it covers it: it hangs from the lower side and goes
 * up to the higher one.
 */
function hungFrom(
  footprint: readonly Vec2[],
  ceilings: Ceilings,
): { cover: { profile: HeightProfile; assumed: boolean }; range: { min: number; max: number } } {
  const cover = ceilings.over(pointInside(footprint));
  const [xs, ys] = [footprint.map((p) => p.x), footprint.map((p) => p.y)];
  const side = (values: readonly number[]): number[] => {
    const [from, to] = [Math.min(...values), Math.max(...values)];
    return Array.from({ length: 20 }, (_, i) => from + ((to - from) * (i + 0.5)) / 20);
  };
  const seen = side(xs)
    .flatMap((x) => side(ys).map((y) => ({ x, y })))
    .filter((p) => insidePolygon(p, footprint))
    .flatMap((p) => ceilings.seenAt(p) ?? []);
  // A few centimetres over the edge are how it was drawn, not a step.
  const parts = [...new Set(seen)].filter(
    (c) => seen.filter((o) => o === c).length > seen.length * 0.05,
  );
  const ranges = parts.map((c) => heightRange(c.profile, footprint));
  const range = {
    min: Math.min(...ranges.map((r) => r.min)),
    max: Math.max(...ranges.map((r) => r.max)),
  };
  if (parts.length < 2 || range.max - range.min < 1) {
    return { cover, range: heightRange(cover.profile, footprint) };
  }
  return {
    cover: { profile: flatProfile(range.max), assumed: parts.some((c) => c.assumed) },
    range,
  };
}

/** A point well inside, also when the middle of the outline falls out of it (an L). */
function pointInside(polygon: readonly Vec2[]): Vec2 {
  const ring = area2(polygon) < 0 ? [...polygon].reverse() : polygon;
  let best = { size: 0, at: polygon[0] as Vec2 };
  try {
    for (const tri of triangulate(ring)) {
      const [a, b, c] = tri.map((i) => ring[i]) as [Vec2, Vec2, Vec2];
      const size = polygonArea([a, b, c]);
      if (size <= best.size) continue;
      best = { size, at: { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 } };
    }
  } catch {
    // An outline that crosses itself is told about when it is drawn.
  }
  return best.at;
}

const ELEMENT_NAME = {
  column: "El pilar",
  beam: "La viga",
  plinth: "La base",
  duct: "El ducto",
  counter: "El mesón",
} as const;

const ELEMENT_LOOK = {
  column: "column",
  beam: "column",
  plinth: "column",
  duct: "duct",
  counter: "counter",
} as const;

function elementSolids(element: Element, ceilings: Ceilings, warnings: SolidWarning[]): Solid[] {
  const first = element.path[0];
  const drop = (why: string): Solid[] => {
    warnings.push(skipped(ELEMENT_NAME[element.type], element.id, why));
    return [];
  };
  if (first === undefined) return drop("no tiene recorrido");
  const { section } = element;
  const floor = ceilings.floorAt(first);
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
    const z0 = floor + (first.z ?? element.base_z);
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
    if (range !== undefined && range.min <= z0) return drop("empieza más arriba que el cielo");
    const z1 = range?.max ?? plate.z1;
    if (z1 - z0 < 1) return drop("no tiene altura");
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
    const from: Vec3 = { x: a.x, y: a.y, z: floor + (a.z ?? element.base_z) };
    const to: Vec3 = { x: b.x, y: b.y, z: floor + (b.z ?? element.base_z) };
    const run = distance(from, to);
    if (run < 1 && Math.abs(to.z - from.z) < 1) continue;
    // A leg that turns goes on half a section, so the elbow has no notch.
    const before = i > 0;
    const after = i < last;
    out.push(solid(id, leg(from, to, run, section, before, after)));
  }
  return out.length > 0 ? out : drop("sus puntos están todos en el mismo lugar");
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
  const floor = ceilings.under(placed);
  const ceiling = heightAt(cover.profile, placed.position) - floor;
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
  if (floor === 0) return [...parts.solids];
  return parts.solids.map((s) => makeSolid({ ...s, shape: lifted(s.shape, floor) }));
}

function lifted(shape: Shape, by: number): Shape {
  if (shape.kind !== "prism") {
    const up = (p: Vec3): Vec3 => ({ ...p, z: p.z + by });
    return { ...shape, from: up(shape.from), to: up(shape.to) };
  }
  return {
    ...shape,
    z0: shape.z0 + by,
    z1: shape.z1 + by,
    ...(shape.top ? { top: raise(shape.top, by) } : {}),
    ...(shape.bottom ? { bottom: raise(shape.bottom, by) } : {}),
  };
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
  /** Its ceiling and the zones of ceiling inside it, by the id of what the plan names. */
  readonly ceilings: readonly string[];
  readonly floor_z: number;
  readonly height: number;
}

/** The biggest first: with nothing touched, "el piso" is the floor of that one. */
export function spacesOf(plan: PlanDoc, phase: Phase = "design"): SpaceInfo[] {
  const inner = new Map(interiorRooms(phaseDoc(plan, phase)).map((r) => [r.id, r.polygon]));
  const zones = byId(plan.ceilings).filter(
    (c) => (c.polygon?.length ?? 0) >= 3 && inPhase(c.state ?? "new", phase),
  );
  const spaces = roomsOf(plan, phase, []).map(({ room, id, floor_z, cover }) => {
    const inside = inner.get(room.id) ?? room.polygon;
    const name = plan.spaces[id]?.name;
    return {
      id,
      ...(name === undefined ? {} : { name }),
      inside,
      ceilings: [
        cover.entity,
        ...zones
          .filter((z) => insidePolygon(pointInside(z.polygon as Vec2[]), room.polygon))
          .map((z) => z.id),
      ],
      floor_z,
      height: heightRange(cover.profile, inside).min - floor_z,
    };
  });
  return spaces.sort((a, b) => polygonArea(b.inside) - polygonArea(a.inside));
}

/** The space a part of its floor is in. */
export function spacesOfFloor(spaces: readonly SpaceInfo[], floor: Solid): string[] {
  if (floor.shape.kind !== "prism") return [];
  const middle = pointInside(floor.shape.footprint);
  return spaces.filter((s) => insidePolygon(middle, s.inside)).map((s) => s.id);
}

/** Part of one face of a wall that looks into a space, in lengths along the axis from `a`. */
export interface Stretch {
  readonly space: string;
  readonly s0: number;
  readonly s1: number;
}

/**
 * What each face of each wall looks into, as `<wall id>:<face>`, in order along the wall. One wall can
 * run past two spaces: each of them paints only its part.
 */
export function wallStretches(plan: PlanDoc, phase: Phase = "design"): Map<string, Stretch[]> {
  const out = new Map<string, Stretch[]>();
  const rooms = roomsOf(plan, phase, []);
  for (const { room, id } of rooms) {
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
      const [p, q] = [from, to].map((v) => (v.x - wall.a.x) * dir.x + (v.y - wall.a.y) * dir.y) as [
        number,
        number,
      ];
      const stretches = out.get(key) ?? [];
      stretches.push({ space: id, s0: Math.min(p, q), s1: Math.max(p, q) });
      out.set(key, stretches);
    });
  }
  // A partition that ends in the middle of a room is not part of its outline, but it is in it.
  for (const wall of singles(byId(plan.walls).filter((w) => inPhase(w.kind, phase)))) {
    for (const face of ["left", "right"] as const) {
      const key = `${wall.id}:${face}`;
      const known = out.get(key) ?? [];
      out.set(key, [...known, ...insideOf(wall, face, known, rooms)]);
      out.get(key)?.sort((a, b) => a.s0 - b.s0);
      if (out.get(key)?.length === 0) out.delete(key);
    }
  }
  return out;
}

/** Parts of a face that are inside a room and that its outline does not count. */
function insideOf(
  wall: Wall,
  face: "left" | "right",
  known: readonly Stretch[],
  rooms: readonly RoomInfo[],
): Stretch[] {
  const length = distance(wall.a, wall.b);
  if (length <= SHORTEST) return [];
  const dir = alongWall(wall);
  const k = (wall.thickness / 2 + 5) * (face === "left" ? 1 : -1);
  const count = Math.max(1, Math.ceil(length / 50));
  const step = length / count;
  const out: Stretch[] = [];
  for (let i = 0; i < count; i += 1) {
    const s = (i + 0.5) * step;
    if (known.some((t) => s > t.s0 - 1 && s < t.s1 + 1)) continue;
    const p = { x: wall.a.x + dir.x * s - dir.y * k, y: wall.a.y + dir.y * s + dir.x * k };
    const space = rooms.find((r) => insidePolygon(p, r.room.polygon))?.id;
    if (space === undefined) continue;
    const last = out.at(-1);
    if (last?.space === space && Math.abs(last.s1 - i * step) < 1) {
      out[out.length - 1] = { ...last, s1: s + step / 2 };
    } else out.push({ space, s0: i * step, s1: s + step / 2 });
  }
  // Less than the thickness of a wall is the corner with the next one.
  return out.filter((t) => t.s1 - t.s0 > 150);
}

/**
 * Spaces that see each face of each wall, as `<wall id>:<face>`. Lets a finish given to the walls of
 * a space reach only the faces that look into it.
 */
export const wallSpaces = (plan: PlanDoc, phase: Phase = "design"): Map<string, string[]> =>
  new Map(
    [...wallStretches(plan, phase)].map(([key, all]) => [
      key,
      [...new Set(all.map((s) => s.space))],
    ]),
  );

/** Which spaces look at the point of a wall that was touched. */
export function spacesAt(
  plan: PlanDoc,
  hit: { readonly entity_id: string; readonly face?: string; readonly point: Vec2 },
  phase: Phase = "design",
): string[] {
  const wall = plan.walls[hit.entity_id];
  if (wall === undefined) return [];
  const all = wallStretches(plan, phase).get(`${hit.entity_id}:${hit.face ?? ""}`) ?? [];
  const dir = alongWall(wall);
  const s = (hit.point.x - wall.a.x) * dir.x + (hit.point.y - wall.a.y) * dir.y;
  const away = (t: Stretch): number => Math.max(t.s0 - s, s - t.s1, 0);
  const nearest = [...all].sort((p, q) => away(p) - away(q))[0];
  return nearest === undefined ? [] : [nearest.space];
}
