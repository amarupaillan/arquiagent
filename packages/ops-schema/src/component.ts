import { z } from "zod";

/**
 * De qué está hecha una pieza, parte por parte. Contrato en `docs/partes/componentes-editables.md`.
 *
 * Es un árbol de tres niveles: la pieza, sus grupos (`shelf`, `door`, `bowl`) y cada parte del grupo
 * (`shelf_1`, `shelf_2`). Solo se guarda lo que se aparta de lo normal: lo demás lo dibuja el
 * generador según el tipo de equipo. Lo que dice una parte manda sobre su grupo, y el grupo sobre la
 * pieza. Los niveles se cuentan desde abajo y lo demás, desde la izquierda.
 */
const mm = (min: number, max: number) => z.number().finite().min(min).max(max);

/** `grupo` o `grupo_n`. En minúsculas y con guion bajo. */
export const PartId = z
  .string()
  .max(60)
  .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);

/** Id de un material del catálogo ("cobre"). Puede no existir todavía: queda anotado igual. */
export const MaterialId = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(?:[_-][a-z0-9]+)*$/);

/** Cómo está construida una parte plana. Las medidas son reales, de centro a centro. */
export const Surface = z.strictObject({
  /**
   * `solid` lámina; `grid` rejilla de varillas cruzadas; `bars` barras paralelas; `perforated` lámina
   * con hoyos; `frame` solo el marco; `rails` correderas a los lados para bandejas; `hooks` ganchos a
   * los lados para apoyar o colgar bandejas.
   */
  kind: z.enum(["solid", "grid", "bars", "perforated", "frame", "rails", "hooks"]),
  /** Separación entre varillas, barras u hoyos. */
  pitch: mm(5, 1000).optional(),
  /** Grosor de la varilla, la barra o el gancho; en `perforated`, tamaño del hoyo. */
  bar: mm(1, 200).optional(),
  /** Hacia dónde corren las barras. */
  run: z.enum(["width", "depth", "height"]).optional(),
});

/**
 * Dónde queda una parte agregada en un eje de la pieza. `start` es izquierda, atrás o abajo; `end`,
 * derecha, frente o arriba; `before` y `after`, por fuera de esos bordes. Así sigue en su lugar cuando
 * la pieza cambia de medida.
 */
export const AxisSpan = z.strictObject({
  at: z.enum(["start", "center", "end", "before", "after"]),
  /** Distancia desde ese borde. En `center`, corrimiento hacia la derecha, el frente o arriba. */
  gap: mm(-10_000, 10_000).optional(),
  /** Sin dato: todo el largo de la pieza. */
  size: mm(1, 10_000).optional(),
});

/** Forma de una parte que el generador no trae. */
export const PartShape = z.strictObject({
  kind: z.enum(["box", "tube"]),
  /** Quita material en vez de ponerlo: una hendidura en la cubierta. */
  cut: z.literal(true).optional(),
  x: AxisSpan,
  y: AxisSpan,
  z: AxisSpan,
  /** Hacia dónde corre un tubo. */
  axis: z.enum(["x", "y", "z"]).optional(),
  /**
   * Varias iguales a lo largo de un eje: repartidas en la pieza o, con `gap`, una tras otra con ese
   * espacio libre entre ellas.
   */
  repeat: z
    .strictObject({
      along: z.enum(["x", "y", "z"]),
      count: z.int().min(2).max(60),
      gap: mm(0, 10_000).optional(),
    })
    .optional(),
});

export const PartSpec = z.strictObject({
  /** Cómo la llama la persona. */
  name: z.string().trim().min(1).max(80).optional(),
  /** Cuántas hay. Solo en un grupo. */
  count: z.int().min(0).max(40).optional(),
  surface: Surface.optional(),
  material: MaterialId.optional(),
  /** true: no está. false: está, aunque su grupo no. */
  hidden: z.boolean().optional(),
  /** Borde de abajo, desde la base de la pieza. */
  z: mm(-10_000, 10_000).optional(),
  size: z
    .strictObject({
      w: mm(1, 10_000).optional(),
      d: mm(1, 10_000).optional(),
      h: mm(1, 10_000).optional(),
    })
    .optional(),
  /** Corrimiento a la derecha, al frente y hacia arriba. */
  shift: z
    .strictObject({
      x: mm(-10_000, 10_000).optional(),
      y: mm(-10_000, 10_000).optional(),
      z: mm(-10_000, 10_000).optional(),
    })
    .optional(),
  /** Con forma propia es una parte agregada. */
  shape: PartShape.optional(),
  /** Se dibuja parecida a lo pedido, no igual. Dice en qué se aparta. */
  approx: z.string().trim().min(1).max(200).optional(),
});

export const MAX_COMPONENT_PARTS = 120;

export const Component = z.strictObject({
  /** Material de toda la pieza. */
  material: MaterialId.optional(),
  parts: z
    .record(PartId, PartSpec)
    .refine((parts) => Object.keys(parts).length <= MAX_COMPONENT_PARTS, "tiene demasiadas partes"),
});

/** Grupo de una parte: `shelf_2` → `shelf`. Un grupo es su propio grupo. */
export const groupOf = (part: string): string => part.replace(/_\d+$/, "");

/** Lo que vale para una parte: lo suyo, y si no lo dice, lo de su grupo y su pieza. */
export function partSpec(component: Component | undefined, part: string): PartSpec {
  if (component === undefined) return {};
  const own = (id: string): PartSpec =>
    Object.hasOwn(component.parts, id) ? (component.parts[id] ?? {}) : {};
  const group = groupOf(part);
  const { material } = component;
  // Cuántas hay y cómo se llama el grupo no son de cada una.
  const shared = Object.fromEntries(
    Object.entries(group === part ? {} : own(group)).filter(
      ([key]) => key !== "count" && key !== "name",
    ),
  ) as PartSpec;
  return { ...(material === undefined ? {} : { material }), ...shared, ...own(part) };
}

/** Cambio de una parte. Lo que no se nombra queda igual y null lo devuelve a lo normal. */
const nullable = <T extends z.ZodType>(field: z.ZodOptional<T>) =>
  field.unwrap().nullable().optional();
export const PartChange = z.strictObject({
  part: PartId,
  /** Olvida todo lo que se le había cambiado. En una parte agregada, la saca. */
  reset: z.literal(true).optional(),
  name: nullable(PartSpec.shape.name),
  count: nullable(PartSpec.shape.count),
  surface: nullable(PartSpec.shape.surface),
  material: nullable(PartSpec.shape.material),
  hidden: nullable(PartSpec.shape.hidden),
  z: nullable(PartSpec.shape.z),
  size: nullable(PartSpec.shape.size),
  shift: nullable(PartSpec.shape.shift),
  shape: nullable(PartSpec.shape.shape),
  approx: nullable(PartSpec.shape.approx),
});

export type PartChange = z.infer<typeof PartChange>;
export type Surface = z.infer<typeof Surface>;
export type AxisSpan = z.infer<typeof AxisSpan>;
export type PartShape = z.infer<typeof PartShape>;
export type PartSpec = z.infer<typeof PartSpec>;
export type Component = z.infer<typeof Component>;

/** Un producto real de la librería: no se le cambia forma, partes ni material. */
export const isLocked = (piece: { readonly catalog_id?: string | undefined }): boolean =>
  piece.catalog_id !== undefined;
