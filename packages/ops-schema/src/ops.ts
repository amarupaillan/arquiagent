import { z } from "zod";

import {
  Ceiling,
  Dimension,
  Element,
  Equipment,
  Fact,
  FactKey,
  Finish,
  FloorZone,
  Luminaire,
  Note,
  Opening,
  Soffit,
  Space,
  TargetKey,
  Wall,
} from "./entities.ts";
import { FloorLevel } from "./floor-levels.ts";
import { LIMITS } from "./limits.ts";
import {
  boundedMm,
  DimensionAnchor,
  Hinge,
  Id,
  OpeningType,
  Pt,
  Ref,
  Rotation,
  Size,
  Swing,
  Vec,
  WallKind,
} from "./primitives.ts";
import { ServicePoint } from "./services.ts";

/** Parche no vacío de una entidad: nunca cambia `id`. */
const nonEmpty = <T extends z.ZodType>(schema: T) =>
  schema.refine(
    (patch) => Object.keys(patch as object).length > 0,
    "el parche no puede estar vacío",
  );

/** Campo opcional de una entidad dentro de un parche: sin él no cambia; con `null` se borra. */
const clearable = <T extends z.ZodType>(field: z.ZodOptional<T>) =>
  field.unwrap().nullable().optional();

export const WallPatch = nonEmpty(
  z.strictObject({
    a: Pt.optional(),
    b: Pt.optional(),
    thickness: Wall.shape.thickness.optional(),
    height: clearable(Wall.shape.height),
    kind: WallKind.optional(),
    component: clearable(Wall.shape.component),
  }),
);

export const OpeningPatch = nonEmpty(
  z.strictObject({
    wall_id: Id.optional(),
    offset: Opening.shape.offset.optional(),
    width: Opening.shape.width.optional(),
    type: OpeningType.optional(),
    swing: clearable(Opening.shape.swing),
    hinge: clearable(Opening.shape.hinge),
    leaf: clearable(Opening.shape.leaf),
    sill: clearable(Opening.shape.sill),
    head: clearable(Opening.shape.head),
    state: clearable(Opening.shape.state),
    component: clearable(Opening.shape.component),
  }),
);

export const SoffitPatch = nonEmpty(
  z.strictObject({
    polygon: Soffit.shape.polygon.optional(),
    drop: Soffit.shape.drop.optional(),
    depth: clearable(Soffit.shape.depth),
    edge: clearable(Soffit.shape.edge),
    state: clearable(Soffit.shape.state),
    attach: clearable(Soffit.shape.attach),
  }),
);

/** `provisional` no se escribe: sale de tener o no `catalog_id`. */
export const EquipmentPatch = nonEmpty(
  z.strictObject({
    label: Equipment.shape.label.optional(),
    catalog_id: clearable(Equipment.shape.catalog_id),
    footprint: Size.optional(),
    height: clearable(Equipment.shape.height),
    base_z: clearable(Equipment.shape.base_z),
    mount: clearable(Equipment.shape.mount),
    category: clearable(Equipment.shape.category),
    state: clearable(Equipment.shape.state),
    moved_from: clearable(Equipment.shape.moved_from),
    attach: clearable(Equipment.shape.attach),
    build: clearable(Equipment.shape.build),
    needs: clearable(Equipment.shape.needs),
    component: clearable(Equipment.shape.component),
    library_id: clearable(Equipment.shape.library_id),
  }),
);

export const SpacePatch = nonEmpty(
  z.strictObject({
    name: Space.shape.name.optional(),
    use: clearable(Space.shape.use),
    anchor: Pt.optional(),
    floor_z: clearable(Space.shape.floor_z),
  }),
);

export const CeilingPatch = nonEmpty(
  z.strictObject({
    space_id: clearable(Ceiling.shape.space_id),
    polygon: clearable(Ceiling.shape.polygon),
    shape: Ceiling.shape.shape.optional(),
    thickness: clearable(Ceiling.shape.thickness),
    state: clearable(Ceiling.shape.state),
  }),
);

export const ElementPatch = nonEmpty(
  z.strictObject({
    type: Element.shape.type.optional(),
    label: clearable(Element.shape.label),
    path: Element.shape.path.optional(),
    section: Element.shape.section.optional(),
    base_z: Element.shape.base_z.optional(),
    height: clearable(Element.shape.height),
    state: clearable(Element.shape.state),
  }),
);

export const ServicePatch = nonEmpty(
  z.strictObject({
    service: ServicePoint.shape.service.optional(),
    host: ServicePoint.shape.host.optional(),
    run: clearable(ServicePoint.shape.run),
    equipment_ids: ServicePoint.shape.equipment_ids.optional(),
    label: clearable(ServicePoint.shape.label),
    state: clearable(ServicePoint.shape.state),
  }),
);

