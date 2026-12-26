/**
 * What goes into an IFC file, as plain data: `cad_worker.ifc_export` only writes it down. The geometry
 * is the same as the 3D model, in millimetres with z up and y pointing away from the person (the plan
 * draws y downwards). Walls, their openings and flat slabs go as extrusions, so that a BIM program
 * reads elements and not loose triangles; the rest goes as meshes. A manufacturer's 3D file never goes
 * in: equipment has its generic shape. See docs/partes/bim-ifc.md.
 */
import { partSpec } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import { meshSolid } from "./mesh.ts";
import { alongProfile, heightAtU } from "./profile.ts";
import { planSolids, spacesOf } from "./solids.ts";
import type { EntityType, PrismShape, Solid, Vec2 } from "./types.ts";

export interface IfcMesh {
  /** x, y, z, mm. */
  readonly points: readonly (readonly [number, number, number])[];
  /** Indexes into `points`, anticlockwise seen from outside. */
  readonly triangles: readonly (readonly [number, number, number])[];
}

export interface IfcProps {
  readonly IdArquiAgent: string;
  readonly Provisional: boolean;
  /** Where the facts of this piece came from. Empty when nobody recorded it. */
  readonly Origen: string;
  /** The least sure of those facts: `assumed`, `read`, `verified`, or empty. */
  readonly Certeza: string;
  readonly Marca?: string;
  readonly Modelo?: string;
  /** Revestimiento o pintura de un muro. Sin espesor: no se sabe. */
  readonly Terminacion?: string;
}

type Point = readonly [number, number];

/** A vertical extrusion: `outline` goes up from `z0` to `z1`. */
export interface IfcPrism {
  readonly outline: readonly Point[];
  readonly z0: number;
  readonly z1: number;
}

export interface IfcVoid {
  readonly id: string;
  /** Along the axis, from `a`. */
  readonly s0: number;
  readonly s1: number;
  readonly z0: number;
  readonly z1: number;
}

export interface IfcWall {
  readonly a: Point;
  readonly b: Point;
  readonly thickness: number;
  readonly material: string;
  readonly z0: number;
  /** Flat top: the outline with its corners resolved, extruded up to `z1`. */
  readonly outline: readonly Point[];
  readonly z1: number;
  /**
   * Sloped or vaulted top: the side view, `[along the axis, height]`, extruded across the thickness.
   * Its ends are square.
   */
  readonly elevation?: readonly Point[];
  readonly openings: readonly IfcVoid[];
}

export interface IfcItem {
  readonly id: string;
  readonly ifcClass: string;
  readonly name: string;
  /** Empty when the piece goes as `wall` or `prisms`. */
  readonly meshes: readonly IfcMesh[];
  readonly wall?: IfcWall;
  readonly prisms?: readonly IfcPrism[];
  readonly props: IfcProps;
}

export interface IfcSpace {
  readonly id: string;
  readonly name: string;
  readonly footprint: readonly (readonly [number, number])[];
  readonly floor_z: number;
  readonly height: number;
}

export interface IfcJob {
  readonly planId: string;
  readonly title: { readonly company: string; readonly name: string; readonly version: number };
  readonly spaces: readonly IfcSpace[];
  readonly items: readonly IfcItem[];
}

/** Brand and model of the library product a piece is, when it is known. */
export interface IfcProduct {
  readonly brand: string | null;
  readonly model: string | null;
}

const ELEMENT_CLASS = {
  column: "IfcColumn",
  beam: "IfcBeam",
  duct: "IfcDuctSegment",
  counter: "IfcBuildingElementProxy",
  plinth: "IfcBuildingElementProxy",
} as const;

const OPENING_CLASS = {
  door: "IfcDoor",
  window: "IfcWindow",
  pass: "IfcBuildingElementProxy",
} as const;

const NAMES: Record<EntityType, string> = {
  wall: "Muro",
  opening: "Vano",
  floor: "Piso",
  ceiling: "Cielo",
  soffit: "Cenefa",
  equipment: "Equipo",
  element: "Elemento",
  light: "Luminaria",
};

