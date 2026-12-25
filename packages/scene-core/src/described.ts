import type { PlanDoc } from "@arquiagent/plan-contract";

import { type Patch, patchContext, solidPatches, spacesSeenBy } from "./patches.ts";
import { insidePolygon } from "./polygon.ts";
import type { Material, SceneDoc } from "./scene.ts";
import { planSolids, type SpaceInfo, spacesOf } from "./solids.ts";
import type { Phase, Solid, SolidWarning } from "./types.ts";

/** What one part of a piece is made of, to be read by a person. */
export interface PartFinish {
  /** Spanish: "Cubierta", "Tiradores", "Lado de Cocina". Empty: the piece is of one thing. */
  readonly part: string;
  readonly material: Material;
  /** Nobody chose it: it is only how such a piece usually is. */
  readonly assumed: boolean;
  /** Where a finish has to be put to change this part. */
  readonly targets: readonly string[];
  /** Square metres that show, to say first what is seen most. */
  readonly area: number;
}

/** Names of the parts that `equipment/` and the openings draw. The side it is on does not count. */
const PARTS: Readonly<Record<string, string>> = {
  apron: "Faldón",
  back: "Respaldo",
  badge: "Placa de marca",
  bar: "Barras",
  base: "Base",
  basket: "Canastillos",
  bin: "Depósito",
  body: "Cuerpo",
  bowl: "Taza",
  bracket: "Soportes",
  burner: "Quemadores",
  cable: "Cable",
  column: "Columna",
  cooktop: "Encimera",
  door: "Puertas",
  drawer: "Cajones",
  duct: "Ducto",
  element: "Resistencias",
  faucet: "Grifería",
  filter: "Filtros",
  frame: "Marco",
  gasket: "Sellos",
  glass: "Vidrio",
  grate: "Parrillas",
  grille: "Rejilla",
  grip: "Manillas",
  guard: "Bordes",
  gutter: "Canaleta",
  handle: "Tiradores",
  head: "Cabezal",
  hood: "Capota",
  knob: "Perillas",
  leaf: "Hoja",
  leg: "Patas",
  legs: "Patas",
  pot: "Macetero",
  foliage: "Hojas",
  lid: "Tapa",
  lip: "Borde",
  mullion: "Marco",
  pan: "Bandejas",
  panel: "Panel de mandos",
  plate: "Plancha",
  plinth: "Zócalo",
  post: "Parantes",
  rack: "Rejillas",
  rail: "Riel",
  rim: "Borde",
  screen: "Pantalla",
  shelf: "Repisas",
  side: "Costados",
  skirt: "Faldón",
  slat: "Rejilla",
  splash: "Respaldo",
  splashback: "Respaldo",
  table: "Mesa",
  tap: "Grifería",
  threshold: "Umbral",
  top: "Cubierta",
  tray: "Bandejas",
  vent: "Ventilación",
  wheel: "Ruedas",
  window: "Vidrio",
};

/** "top_front~2" is a "top". What has no name of its own goes with the rest of the piece. */
function partOf(solid: Solid): string {
  const own = solid.id.slice(solid.entity.length + 1);
  const word = /^[a-z]+/.exec(own)?.[0] ?? "";
  // The bottom of a sink is darker than its sides: two rows with the same name would not be understood.
  if (own === "bowl_foot") return "Base";
  if (word === "bowl" && solid.look === "steel_dark") return "Fondo de la taza";
  return Object.hasOwn(PARTS, word) ? (PARTS[word] as string) : own === "" ? "" : "Otras partes";
}

export interface Described {
  readonly solids: readonly Solid[];
  readonly spaces: readonly SpaceInfo[];
  readonly warnings: readonly SolidWarning[];
  /** Parts of a piece, or the floor, walls and ceiling of a space. Empty: it is not drawn. */
  finishesOf(id: string): readonly PartFinish[];
}

/**
 * What everything in the plan is made of, read from the same surfaces that are drawn: a finish put
 * on a part, a side or a whole space is told where it is seen.
 */
