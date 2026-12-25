import { z } from "zod";

import { Component } from "./component.ts";
import { LIMITS } from "./limits.ts";
import {
  boundedMm,
  DoorLeaf,
  Hinge,
  Id,
  OpeningType,
  Pt,
  Ref,
  Rotation,
  Size,
  State,
  Swing,
  WallKind,
} from "./primitives.ts";

const wallThickness = boundedMm(LIMITS.wallThicknessMm.min, LIMITS.wallThicknessMm.max);
const wallHeight = boundedMm(LIMITS.wallHeightMm.min, LIMITS.wallHeightMm.max);
const openingWidth = boundedMm(LIMITS.openingWidthMm.min, LIMITS.openingWidthMm.max);
const openingOffset = boundedMm(0, LIMITS.coordAbsMm);
const sillHead = boundedMm(LIMITS.openingSillHeadMm.min, LIMITS.openingSillHeadMm.max);

/** Forma y altura de un equipo o elemento. */
const height = boundedMm(LIMITS.heightMm.min, LIMITS.heightMm.max);
const baseZ = boundedMm(LIMITS.baseZMm.min, LIMITS.baseZMm.max);

/**
 * A qué está apoyada una pieza. Sirve para que se mueva junto con ella; si la relación deja de
 * poder cumplirse, se suelta. `gap` es la distancia libre y `angle` el giro respecto del muro.
 */
export const Attach = z.strictObject({
  to: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("wall"), wall_id: Id }),
    z.strictObject({ kind: z.literal("corner"), wall_a: Id, wall_b: Id }),
    z.strictObject({ kind: z.literal("equipment"), equipment_id: Id }),
  ]),
  gap: boundedMm(LIMITS.attachGapMm.min, LIMITS.attachGapMm.max),
  angle: Rotation.optional(),
});

/** Muro: eje `a`→`b` y espesor. Unidades mm. */
export const Wall = z.strictObject({
  id: Id,
  a: Pt,
  b: Pt,
  thickness: wallThickness,
  height: wallHeight.optional(),
  kind: WallKind,
  /** De qué está hecho y qué lleva: revestimiento, pintura, desagües y ventilaciones. */
  component: Component.optional(),
});

/**
 * Vano alojado en un muro. `offset` se mide desde `a` del muro. `hinge` es opcional: sin él, la
 * bisagra va al inicio del vano, o al final si `swing` es `right`.
 */
export const Opening = z.strictObject({
  id: Id,
  wall_id: Id,
  offset: openingOffset,
  width: openingWidth,
  type: OpeningType,
  swing: Swing.optional(),
  hinge: Hinge.optional(),
  leaf: DoorLeaf.optional(),
  sill: sillHead.optional(),
  head: sillHead.optional(),
  /** Sin dato, sigue el estado de su muro. */
  state: State.optional(),
  /** Hoja, marco, vidrio y manillas. */
  component: Component.optional(),
});

/** Cenefa: polígono que baja `drop` desde el cielo. */
export const Soffit = z.strictObject({
  id: Id,
  polygon: z.array(Pt).min(LIMITS.soffitVertices.min).max(LIMITS.soffitVertices.max),
  drop: boundedMm(LIMITS.soffitDropMm.min, LIMITS.soffitDropMm.max),
  depth: boundedMm(LIMITS.soffitDepthMm.min, LIMITS.soffitDepthMm.max).optional(),
  state: State.optional(),
  /** Canto inferior: recto, cortado a 45° o redondeado. */
  edge: z
    .strictObject({
      kind: z.enum(["square", "chamfer", "round"]),
      size: boundedMm(LIMITS.edgeSizeMm.min, LIMITS.edgeSizeMm.max).optional(),
    })
    .optional(),
  attach: Attach.optional(),
});

/**
 * Cómo está hecha una pieza en lo que se aparta de lo normal. Lo que no se dice va como siempre: un
 * mesón, con patas y repisa.
 */
export const EquipmentBuild = z.strictObject({
  /** Sin patas: `wall`, en voladizo desde el muro; `base`, cerrada hasta el piso. */
  stand: z.enum(["wall", "base"]).optional(),
  /** Repisa de abajo. */
  shelf: z.boolean().optional(),
  /** Respaldo contra las salpicaduras, por atrás. */
  splashback: z.boolean().optional(),
  /** Pieza a medida desde cero: el generador no dibuja nada y solo están las partes agregadas. */
  blank: z.literal(true).optional(),
});

