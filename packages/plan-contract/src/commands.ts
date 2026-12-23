import {
  Equipment,
  Id,
  MaterialId,
  Op,
  PartChange,
  Pt,
  Rotation,
  ServiceKind,
} from "@arquiagent/ops-schema";
import { z } from "zod";

/**
 * Orden relativa: lo que la persona pidió, sin coordenadas. La IA (o un botón) elige el verbo, la
 * pieza y la referencia; `resolveCommand` (plan-core) calcula las operaciones exactas, o devuelve
 * una pregunta. La usan igual el plano, el corte y el 3D.
 */
const mm = z.number().finite().min(-100_000).max(100_000);
const size = z.number().finite().positive().max(100_000);

/** Dirección como se ve en la pantalla de quien habla, no en el plano. */
export const Direction = z.enum(["left", "right", "up", "down"]);

export const Target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("wall"), wall_id: Id }),
  /** Esquina entre dos muros. Sin muros: la más cercana, o la que indique `where`. */
  z.strictObject({
    kind: z.literal("corner"),
    wall_a: Id.optional(),
    wall_b: Id.optional(),
    where: z.enum(["top_left", "top_right", "bottom_left", "bottom_right"]).optional(),
  }),
  z.strictObject({ kind: z.literal("piece"), id: Id }),
  /** `at` es donde queda el centro de la pieza, no una esquina. */
  z.strictObject({ kind: z.literal("point"), at: Pt }),
]);

/** Por dónde pasa un muro nuevo. */
export const WallPlace = z.discriminatedUnion("kind", [
  /** Paralelo a otro, con `gap` de cara a cara. */
  z.strictObject({
    kind: z.literal("beside"),
    wall_id: Id,
    gap: size,
    /** Solo hace falta si ese muro da a dos recintos. */
    space_id: Id.optional(),
  }),
  /** Por la mitad de un recinto. Sin recinto: el único que hay. */
  z.strictObject({ kind: z.literal("middle"), space_id: Id.optional() }),
  /** Por un punto. Si es la cara de un muro, sale derecho de él. */
  z.strictObject({ kind: z.literal("point"), at: Pt }),
]);

/** Qué parte del piso: un desnivel que ya está, un recinto o una franja contra uno de sus lados. */
export const FloorPlace = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("level"), id: Id }),
  z.strictObject({
    kind: z.literal("room"),
    /** Cualquier punto del recinto. */
    at: Pt,
    side: Direction.optional(),
    /** Cuánto avanza la franja desde ese lado. Sin dato: la mitad. */
    depth: size.optional(),
  }),
]);

/** Cómo queda el piso. `mm` es cuánto más arriba (o abajo, negativo) que el resto del recinto. */
export const FloorChange = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("flat"), mm }),
  /** Sube o baja desde donde está hoy, y conserva su forma: una rampa sigue siendo rampa. */
  z.strictObject({ kind: z.literal("shift"), mm }),
  /** Sube `mm` hacia `toward`. Sin dirección: hacia el lado de la franja; si no hay, se pregunta. */
  z.strictObject({ kind: z.literal("ramp"), mm, toward: Direction.optional() }),
  z.strictObject({
    kind: z.literal("steps"),
    mm,
    count: z.number().int().positive().max(1000).optional(),
    toward: Direction.optional(),
  }),
  /** Cae hacia una canaleta. Sin ella: la única que haya ahí. Sin porcentaje, se pregunta. */
  z.strictObject({
    kind: z.literal("fall"),
    percent: z.number().finite().positive().max(1000).optional(),
    service_id: Id.optional(),
  }),
]);