export const FloorLevelPatch = nonEmpty(
  z.strictObject({
    polygon: FloorLevel.shape.polygon.optional(),
    name: clearable(FloorLevel.shape.name),
    shape: FloorLevel.shape.shape.optional(),
  }),
);

export const LevelPatch = nonEmpty(
  z.strictObject({
    ceiling_h: boundedMm(LIMITS.ceilingHeightMm.min, LIMITS.ceilingHeightMm.max)
      .nullable()
      .optional(),
  }),
);

const wallThickness = boundedMm(LIMITS.wallThicknessMm.min, LIMITS.wallThicknessMm.max);

// ---------- Muros ----------

export const WallAddOp = z.strictObject({
  op: z.literal("wall.add"),
  id: Id.optional(),
  a: Pt,
  b: Pt,
  thickness: wallThickness,
  kind: WallKind.optional(),
});

export const WallDeleteOp = z.strictObject({ op: z.literal("wall.delete"), id: Id });
export const WallMarkDemolishOp = z.strictObject({ op: z.literal("wall.mark_demolish"), id: Id });
export const WallMoveOp = z.strictObject({ op: z.literal("wall.move"), id: Id, delta: Vec });
export const WallSetOp = z.strictObject({
  op: z.literal("wall.set"),
  id: Id,
  patch: WallPatch,
});

// ---------- Vanos ----------

export const OpeningAddOp = z.strictObject({
  op: z.literal("opening.add"),
  id: Id.optional(),
  wall_id: Id,
  offset: boundedMm(0, LIMITS.coordAbsMm),
  width: boundedMm(LIMITS.openingWidthMm.min, LIMITS.openingWidthMm.max),
  type: OpeningType,
  swing: Swing.optional(),
  hinge: Hinge.optional(),
  leaf: Opening.shape.leaf,
  sill: Opening.shape.sill,
  head: Opening.shape.head,
  state: Opening.shape.state,
});

/** Cambia el vano de lugar o de muro sin cambiarle el id. */
export const OpeningMoveOp = z.strictObject({
  op: z.literal("opening.move"),
  id: Id,
  wall_id: Id,
  offset: Opening.shape.offset,
});

export const OpeningSetOp = z.strictObject({
  op: z.literal("opening.set"),
  id: Id,
  patch: OpeningPatch,
});

export const OpeningDeleteOp = z.strictObject({ op: z.literal("opening.delete"), id: Id });

// ---------- Cenefas ----------

export const SoffitAddOp = z.strictObject({
  op: z.literal("soffit.add"),
  id: Id.optional(),
  polygon: Soffit.shape.polygon,
  drop: Soffit.shape.drop,
  depth: Soffit.shape.depth,
  state: Soffit.shape.state,
  edge: Soffit.shape.edge,
  attach: Soffit.shape.attach,
});

export const SoffitSetOp = z.strictObject({
  op: z.literal("soffit.set"),
  id: Id,
  patch: SoffitPatch,
});

export const SoffitDeleteOp = z.strictObject({ op: z.literal("soffit.delete"), id: Id });

// ---------- Equipos ----------

export const EquipmentPlaceOp = z.strictObject({
  op: z.literal("equipment.place"),
  id: Id.optional(),
  label: Equipment.shape.label,
  catalog_id: Id.optional(),
  position: Pt,
  rotation: Rotation,
  footprint: Size.optional(),
  height: Equipment.shape.height,
  base_z: Equipment.shape.base_z,
  mount: Equipment.shape.mount,
  category: Equipment.shape.category,
  state: Equipment.shape.state,
  moved_from: Equipment.shape.moved_from,
  attach: Equipment.shape.attach,
  build: Equipment.shape.build,
  needs: Equipment.shape.needs,
  component: Equipment.shape.component,
  library_id: Equipment.shape.library_id,
});

export const EquipmentSetOp = z.strictObject({
  op: z.literal("equipment.set"),
  id: Id,
  patch: EquipmentPatch,
});

export const EquipmentMoveOp = z.strictObject({
  op: z.literal("equipment.move"),
  id: Id,
  position: Pt,
  rotation: Rotation.optional(),
});

export const EquipmentRemoveOp = z.strictObject({ op: z.literal("equipment.remove"), id: Id });

// ---------- Cotas ----------

export const DimAddOp = z.strictObject({
  op: z.literal("dim.add"),
  id: Id.optional(),
  from: Ref,
  to: Ref,
  offset: Dimension.shape.offset.optional(),
  value_override: Dimension.shape.value_override,
});