function classOf(plan: PlanDoc, { entity, entity_type }: Solid): string {
  if (entity_type === "wall") return "IfcWall";
  if (entity_type === "floor") return "IfcSlab";
  if (entity_type === "ceiling" || entity_type === "soffit") return "IfcCovering";
  if (entity_type === "light") return "IfcLightFixture";
  if (entity_type === "opening") {
    return OPENING_CLASS[plan.openings[entity]?.type ?? "pass"];
  }
  if (entity_type === "element") {
    const type = plan.elements[entity]?.type;
    return type ? ELEMENT_CLASS[type] : "IfcBuildingElementProxy";
  }
  // Equipment has no connections yet, so it is not a distribution element.
  return plan.equipment[entity]?.group === "furniture" ? "IfcFurniture" : "IfcBuildingElementProxy";
}

/**
 * The plan draws y downwards, so y is mirrored. The triangles of a mesh are wound for that mirrored
 * frame already (`meshVolume` measures them in it): their order stays.
 */
function meshOf(solid: Solid): IfcMesh {
  const { positions, indices } = meshSolid(solid);
  const round = (n: number): number => Math.round(n * 1000) / 1000 || 0;
  const points = Array.from({ length: positions.length / 3 }, (_, i) => {
    const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    return [round(x as number), round(-(y as number)), round(z as number)] as const;
  });
  const triangles = Array.from({ length: indices.length / 3 }, (_, t) => {
    const [a, b, c] = [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]];
    return [a as number, b as number, c as number] as const;
  });
  return { points, triangles };
}

const mirror = (p: Vec2): Point => [p.x, -p.y || 0];

/** A wall, as the axis, section and holes a BIM program understands. */
function wallOf(plan: PlanDoc, entity: string, shape: PrismShape): IfcWall | undefined {
  const { axis } = shape;
  if (axis === undefined) return undefined;
  const length = Math.hypot(axis.b.x - axis.a.x, axis.b.y - axis.a.y);
  const d = { x: (axis.b.x - axis.a.x) / length, y: (axis.b.y - axis.a.y) / length };
  const wall = plan.walls[entity];
  const made = {
    a: mirror(axis.a),
    b: mirror(axis.b),
    thickness: axis.thickness,
    // La capa tiene todo el espesor: es de lo construido, no de lo que lo cubre.
    material: partSpec(wall?.component, "core").material ?? "Muro",
    z0: shape.z0,
    z1: shape.z1,
    outline: shape.footprint.map(mirror),
    openings: shape.cuts ?? [],
  };
  const { top } = shape;
  if (top === undefined) return made;
  const along = shape.footprint.map((p) => (p.x - axis.a.x) * d.x + (p.y - axis.a.y) * d.y);
  const [from, to] = [Math.min(...along), Math.max(...along)];
  const u0 = alongProfile(top, axis.a);
  const rate = d.x * top.dir.x + d.y * top.dir.y;
  // The breaks of the ceiling that fall on this wall.
  const breaks =
    Math.abs(rate) < 1e-9
      ? []
      : top.points.map((p) => (p.u - u0) / rate).filter((s) => s > from + 0.5 && s < to - 0.5);
  const stations = [from, ...breaks.sort((p, q) => p - q), to];
  const elevation: Point[] = [
    [from, shape.z0],
    [to, shape.z0],
    ...stations.reverse().map((s): Point => [s, heightAtU(top, u0 + rate * s)]),
  ];
  return { ...made, elevation };
}

/** Plain slabs as extrusions. Anything sloped or with a worked edge stays a mesh. */
function prismsOf(solids: readonly Solid[]): IfcPrism[] | undefined {
  const prisms: IfcPrism[] = [];
  for (const { shape } of solids) {
    if (shape.kind !== "prism" || shape.top || shape.bottom || shape.bevel || shape.cuts) {
      return undefined;
    }
    prisms.push({ outline: shape.footprint.map(mirror), z0: shape.z0, z1: shape.z1 });
  }
  return prisms;
}