export const Command = z.discriminatedUnion("verb", [
  z.strictObject({ verb: z.literal("move_by"), id: Id, direction: Direction, mm }),
  /**
   * Arrastrada con la mano hasta `at`, donde queda el centro de la pieza. Un muro corre solo de lado
   * y un vano, solo por su muro.
   */
  z.strictObject({
    verb: z.literal("move_to"),
    id: Id,
    at: Pt,
    /** Giro que traía en la mano. Sin dato: el que tiene en el plano. */
    rotation: Rotation.optional(),
    /** false: queda exacto donde se soltó, sin buscar muros ni vecinos. */
    magnet: z.boolean().optional(),
  }),
  z.strictObject({
    verb: z.literal("snap_to"),
    id: Id,
    target: Target,
    gap: mm.optional(),
    angle: Rotation.optional(),
    /**
     * Cómo queda en la esquina cuando hay un ángulo: girada en su lugar, o cruzando la esquina en
     * diagonal. Sin dato y con ángulo, se pregunta.
     */
    how: z.enum(["rotated", "diagonal"]).optional(),
  }),
  /** Canto de una cenefa: "córtale el borde a 45". */
  z.strictObject({
    verb: z.literal("set_edge"),
    id: Id,
    edge: z.enum(["square", "chamfer", "round"]),
    mm: size.optional(),
  }),
  z.strictObject({
    verb: z.literal("align"),
    id: Id,
    with_id: Id,
    axis: z.enum(["center", "x", "y"]).optional(),
  }),
  z.strictObject({ verb: z.literal("rotate"), id: Id, by_deg: Rotation }),
  z.strictObject({
    verb: z.literal("resize"),
    id: Id,
    dimension: z.enum(["width", "depth", "height", "thickness", "length", "drop", "sill", "head"]),
    mm: size,
    /** Lado que se queda quieto, visto en pantalla. Sin dato: el centro, o el muro que toca. */
    keep: Direction.optional(),
  }),
  z.strictObject({
    verb: z.literal("distribute"),
    ids: z.array(Id).min(2).max(50),
    along: Id.optional(),
  }),
  z.strictObject({ verb: z.literal("delete"), id: Id }),
  z.strictObject({
    verb: z.literal("set_state"),
    id: Id,
    state: z.enum(["existing", "new", "demolish"]),
  }),
  /** Saca o pone una parte de un equipo: "sácale las patas", "ponle respaldo". */
  z.strictObject({
    verb: z.literal("set_part"),
    id: Id,
    part: z.enum(["legs", "shelf", "splashback"]),
    on: z.boolean(),
    /** En qué se afirma si queda sin patas. Sin dato: el muro que toca y, si no toca, se pregunta. */
    hold: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("wall"), wall_id: Id.optional() }),
        z.strictObject({ kind: z.literal("base") }),
      ])
      .optional(),
  }),
  /** Cambia una pieza por dentro: sus partes, su material y sus medidas, todo o nada. */
  z.strictObject({
    verb: z.literal("set_component"),
    id: Id,
    changes: z.array(PartChange).max(60),
    /** Material de toda la pieza. null: el de siempre. */
    material: MaterialId.nullable().optional(),
    size: z
      .strictObject({
        width: size.optional(),
        depth: size.optional(),
        height: size.optional(),
        base_z: Equipment.shape.base_z,
      })
      .optional(),
    /** Nombre nuevo, si el que tiene ya no la describe. */
    label: Equipment.shape.label.optional(),
    /** Lo que pidió y no se pudo hacer. Se le dice siempre. */
    missing: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  }),
  z.strictObject({
    verb: z.literal("replace"),
    id: Id,
    label: z.string().min(1).max(120),
    catalog_id: Id.optional(),
  }),
  z.strictObject({
    verb: z.literal("set_ceiling"),
    /** Sin dato: todo el plano. */
    space_id: Id.optional(),
    h: size,
    /** Altura en el otro extremo, si es inclinado, y hacia qué lado. */
    to: z.strictObject({ h: size, direction: Direction }).optional(),
  }),
  /**
   * Muro nuevo dentro de un recinto. Llega de muro a muro, salvo que se diga un largo. Sin dirección
   * ni forma de saberla, se pregunta.
   */
  z.strictObject({
    verb: z.literal("add_wall"),
    at: WallPlace,
    /** Como se ve en la pantalla: `across`, de lado a lado; `away`, de arriba a abajo o al fondo. */
    run: z.enum(["across", "away"]).optional(),
    /** Largo libre, desde la cara del muro de donde sale. */
    length: size.optional(),
    /** Lado del que sale, si no llega al otro. */
    from: Direction.optional(),
    /** Sin dato: 10 cm, y se dice. */
    thickness: size.optional(),
  }),
  /**
   * Punto de una instalación. En `at`, o junto al equipo si no se dice dónde: ese lugar queda marcado
   * como supuesto.
   */
  z.strictObject({
    verb: z.literal("add_service"),
    service: ServiceKind,
    equipment_id: Id.optional(),
    at: Pt.optional(),
    /** En ese muro, por la cara que da adentro. Sin `along`, en un lugar libre, y se dice. */
    wall_id: Id.optional(),
    /** Desde la punta `a` del muro. */
    along: size.optional(),
    /** Altura sobre el piso, si va en un muro. */
    z: size.optional(),
    /** Cómo lo llamó: "ventilación", "desagüe de 50 mm". */
    label: z.string().trim().min(1).max(80).optional(),
    /** Es una canaleta y no un punto. Sin largo: 1 m, y se dice. */
    channel: z
      .strictObject({
        length: size.optional(),
        width: size.optional(),
        run: z.enum(["across", "away"]).optional(),
      })
      .optional(),
  }),
  /** Conecta un punto a un equipo, o lo desconecta. */
  z.strictObject({
    verb: z.literal("link_service"),
    id: Id,
    equipment_id: Id,
    on: z.boolean(),
  }),
  /** Lo que un equipo necesita, o no. Sin fuente queda provisional. */
  z.strictObject({
    verb: z.literal("set_need"),
    id: Id,
    service: ServiceKind,
    needed: z.boolean(),
    value: z.string().trim().min(1).max(300).optional(),
    source: z.string().trim().min(1).max(300).optional(),
  }),
  z.strictObject({ verb: z.literal("set_floor"), at: FloorPlace, to: FloorChange }),
  /** Lo que no calza en ninguna: operaciones directas, revisadas igual que siempre. */
  z.strictObject({ verb: z.literal("raw"), ops: z.array(Op).min(1).max(250) }),
]);