export function describePlan(plan: PlanDoc, scene: SceneDoc, phase: Phase = "design"): Described {
  const { solids, warnings } = planSolids(plan, { phase });
  const spaces = spacesOf(plan, phase);
  const context = patchContext(plan, phase);
  const drawn = new Map<string, readonly Patch[]>();
  const patchesOf = (solid: Solid): readonly Patch[] => {
    const known = drawn.get(solid.id);
    if (known !== undefined) return known;
    const made = solidPatches(solid, scene, context);
    drawn.set(solid.id, made);
    return made;
  };
  const nameOf = (space: string | undefined): string =>
    space === undefined ? "Lado de afuera" : `Lado de ${plan.spaces[space]?.name ?? "un recinto"}`;

  const seenBy = (solid: Solid, face: Patch["face"], space: string): boolean =>
    spacesSeenBy(context, solid, face).includes(space);

  const finishesOf = (id: string): PartFinish[] => {
    const found = new Map<string, { row: PartFinish; targets: Set<string> }>();
    const space = spaces.find((s) => s.id === id);
    const add = (part: string, patch: Patch, usual: string): void => {
      // A finish put on something smaller wins over the usual target: to change it, it has to be there.
      const smaller = space !== undefined || patch.target?.includes(":");
      const target = (smaller ? patch.target : undefined) ?? usual;
      const key = `${part}|${patch.material.key}|${patch.material.name}|${patch.assumed}`;
      const old = found.get(key);
      const targets = (old?.targets ?? new Set<string>()).add(target);
      const area = (old?.row.area ?? 0) + areaOf(patch.position);
      const row = { part, material: patch.material, assumed: patch.assumed, area, targets: [] };
      found.set(key, { row, targets });
    };
    for (const solid of solids) {
      const sides = solid.entity_type === "wall" || solid.entity_type === "ceiling";
      if (solid.entity !== id && !sides && space === undefined) continue;
      for (const patch of patchesOf(solid)) {
        const { face } = patch;
        if (patch.cut !== undefined) {
          if (patch.cut === id) add("Canto del vano", patch, `${id}:reveal`);
          continue;
        }
        const wall = solid.entity_type === "wall" && (face === "left" || face === "right");
        if (space !== undefined) {
          // Only the stretch of the wall that looks into this space.
          const sees = wall ? seenThere(patch, spaces) === id : seenBy(solid, face, id);
          if (!sees) continue;
          if (solid.entity_type === "floor" && face === "top") {
            const zone = plan.zones?.[patch.target ?? ""] !== undefined;
            add(zone ? "Zona del piso" : "Piso", patch, `${id}:floor`);
          }
          if (solid.entity_type === "ceiling" && face === "bottom") {
            add("Cielo", patch, solid.entity === id ? `${id}:ceiling` : `${solid.entity}:bottom`);
          }
          if (wall) add("Muros", patch, `${id}:walls`);
        } else if (solid.entity === id) {
          if (solid.entity_type !== "wall") add(partOf(solid), patch, solid.id);
          else if (wall) add(nameOf(seenThere(patch, spaces)), patch, `${solid.id}:${face}`);
        }
      }
    }
    const order = ["Piso", "Zona del piso", "Muros", "Cielo"];
    return [...found.values()]
      .map(({ row, targets }) => ({ ...row, targets: [...targets] }))
      .sort((a, b) =>
        space === undefined
          ? b.area - a.area
          : order.indexOf(a.part) - order.indexOf(b.part) || b.area - a.area,
      );
  };
  return { solids, spaces, warnings, finishesOf };
}

/** The space in front of a piece of wall. */
function seenThere(patch: Patch, spaces: readonly SpaceInfo[]): string | undefined {
  const { position, normal } = patch;
  let [x, y] = [0, 0];
  const count = position.length / 3;
  for (let i = 0; i < position.length; i += 3) {
    x += (position[i] as number) / count;
    y += (position[i + 2] as number) / count;
  }
  const front = {
    x: (x + (normal[0] ?? 0) * 0.03) * 1000,
    y: (y + (normal[2] ?? 0) * 0.03) * 1000,
  };
  return spaces.find((s) => insidePolygon(front, s.inside))?.id;
}

function areaOf(position: Float32Array): number {
  let sum = 0;
  for (let i = 0; i + 8 < position.length; i += 9) {
    const at = (k: number): number => position[i + k] as number;
    const [ax, ay, az] = [at(3) - at(0), at(4) - at(1), at(5) - at(2)];
    const [bx, by, bz] = [at(6) - at(0), at(7) - at(1), at(8) - at(2)];
    sum += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
  }
  return sum;
}
