import { z } from "zod";

import * as component from "./component.ts";
import * as entities from "./entities.ts";
import * as levels from "./floor-levels.ts";
import * as ops from "./ops.ts";
import { Op } from "./ops.ts";
import * as primitives from "./primitives.ts";
import * as services from "./services.ts";

/**
 * Nombres estables para los esquemas nombrados. Así el JSON Schema usa `$defs`
 * con nombre y los modelos Python generados tienen clases con nombre legible.
 */
const NAMED: ReadonlyArray<readonly [string, z.ZodType]> = [
  ["Id", primitives.Id],
  ["Pt", primitives.Pt],
  ["Vec", primitives.Vec],
  ["Size", primitives.Size],
  ["WallKind", primitives.WallKind],
  ["OpeningType", primitives.OpeningType],
  ["Swing", primitives.Swing],
  ["WallEnd", primitives.WallEnd],
  ["OpeningEdge", primitives.OpeningEdge],
  ["DimensionAnchor", primitives.DimensionAnchor],
  ["Ref", primitives.Ref],
  ["RefPoint", primitives.RefPoint],
  ["RefWallEnd", primitives.RefWallEnd],
  ["RefOpeningEdge", primitives.RefOpeningEdge],
  ["RefEquipment", primitives.RefEquipment],
  ["Surface", component.Surface],
  ["AxisSpan", component.AxisSpan],
  ["PartShape", component.PartShape],
  ["PartSpec", component.PartSpec],
  ["Component", component.Component],
  ["Wall", entities.Wall],
  ["Opening", entities.Opening],
  ["Soffit", entities.Soffit],
  ["Equipment", entities.Equipment],
  ["Dimension", entities.Dimension],
  ["Note", entities.Note],
  ["Attach", entities.Attach],
  ["Space", entities.Space],
  ["ProfilePoint", entities.ProfilePoint],
  ["Ceiling", entities.Ceiling],
  ["Element", entities.Element],
  ["Fact", entities.Fact],
  ["Finish", entities.Finish],
  ["FloorZone", entities.FloorZone],
  ["Luminaire", entities.Luminaire],
  ["Room", entities.Room],
  ["Underlay", entities.Underlay],
  ["WallPatch", ops.WallPatch],
  ["OpeningPatch", ops.OpeningPatch],
  ["SoffitPatch", ops.SoffitPatch],
  ["EquipmentPatch", ops.EquipmentPatch],
  ["SpacePatch", ops.SpacePatch],
  ["CeilingPatch", ops.CeilingPatch],
  ["ElementPatch", ops.ElementPatch],
  ["LevelPatch", ops.LevelPatch],
  ["WallAddOp", ops.WallAddOp],
  ["WallDeleteOp", ops.WallDeleteOp],
  ["WallMarkDemolishOp", ops.WallMarkDemolishOp],
  ["WallMoveOp", ops.WallMoveOp],
  ["WallSetOp", ops.WallSetOp],
  ["OpeningAddOp", ops.OpeningAddOp],
  ["OpeningSetOp", ops.OpeningSetOp],
  ["OpeningDeleteOp", ops.OpeningDeleteOp],
  ["SoffitAddOp", ops.SoffitAddOp],
  ["SoffitDeleteOp", ops.SoffitDeleteOp],
  ["EquipmentPlaceOp", ops.EquipmentPlaceOp],
  ["EquipmentMoveOp", ops.EquipmentMoveOp],
  ["EquipmentRemoveOp", ops.EquipmentRemoveOp],
  ["DimAddOp", ops.DimAddOp],
  ["DimSetOp", ops.DimSetOp],
  ["DimDeleteOp", ops.DimDeleteOp],
  ["NoteAddOp", ops.NoteAddOp],
  ["NoteDeleteOp", ops.NoteDeleteOp],
  ["SoffitSetOp", ops.SoffitSetOp],
  ["EquipmentSetOp", ops.EquipmentSetOp],
  ["OpeningMoveOp", ops.OpeningMoveOp],
  ["SpaceAddOp", ops.SpaceAddOp],
  ["SpaceSetOp", ops.SpaceSetOp],
  ["SpaceDeleteOp", ops.SpaceDeleteOp],
  ["CeilingAddOp", ops.CeilingAddOp],
  ["CeilingSetOp", ops.CeilingSetOp],
  ["CeilingDeleteOp", ops.CeilingDeleteOp],
  ["LevelSetOp", ops.LevelSetOp],
  ["ElementAddOp", ops.ElementAddOp],
  ["ElementSetOp", ops.ElementSetOp],
  ["ElementDeleteOp", ops.ElementDeleteOp],
  ["FactSetOp", ops.FactSetOp],
  ["ServiceKind", services.ServiceKind],
  ["EquipmentNeed", services.EquipmentNeed],
  ["ServicePoint", services.ServicePoint],
  ["ServiceRun", services.ServiceRun],
  ["FloorLevel", levels.FloorLevel],
  ["ServicePatch", ops.ServicePatch],
  ["FloorLevelPatch", ops.FloorLevelPatch],
  ["ServiceAddOp", ops.ServiceAddOp],
  ["ServiceSetOp", ops.ServiceSetOp],
  ["ServiceDeleteOp", ops.ServiceDeleteOp],
  ["FloorLevelAddOp", ops.FloorLevelAddOp],
  ["FloorLevelSetOp", ops.FloorLevelSetOp],
  ["FloorLevelDeleteOp", ops.FloorLevelDeleteOp],
  ["FinishSetOp", ops.FinishSetOp],
  ["FinishClearOp", ops.FinishClearOp],
  ["ZoneAddOp", ops.ZoneAddOp],
  ["ZoneDeleteOp", ops.ZoneDeleteOp],
  ["LuminairePatch", ops.LuminairePatch],
  ["LightAddOp", ops.LightAddOp],
  ["LightSetOp", ops.LightSetOp],
  ["LightDeleteOp", ops.LightDeleteOp],
];

const registry = z.registry<{ id: string }>();
for (const [id, schema] of NAMED) {
  registry.add(schema, { id });
}

/** Genera el JSON Schema (draft 2020-12) de la unión `Op`. Determinista. */
export function buildOpJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(Op, {
    target: "draft-2020-12",
    metadata: registry,
    unrepresentable: "throw",
  }) as Record<string, unknown>;
  const defs = (schema.$defs ?? {}) as Record<string, Record<string, unknown>>;
  // "No vacío" no es expresable como tipo en Pydantic; se declara aquí para los consumidores del JSON Schema.
  for (const name of Object.keys(defs).filter((key) => key.endsWith("Patch"))) {
    const def = defs[name];
    if (def !== undefined) def.minProperties = 1;
  }
  return { ...schema, title: "Op" };
}