/**
 * Equipo. `position` es el centro del footprint. Con `rotation` 0 el frente mira hacia +y (abajo en
 * la pantalla), `w` va en x y `d` en y; el giro positivo es horario visto desde arriba. `provisional` es true cuando
 * no viene de catálogo (dato sin confirmar; bloquea la entrega).
 */
export const Equipment = z.strictObject({
  id: Id,
  catalog_id: Id.optional(),
  label: z.string().min(LIMITS.labelLength.min).max(LIMITS.labelLength.max),
  footprint: Size,
  position: Pt,
  rotation: Rotation,
  provisional: z.boolean(),
  height: height.optional(),
  /** Altura de la base sobre el piso: una campana cuelga, un mesón parte en 0. */
  base_z: baseZ.optional(),
  mount: z.enum(["floor", "counter", "wall", "ceiling"]).optional(),
  category: z.string().min(1).max(60).optional(),
  /** Lo que no es un equipo de cocina: una silla o una mesa del comedor, una planta. */
  group: z.enum(["furniture", "plant"]).optional(),
  state: State.optional(),
  /** Dónde estaba antes, si es un equipo existente que se cambia de lugar. */
  moved_from: z.strictObject({ position: Pt, rotation: Rotation }).optional(),
  attach: Attach.optional(),
  build: EquipmentBuild.optional(),
  /** Partes cambiadas por la persona. Un producto real (`catalog_id`) no las lleva: está bloqueado. */
  component: Component.optional(),
  /** Componente propio de la librería del que salió. Es editable y no quita lo provisional. */
  library_id: Id.optional(),
});

/**
 * Recinto con nombre. No guarda su contorno: es el que forman los muros alrededor de `anchor`.
 * (`Room` es el resultado de ese cálculo; `Space`, lo que la persona nombró.)
 */
export const Space = z.strictObject({
  id: Id,
  name: z.string().min(LIMITS.roomNameLength.min).max(LIMITS.roomNameLength.max),
  use: z
    .enum(["kitchen", "prep", "wash", "storage", "cold", "dining", "service", "bathroom", "other"])
    .optional(),
  anchor: Pt,
  floor_z: boundedMm(LIMITS.floorZMm.min, LIMITS.floorZMm.max).optional(),
});

const ceilingHeight = boundedMm(LIMITS.ceilingHeightMm.min, LIMITS.ceilingHeightMm.max);

/** Un quiebre del corte del cielo. `bulge` curva el tramo que sale de este punto, igual que en DXF. */
export const ProfilePoint = z.strictObject({
  u: boundedMm(-LIMITS.profileOffsetAbsMm, LIMITS.profileOffsetAbsMm),
  h: ceilingHeight,
  bulge: boundedMm(LIMITS.bulge.min, LIMITS.bulge.max).optional(),
});

/**
 * Cielo. `flat` tiene una altura. `profile` es un corte que se arrastra en línea recta: `u` avanza
 * desde `origin` en la dirección `dir_deg` (0 = hacia x, 90 = hacia y, que va hacia abajo) y `h` es
 * la altura. Fuera del primer y último punto se mantiene su altura. Cubre el recinto `space_id`
 * completo o solo la zona `polygon`; la zona manda sobre el recinto.
 */
export const Ceiling = z
  .strictObject({
    id: Id,
    space_id: Id.optional(),
    polygon: z.array(Pt).min(LIMITS.ceilingVertices.min).max(LIMITS.ceilingVertices.max).optional(),
    shape: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("flat"), h: ceilingHeight }),
      z.strictObject({
        kind: z.literal("profile"),
        origin: Pt,
        dir_deg: Rotation,
        points: z
          .array(ProfilePoint)
          .min(LIMITS.ceilingProfilePoints.min)
          .max(LIMITS.ceilingProfilePoints.max)
          .refine(
            (points) => points.every((p, i) => i === 0 || p.u >= (points[i - 1]?.u ?? p.u)),
            "los puntos del corte tienen que ir en orden",
          ),
      }),
    ]),
    thickness: boundedMm(LIMITS.slabThicknessMm.min, LIMITS.slabThicknessMm.max).optional(),
    state: State.optional(),
  })
  .refine(
    (ceiling) => ceiling.space_id !== undefined || ceiling.polygon !== undefined,
    "el cielo tiene que cubrir un recinto o una zona",
  );

