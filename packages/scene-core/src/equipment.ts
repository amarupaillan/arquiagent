import type { Equipment } from "@arquiagent/ops-schema";
import { classifyEquipment, type EquipmentKind } from "@arquiagent/plan-core";
import {
  displayCase,
  freezer,
  iceMachine,
  isChest,
  refrigeratedCounter,
  refrigerator,
} from "./equipment/cold.ts";
import {
  bainMarie,
  combiOven,
  convectionOven,
  fryer,
  griddle,
  grill,
  hood,
  range,
  salamander,
} from "./equipment/cooking.ts";
import { blastChiller } from "./equipment/chilling.ts";
import { createKit, place, shapeHash, type Kit } from "./equipment/kit.ts";
import { defaultSize } from "./equipment/sizes.ts";
import { applyComponent, type Made, materialSeen } from "./component/apply.ts";
import type { Bounds } from "./component/shape.ts";
import { joints } from "./component/joints.ts";
import { bin, counter, mixer, shelving, trayTrolley, wallShelf } from "./equipment/storage.ts";
import { waterFilter, waterSoftener } from "./equipment/water.ts";
import { wireShelving, wireWallShelf } from "./equipment/wire.ts";
import { furnishing } from "./equipment/furniture.ts";
import { dishwasher, handSink, sink } from "./equipment/washing.ts";
import { withMaterial } from "./hash.ts";
import type { Shape, Solid } from "./types.ts";

export { classifyEquipment, EQUIPMENT_KINDS, type EquipmentKind } from "@arquiagent/plan-core";
export { defaultSize, type DefaultSize } from "./equipment/sizes.ts";

const DRAW: Readonly<Record<EquipmentKind, (k: Kit) => void>> = {
  range,
  hood,
  sink,
  hand_sink: handSink,
  refrigerator,
  freezer,
  counter,
  refrigerated_counter: refrigeratedCounter,
  combi_oven: combiOven,
  convection_oven: convectionOven,
  fryer,
  griddle,
  grill,
  dishwasher,
  wall_shelf: wallShelf,
  shelving,
  display_case: displayCase,
  ice_machine: iceMachine,
  mixer,
  salamander,
  bain_marie: bainMarie,
  tray_trolley: trayTrolley,
  bin,
  blast_chiller: blastChiller,
  water_softener: waterSoftener,
  water_filter: waterFilter,
  wire_wall_shelf: wireWallShelf,
  wire_shelving: wireShelving,
  unknown: (k) => k.box("body", "unknown", [-k.W, k.W], [-k.D, k.D], [0, k.h]),
};

/** Pieces put together from posts or legs and levels. */
const JOINTED: ReadonlySet<EquipmentKind> = new Set(["shelving", "counter", "sink", "hand_sink"]);

/**
 * The piece as named simple solids, `<id>/<part>`, in plan axes. Parts say what it is, not which
 * model it is: they are drawn to be recognised, not measured.
 *
 * `assumed` names what the plan did not say and was filled in from `defaultSize` ("height",
 * "base_z", "mount"), or "kind" when the piece is not recognised. If it is not empty, every solid
 * is flagged.
 */
export function equipmentSolids(
  eq: Equipment,
  opts: { readonly hash?: (shape: Shape) => string } = {},
): { solids: Solid[]; assumed: string[] } {
  const { made, assumed, base } = drawEquipment(eq);
  const hash = opts.hash ?? shapeHash;
  const solids = made.parts.flatMap((from) =>
    (from.hidden ? [] : from.solids).map((part): Solid => {
      const material = materialSeen(from, part.look);
      const shape = place(part.shape, eq.position, eq.rotation, base);
      return {
        id: `${eq.id}/${part.name}`,
        entity: eq.id,
        entity_type: "equipment",
        state: eq.state ?? "new",
        shape,
        look: part.look,
        part: part.part,
        ...(material === undefined ? {} : { material }),
        assumed: assumed.length > 0 || from.assumed === true,
        hash: withMaterial(hash(shape), material),
      };
    }),
  );
  return { solids, assumed };
}

/** The piece part by part, in its own frame. */
export function drawEquipment(eq: Equipment): {
  made: Made;
  assumed: string[];
  base: number;
  /** Edges of the piece, in its own frame: what added parts are measured from. */
  frame: Bounds;
} {
  const kind = classifyEquipment(eq);
  const furniture = furnishing(eq);
  const usual = furniture?.usual ?? defaultSize(kind);
  const assumed: string[] = [];
  // A piece made from nothing has no kind to guess.
  const blank = eq.build?.blank === true;
  if (kind === "unknown" && !furniture && !blank) assumed.push("kind");

  // A chest freezer is a low one: its usual height is not that of an upright freezer.
  const usualHeight = kind === "freezer" && isChest(eq.label) ? 900 : usual.height;
  if (eq.height === undefined) assumed.push("height");
  // Standing on the floor already says where the base is.
  if (eq.base_z === undefined && eq.mount !== "floor") assumed.push("base_z");
  // Only a hood has another shape depending on what it hangs from.
  if (kind === "hood" && eq.mount === undefined) assumed.push("mount");

  const height = eq.height ?? usualHeight;
  const mount = eq.mount ?? usual.mount;
  const base = eq.base_z ?? baseFor(mount, usual);

  const kit = createKit(eq.label, { ...eq.footprint, h: height }, mount, eq.build, eq.component);
  if (!blank) (furniture?.draw ?? DRAW[kind])(kit);
  const { W, D, h, parts, counted } = kit;
  const frame = { x: [-W, W], y: [-D, D], z: [0, h] } as const;
  const all = !furniture && JOINTED.has(kind) ? [...parts, ...joints(parts)] : parts;
  return {
    made: applyComponent({ parts: all, frame, counted }, eq.component),
    assumed,
    base,
    frame,
  };
}

/** Lower edge when the plan only says what it is mounted on. */
function baseFor(
  mount: NonNullable<Equipment["mount"]>,
  usual: ReturnType<typeof defaultSize>,
): number {
  if (mount === usual.mount) return usual.base_z;
  if (mount === "floor") return 0;
  if (mount === "counter") return defaultSize("counter").height;
  return mount === "ceiling" ? defaultSize("hood").base_z : defaultSize("wall_shelf").base_z;
}