export const DimSetOp = z.strictObject({
  op: z.literal("dim.set"),
  id: Id,
  value: boundedMm(LIMITS.dimensionValueMm.min, LIMITS.dimensionValueMm.max),
  anchor: DimensionAnchor,
});

export const DimDeleteOp = z.strictObject({ op: z.literal("dim.delete"), id: Id });

// ---------- Notas ----------

export const NoteAddOp = z.strictObject({
  op: z.literal("note.add"),
  id: Id.optional(),
  position: Pt,
  text: Note.shape.text,
  stroke_ids: Note.shape.stroke_ids.optional(),
});

export const NoteDeleteOp = z.strictObject({ op: z.literal("note.delete"), id: Id });

// ---------- Recintos, cielos y altura general ----------

export const SpaceAddOp = z.strictObject({
  op: z.literal("space.add"),
  id: Id.optional(),
  name: Space.shape.name,
  use: Space.shape.use,
  anchor: Pt,
  floor_z: Space.shape.floor_z,
});
export const SpaceSetOp = z.strictObject({ op: z.literal("space.set"), id: Id, patch: SpacePatch });
export const SpaceDeleteOp = z.strictObject({ op: z.literal("space.delete"), id: Id });

/** Cubre un recinto (`space_id`), una zona (`polygon`) o los dos; sin ninguno, `apply` lo rechaza. */
export const CeilingAddOp = z.strictObject({
  op: z.literal("ceiling.add"),
  id: Id.optional(),
  space_id: Ceiling.shape.space_id,
  polygon: Ceiling.shape.polygon,
  shape: Ceiling.shape.shape,
  thickness: Ceiling.shape.thickness,
  state: Ceiling.shape.state,
});
export const CeilingSetOp = z.strictObject({
  op: z.literal("ceiling.set"),
  id: Id,
  patch: CeilingPatch,
});
export const CeilingDeleteOp = z.strictObject({ op: z.literal("ceiling.delete"), id: Id });

export const LevelSetOp = z.strictObject({ op: z.literal("level.set"), patch: LevelPatch });

// ---------- Pilares, vigas, ductos, mesones y zócalos ----------

export const ElementAddOp = z.strictObject({
  op: z.literal("element.add"),
  id: Id.optional(),
  type: Element.shape.type,
  label: Element.shape.label,
  path: Element.shape.path,
  section: Element.shape.section,
  base_z: Element.shape.base_z,
  height: Element.shape.height,
  state: Element.shape.state,
});
export const ElementSetOp = z.strictObject({
  op: z.literal("element.set"),
  id: Id,
  patch: ElementPatch,
});
export const ElementDeleteOp = z.strictObject({ op: z.literal("element.delete"), id: Id });

// ---------- Instalaciones ----------

export const ServiceAddOp = z.strictObject({
  op: z.literal("service.add"),
  id: Id.optional(),
  service: ServicePoint.shape.service,
  host: ServicePoint.shape.host,
  run: ServicePoint.shape.run,
  equipment_ids: ServicePoint.shape.equipment_ids.optional(),
  label: ServicePoint.shape.label,
  state: ServicePoint.shape.state,
});
export const ServiceSetOp = z.strictObject({
  op: z.literal("service.set"),
  id: Id,
  patch: ServicePatch,
});
export const ServiceDeleteOp = z.strictObject({ op: z.literal("service.delete"), id: Id });

// ---------- Desniveles del piso ----------

export const FloorLevelAddOp = z.strictObject({
  op: z.literal("floor_level.add"),
  id: Id.optional(),
  polygon: FloorLevel.shape.polygon,
  name: FloorLevel.shape.name,
  shape: FloorLevel.shape.shape,
});
export const FloorLevelSetOp = z.strictObject({
  op: z.literal("floor_level.set"),
  id: Id,
  patch: FloorLevelPatch,
});
export const FloorLevelDeleteOp = z.strictObject({
  op: z.literal("floor_level.delete"),
  id: Id,
});
// ---------- Luces ----------

export const LuminairePatch = nonEmpty(
  z.strictObject({
    kind: Luminaire.shape.kind.optional(),
    position: Luminaire.shape.position.optional(),
    z: clearable(Luminaire.shape.z),
    rotation: clearable(Luminaire.shape.rotation),
    size: clearable(Luminaire.shape.size),
    kelvin: Luminaire.shape.kelvin.optional(),
    lumens: clearable(Luminaire.shape.lumens),
    off: clearable(Luminaire.shape.off),
  }),
);
export const LightAddOp = Luminaire.partial({ id: true }).extend({ op: z.literal("light.add") });
export const LightSetOp = z.strictObject({
  op: z.literal("light.set"),
  id: Id,
  patch: LuminairePatch,
});
export const LightDeleteOp = z.strictObject({ op: z.literal("light.delete"), id: Id });