const side = boundedMm(LIMITS.sectionSideMm.min, LIMITS.sectionSideMm.max);

/** Pilar, viga, ducto, mesón de obra o zócalo. Un punto es una pieza vertical; dos o más, un recorrido. */
export const Element = z.strictObject({
  id: Id,
  type: z.enum(["column", "beam", "duct", "counter", "plinth"]),
  label: z.string().min(LIMITS.labelLength.min).max(LIMITS.labelLength.max).optional(),
  /** `z` por punto para lo que sube, como el ducto de una campana. Sin `z` vale `base_z`. */
  path: z
    .array(z.strictObject({ x: Pt.shape.x, y: Pt.shape.y, z: baseZ.optional() }))
    .min(LIMITS.elementPathPoints.min)
    .max(LIMITS.elementPathPoints.max),
  section: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("rect"), w: side, d: side }),
    z.strictObject({ kind: z.literal("round"), diameter: side }),
  ]),
  /** Altura de la base y alto de la pieza. En un recorrido, el alto es `section.d`. */
  base_z: baseZ,
  height: height.optional(),
  state: State.optional(),
});

/** Cota entre dos referencias. `offset` es la distancia de la línea de cota al objeto. */
export const Dimension = z.strictObject({
  id: Id,
  from_ref: Ref,
  to_ref: Ref,
  offset: boundedMm(-LIMITS.dimensionOffsetAbsMm, LIMITS.dimensionOffsetAbsMm),
  value_override: boundedMm(LIMITS.dimensionValueMm.min, LIMITS.dimensionValueMm.max).optional(),
});

/** Nota de texto ligada a posición y, opcionalmente, a trazos del lápiz. */
export const Note = z.strictObject({
  id: Id,
  position: Pt,
  text: z.string().min(LIMITS.noteTextLength.min).max(LIMITS.noteTextLength.max),
  stroke_ids: z.array(Id),
});

/** Recinto derivado de los muros (no se guarda como entidad en `Doc`). */
export const Room = z.strictObject({
  id: Id,
  name: z.string().min(LIMITS.roomNameLength.min).max(LIMITS.roomNameLength.max),
  boundary_wall_ids: z
    .array(Id)
    .min(LIMITS.roomBoundaryWalls.min)
    .max(LIMITS.roomBoundaryWalls.max),
});

/** Calco de fondo (imagen, PDF o DXF). No lo modifican operaciones en W10. */
export const Underlay = z.strictObject({
  id: Id,
  kind: z.enum(["image", "pdf", "dxf"]),
  url: z.string().min(LIMITS.urlLength.min).max(LIMITS.urlLength.max),
  transform: z.strictObject({
    translate: Pt,
    scale: boundedMm(LIMITS.underlayScale.min, LIMITS.underlayScale.max),
    rotation: Rotation,
  }),
  size: z.strictObject({
    w: boundedMm(LIMITS.underlaySideMm.min, LIMITS.underlaySideMm.max),
    h: boundedMm(LIMITS.underlaySideMm.min, LIMITS.underlaySideMm.max),
  }),
  opacity: boundedMm(LIMITS.underlayOpacity.min, LIMITS.underlayOpacity.max),
});

