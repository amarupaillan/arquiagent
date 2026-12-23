import type { Equipment } from "@arquiagent/ops-schema";
import type { EquipmentKind } from "@arquiagent/plan-core";

export interface DefaultSize {
  /** Millimetres. */
  readonly height: number;
  /** Lower edge over the finished floor. */
  readonly base_z: number;
  readonly mount: NonNullable<Equipment["mount"]>;
}

const floor = (height: number): DefaultSize => ({ height, base_z: 0, mount: "floor" });
const wall = (height: number, base_z: number): DefaultSize => ({ height, base_z, mount: "wall" });

const SIZES: Readonly<Record<EquipmentKind, DefaultSize>> = {
  range: floor(900),
  hood: wall(500, 2000),
  sink: floor(900),
  hand_sink: wall(500, 600),
  refrigerator: floor(2000),
  freezer: floor(2000),
  counter: floor(900),
  refrigerated_counter: floor(900),
  combi_oven: floor(1800),
  convection_oven: floor(1500),
  fryer: floor(900),
  griddle: floor(900),
  grill: floor(900),
  dishwasher: floor(1500),
  wall_shelf: wall(400, 1500),
  shelving: floor(1800),
  display_case: floor(1300),
  ice_machine: floor(1600),
  mixer: floor(1300),
  salamander: wall(450, 1500),
  bain_marie: floor(900),
  tray_trolley: floor(1700),
  bin: floor(700),
  blast_chiller: floor(1600),
  water_softener: floor(1100),
  water_filter: wall(500, 1000),
  wire_wall_shelf: wall(400, 1500),
  wire_shelving: floor(1800),
  unknown: floor(900),
};

/**
 * Typical height, base and mount of a kind, ONLY so that a piece can be drawn when the plan does
 * not say them. They are display defaults written by us: they come from no data sheet, they are not
 * technical data and must never reach a quote, a data sheet or an installation drawing. Any solid
 * that uses one is flagged `assumed: true` until a person confirms it.
 */
export function defaultSize(kind: EquipmentKind): DefaultSize {
  return SIZES[kind];
}