const Pt3 = z.strictObject({ x: Pt.shape.x, y: Pt.shape.y, z: z.number().finite() });

/** Lo que se tocó en 3D, para resolver "acá" y "esta esquina" sin mandar una imagen. */
export const Hit = z.strictObject({
  entity_id: Id,
  part: z.string().min(1).max(64).optional(),
  face: z.enum(["left", "right", "top", "bottom", "start", "end", "reveal"]).optional(),
  point: Pt3,
});

/** Cómo está mirando la persona. "A la derecha" depende de esto. Todo en ejes del plano (mm, y abajo). */
export const View = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("plan"), rotation_deg: Rotation }),
  z.strictObject({
    kind: z.literal("scene"),
    camera: z.strictObject({
      position: Pt3,
      target: Pt3,
      fov_deg: z.number().finite().min(1).max(170),
    }),
    hit: Hit.optional(),
  }),
]);

export type Direction = z.infer<typeof Direction>;
export type WallPlace = z.infer<typeof WallPlace>;
export type FloorPlace = z.infer<typeof FloorPlace>;
export type FloorChange = z.infer<typeof FloorChange>;
export type Target = z.infer<typeof Target>;
export type Command = z.infer<typeof Command>;
export type View = z.infer<typeof View>;
export type Hit = z.infer<typeof Hit>;

export interface CommandOption {
  label: string;
  command: Command;
}

export type Resolved =
  | { kind: "ops"; ops: Op[]; /** Qué se hizo, en palabras simples. */ said: string }
  | { kind: "question"; text: string; options: CommandOption[] }
  | { kind: "error"; message: string };