/** Color sRGB, en minúsculas: "#c3c5c4". */
export const Colour = z.string().regex(/^#[0-9a-f]{6}$/, "se espera un color #rrggbb");

const tileSide = boundedMm(LIMITS.tileSideMm.min, LIMITS.tileSideMm.max);

/**
 * Terminación: un material del catálogo de `scene-core` y lo que se eligió de él. El tamaño de la
 * palmeta, la junta y el tono son libres; sin dato vale lo normal de ese material.
 */
export const Finish = z.strictObject({
  /** Id de texto del catálogo: "porcelanato", "cobre", "acero-inox-304". */
  material: Id,
  color: Colour.optional(),
  /** Palmeta o tabla, mm: ancho por alto. */
  tile: z.strictObject({ w: tileSide, h: tileSide }).optional(),
  joint: z
    .strictObject({
      mm: boundedMm(LIMITS.jointMm.min, LIMITS.jointMm.max).optional(),
      color: Colour.optional(),
    })
    .optional(),
  /** Cómo se colocan: en cuadrícula, trabadas como ladrillo o en espiga. */
  laying: z.enum(["grid", "brick", "herringbone"]).optional(),
  /** Giro del dibujo sobre la cara, en grados. */
  rotation: Rotation.optional(),
  /** Solo hasta esta altura sobre el piso, mm. Más arriba, lo que había. */
  up_to_z: boundedMm(1, LIMITS.ceilingHeightMm.max).optional(),
});

/**
 * Dónde va una terminación: "w3:left" una cara de un muro, "r1:floor" el piso de un recinto,
 * "*:floor" todos los pisos, "e2" una pieza entera, "e2/top" o "e2/shelf" una parte suya.
 */
export const TargetKey = z
  .string()
  .max(200)
  .regex(/\S/)
  .refine((value) => value !== "__proto__", "no puede ser __proto__");

/** Zona del piso con otra terminación. `polygon` es convexo; donde se cruzan dos, manda la última. */
export const FloorZone = z.strictObject({
  id: Id,
  polygon: z.array(Pt).min(LIMITS.floorZoneVertices.min).max(LIMITS.floorZoneVertices.max),
  finish: Finish,
});

const luminaireSide = boundedMm(LIMITS.luminaireSideMm.min, LIMITS.luminaireSideMm.max);

/**
 * Luminaria. `position` es su centro y `z`, la altura de su cara de abajo sobre el piso; sin `z` va
 * pegada al cielo que tenga encima. Sin `size` ni `lumens` valen los normales de su tipo.
 */
export const Luminaire = z.strictObject({
  id: Id,
  /** Panel de cielo, foco embutido, tubo o equipo hermético, y lámpara colgante. */
  kind: z.enum(["panel", "downlight", "linear", "pendant"]),
  position: Pt,
  z: baseZ.optional(),
  rotation: Rotation.optional(),
  size: z.strictObject({ w: luminaireSide, d: luminaireSide }).optional(),
  /** Temperatura de color: 3000 cálida, 4000 neutra, 6500 fría. */
  kelvin: boundedMm(LIMITS.kelvin.min, LIMITS.kelvin.max),
  lumens: boundedMm(LIMITS.lumens.min, LIMITS.lumens.max).optional(),
  /** Apagada: se ve, pero no alumbra. */
  off: z.boolean().optional(),
});

/** De dónde salió un dato y cuánto se le puede creer. */
export const Fact = z.strictObject({
  source: z.enum(["sketch", "survey", "pen", "voice", "typed", "catalog", "import", "default"]),
  /** `verified`: medido o confirmado. `read`: leído. `assumed`: supuesto; se muestra con ≈. */
  sure: z.enum(["verified", "read", "assumed"]),
  /** Error típico en mm: 2 con láser, 5 con huincha. */
  error_mm: z.number().finite().min(0).max(1000).optional(),
  /** Mensaje, trazo, ficha o levantamiento del que viene. */
  ref: z.string().min(1).max(200).optional(),
});

/** `<id>.<campo>` de una entidad, o `level.<campo>`. */
export const FactKey = z
  .string()
  .max(140)
  .regex(/^[^.\s]+\.[a-z_]+(\.[a-z_]+)*$/, "se espera <id>.<campo>");

export type Fact = z.infer<typeof Fact>;
export type Finish = z.infer<typeof Finish>;
export type TargetKey = z.infer<typeof TargetKey>;
export type FloorZone = z.infer<typeof FloorZone>;
export type Luminaire = z.infer<typeof Luminaire>;
export type Attach = z.infer<typeof Attach>;
export type Space = z.infer<typeof Space>;
export type ProfilePoint = z.infer<typeof ProfilePoint>;
export type Ceiling = z.infer<typeof Ceiling>;
export type Element = z.infer<typeof Element>;
export type Wall = z.infer<typeof Wall>;
export type Opening = z.infer<typeof Opening>;
export type Soffit = z.infer<typeof Soffit>;
export type EquipmentBuild = z.infer<typeof EquipmentBuild>;
export type Equipment = z.infer<typeof Equipment>;
export type Dimension = z.infer<typeof Dimension>;
export type Note = z.infer<typeof Note>;
export type Room = z.infer<typeof Room>;
export type Underlay = z.infer<typeof Underlay>;