/** Lo que cubre un muro: su revestimiento, o su pintura. */
function finishOf(plan: PlanDoc, id: string): string | undefined {
  const component = plan.walls[id]?.component;
  const of = (part: string): string | undefined => {
    const spec = component?.parts[part];
    return spec === undefined || spec.hidden === true ? undefined : spec.material;
  };
  return of("cladding") ?? of("paint");
}

function factsOf(plan: PlanDoc, id: string): Pick<IfcProps, "Origen" | "Certeza"> {
  const facts = Object.entries(plan.facts)
    .filter(([key]) => key.startsWith(`${id}.`))
    .map(([, fact]) => fact);
  const certainty = (["assumed", "read", "verified"] as const).find((sure) =>
    facts.some((fact) => fact.sure === sure),
  );
  return {
    Origen: [...new Set(facts.map((fact) => fact.source))].sort().join(", "),
    Certeza: certainty ?? "",
  };
}

export function ifcJob(
  plan: PlanDoc,
  planId: string,
  title: IfcJob["title"],
  products: ReadonlyMap<string, IfcProduct> = new Map(),
): IfcJob {
  const spaces = spacesOf(plan, "design").map((space, index): IfcSpace => ({
    id: space.id,
    name: space.name ?? `Recinto ${index + 1}`,
    footprint: space.inside.map((p: Vec2) => [p.x, -p.y || 0] as const),
    floor_z: space.floor_z,
    height: space.height,
  }));
  const byEntity = new Map<string, Solid[]>();
  for (const solid of planSolids(plan, { phase: "design" }).solids) {
    const key = `${solid.entity_type}:${solid.entity}`;
    const found = byEntity.get(key);
    if (found) found.push(solid);
    else byEntity.set(key, [solid]);
  }
  const items = [...byEntity.values()].map((solids): IfcItem => {
    const first = solids[0] as Solid;
    const { entity, entity_type } = first;
    const piece = entity_type === "equipment" ? plan.equipment[entity] : undefined;
    const element = entity_type === "element" ? plan.elements[entity] : undefined;
    const product = piece?.catalog_id ? products.get(piece.catalog_id) : undefined;
    const facts = factsOf(plan, entity);
    // A floor and its space share an id: the floor is the derived one.
    // Lo mismo con lo agregado a un muro (un desagüe, una ventilación) y su muro.
    const onWall = entity_type === "element" && element === undefined && entity in plan.walls;
    const id = entity_type === "floor" ? `${entity}:floor` : onWall ? `${entity}:extras` : entity;
    const finish = entity_type === "wall" ? finishOf(plan, entity) : undefined;
    const room = spaces.find((space) => space.id === entity)?.name;
    const wall =
      entity_type === "wall" && first.shape.kind === "prism"
        ? wallOf(plan, entity, first.shape)
        : undefined;
    const slab = ["floor", "ceiling", "soffit"].includes(entity_type);
    const prisms = slab ? prismsOf(solids) : undefined;
    return {
      id,
      ifcClass: classOf(plan, first),
      name:
        piece?.label ??
        element?.label ??
        (onWall
          ? "Agregado a un muro"
          : room
            ? `${NAMES[entity_type]} de ${room}`
            : NAMES[entity_type]),
      meshes: wall || prisms ? [] : solids.map(meshOf),
      ...(wall ? { wall } : {}),
      ...(prisms ? { prisms } : {}),
      props: {
        IdArquiAgent: id,
        Provisional:
          piece?.provisional === true ||
          solids.some((solid) => solid.assumed) ||
          facts.Certeza === "assumed",
        ...facts,
        ...(product?.brand ? { Marca: product.brand } : {}),
        ...(product?.model ? { Modelo: product.model } : {}),
        ...(finish ? { Terminacion: finish } : {}),
      },
    };
  });
  return { planId, title, spaces, items };
}