// ---------- Origen de los datos ----------

/** Anota de dónde salió un dato, o borra la anotación con `null`. */
export const FactSetOp = z.strictObject({
  op: z.literal("fact.set"),
  key: FactKey,
  fact: Fact.nullable(),
});

// ---------- Terminaciones ----------

/** Pone una terminación, o cambia la de una zona del piso si `target` es su id. */
export const FinishSetOp = z.strictObject({
  op: z.literal("finish.set"),
  target: TargetKey,
  finish: Finish,
});
/** Vuelve al aspecto de siempre. */
export const FinishClearOp = z.strictObject({ op: z.literal("finish.clear"), target: TargetKey });

export const ZoneAddOp = z.strictObject({
  op: z.literal("zone.add"),
  id: Id.optional(),
  polygon: FloorZone.shape.polygon,
  finish: Finish,
});
export const ZoneDeleteOp = z.strictObject({ op: z.literal("zone.delete"), id: Id });

/**
 * Unión de operaciones (`Op`). Discriminador `op`. Cada variante es estricta:
 * una clave desconocida es un error.
 *
 * Nota de contrato: además de las de A3, incluye `id` opcional en las de
 * creación (lo usa la inversa para restaurar entidades con su identificador),
 * `soffit.delete`, `dim.delete` y `note.delete`. Ver packages/ops-schema/README.md.
 */
export const Op = z.discriminatedUnion("op", [
  WallAddOp,
  WallDeleteOp,
  WallMarkDemolishOp,
  WallMoveOp,
  WallSetOp,
  OpeningAddOp,
  OpeningSetOp,
  OpeningDeleteOp,
  SoffitAddOp,
  SoffitDeleteOp,
  EquipmentPlaceOp,
  EquipmentMoveOp,
  EquipmentRemoveOp,
  DimAddOp,
  DimSetOp,
  DimDeleteOp,
  NoteAddOp,
  NoteDeleteOp,
  SoffitSetOp,
  EquipmentSetOp,
  OpeningMoveOp,
  SpaceAddOp,
  SpaceSetOp,
  SpaceDeleteOp,
  CeilingAddOp,
  CeilingSetOp,
  CeilingDeleteOp,
  LevelSetOp,
  ElementAddOp,
  ElementSetOp,
  ElementDeleteOp,
  FactSetOp,
  ServiceAddOp,
  ServiceSetOp,
  ServiceDeleteOp,
  FloorLevelAddOp,
  FloorLevelSetOp,
  FloorLevelDeleteOp,
  FinishSetOp,
  FinishClearOp,
  ZoneAddOp,
  ZoneDeleteOp,
  LightAddOp,
  LightSetOp,
  LightDeleteOp,
]);

/** Lista cerrada de nombres de operación, en el orden de la unión. */
export const OP_NAMES = [
  "wall.add",
  "wall.delete",
  "wall.mark_demolish",
  "wall.move",
  "wall.set",
  "opening.add",
  "opening.set",
  "opening.delete",
  "soffit.add",
  "soffit.delete",
  "equipment.place",
  "equipment.move",
  "equipment.remove",
  "dim.add",
  "dim.set",
  "dim.delete",
  "note.add",
  "note.delete",
  "soffit.set",
  "equipment.set",
  "opening.move",
  "space.add",
  "space.set",
  "space.delete",
  "ceiling.add",
  "ceiling.set",
  "ceiling.delete",
  "level.set",
  "element.add",
  "element.set",
  "element.delete",
  "fact.set",
  "service.add",
  "service.set",
  "service.delete",
  "floor_level.add",
  "floor_level.set",
  "floor_level.delete",
  "finish.set",
  "finish.clear",
  "zone.add",
  "zone.delete",
  "light.add",
  "light.set",
  "light.delete",
] as const;

export type Op = z.infer<typeof Op>;
export type OpName = Op["op"];
export type WallPatch = z.infer<typeof WallPatch>;
export type OpeningPatch = z.infer<typeof OpeningPatch>;
export type SoffitPatch = z.infer<typeof SoffitPatch>;
export type EquipmentPatch = z.infer<typeof EquipmentPatch>;
export type SpacePatch = z.infer<typeof SpacePatch>;
export type CeilingPatch = z.infer<typeof CeilingPatch>;
export type ElementPatch = z.infer<typeof ElementPatch>;
export type ServicePatch = z.infer<typeof ServicePatch>;
export type FloorLevelPatch = z.infer<typeof FloorLevelPatch>;
export type LevelPatch = z.infer<typeof LevelPatch>;
