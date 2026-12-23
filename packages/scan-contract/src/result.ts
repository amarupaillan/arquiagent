import { z } from "zod";
import { ReferenceKind } from "./scale.ts";

/**
 * `levanta.survey_version.result`, version 2: what ArquiAgent reads. Same conventions as version 1:
 * millimetres, inner faces, clockwise, y UP. The keys are in Spanish because version 1 has them so.
 *
 * What is new: every size says where it comes from.
 *   { mm, con }        somebody measured it with that tool
 *   { mm, estimada }   the camera estimated it, with this error and this reference
 *   { mm }             nobody knows: assumed
 * Both at once is an error. ArquiAgent takes `con` as verified, so a camera size never carries it.
 */
const mm = z.number().finite().min(0).max(100_000);
const coord = z.number().finite().min(-200_000).max(200_000);
const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i);
const text = (max: number) => z.string().trim().min(1).max(max);

export const Estimate = z.strictObject({
  /** One standard deviation. Never 0: a camera is never exact. */
  error_mm: z.number().finite().positive().max(10_000),
  /** `escala.referencias[].id`. null: provisional scale, nobody gave a reference. */
  referencia: Id.nullable(),
});

export const MeasuredV2 = z
  .strictObject({
    mm,
    con: z.enum(["laser", "huincha"]).optional(),
    estimada: Estimate.optional(),
  })
  .refine(
    ({ con, estimada }) => con === undefined || estimada === undefined,
    "una medida de cámara no lleva `con`",
  );
export type MeasuredV2 = z.infer<typeof MeasuredV2>;

export const OpeningV2 = z.strictObject({
  muro: z.number().int().min(0),
  tipo: z.enum(["puerta", "ventana", "paso"]),
  bisagra: z.enum(["izquierda", "derecha"]),
  desde: MeasuredV2,
  ancho: MeasuredV2,
  alto: MeasuredV2,
  antepecho: MeasuredV2,
});

export const EquipmentV2 = z.strictObject({
  id: Id,
  /** In the person's words: "horno combinado", "campana mural". */
  nombre: text(80),
  marca: text(80).optional(),
  modelo: text(80).optional(),
  /** Product of the library, only when a person confirmed it. */
  producto: z.uuid().optional(),
  /** Centre of the footprint. */
  x: coord,
  y: coord,
  /** Degrees, counterclockwise seen from above. At 0 its front looks towards -y. */
  giro: z.number().finite().min(-360).max(360),
  ancho: MeasuredV2,
  fondo: MeasuredV2,
  alto: MeasuredV2,
  /** From the floor to its lower face. */
  base: MeasuredV2,
  /** false: the AI recognised it and nobody has said yes. */
  confirmado: z.boolean(),
});

export const INSTALLATION_KINDS = [
  "agua_fria",
  "agua_caliente",
  "gas",
  "desague",
  "enchufe",
  "tablero",
  "extraccion",
  "otra",
] as const;

export const InstallationV2 = z.strictObject({
  id: Id,
  tipo: z.enum(INSTALLATION_KINDS),
  nota: text(200).optional(),
  x: coord,
  y: coord,
  altura: MeasuredV2,
  /** Wall it is on. Without it, it comes out of the floor or the ceiling. */
  muro: z.number().int().min(0).optional(),
  confirmado: z.boolean(),
});

export const ScaleV2 = z.strictObject({
  /** true: only usual sizes back it. Nothing leaves for a client with this on. */
  provisional: z.boolean(),
  referencias: z
    .array(
      z.strictObject({
        id: Id,
        tipo: ReferenceKind,
        nombre: text(80),
        mm: z.number().finite().positive().max(100_000),
        error_mm: z.number().finite().positive().max(10_000),
      }),
    )
    .max(50),
});

export const SurveyResultV2 = z
  .strictObject({
    puntos: z
      .array(z.tuple([coord, coord]))
      .min(3)
      .max(60),
    /** From point i to the next one. */
    muros: z.array(MeasuredV2),
    altura: MeasuredV2.nullable(),
    espesor: MeasuredV2.nullable(),
    diagonales: z
      .array(
        z
          .strictObject({
            ...MeasuredV2.shape,
            a: z.number().int().min(0),
            b: z.number().int().min(0),
          })
          .refine(({ con, estimada }) => con === undefined || estimada === undefined),
      )
      .max(200),
    vanos: z.array(OpeningV2).max(100),
    escuadra: z.enum(["medida", "supuesta"]),
    avisos: z.array(z.string().max(500)).max(50),
    equipos: z.array(EquipmentV2).max(200),
    instalaciones: z.array(InstallationV2).max(200),
    escala: ScaleV2,
  })
  .superRefine((result, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    const { puntos, muros, vanos, diagonales, equipos, instalaciones, escala } = result;
    if (muros.length !== puntos.length) fail("un muro por esquina");
    if (vanos.some(({ muro }) => muro >= muros.length)) fail("vano sin muro");
    if (instalaciones.some(({ muro }) => muro !== undefined && muro >= muros.length)) {
      fail("instalación sin muro");
    }
    if (diagonales.some(({ a, b }) => a >= puntos.length || b >= puntos.length || a === b)) {
      fail("diagonal sin esquina");
    }
    const ids = [...equipos, ...instalaciones].map(({ id }) => id);
    if (new Set(ids).size !== ids.length) fail("ids repetidos");
    const known = new Set(escala.referencias.map(({ id }) => id));
    if (known.size !== escala.referencias.length) fail("referencias repetidas");
    if (
      measuresOf(result).some((m) => m.estimada?.referencia && !known.has(m.estimada.referencia))
    ) {
      fail("una medida nombra una referencia que no está");
    }
    if (!escala.provisional && !escala.referencias.some(({ tipo }) => givesScale(tipo))) {
      fail("sin una referencia real la escala es provisional");
    }
  });
export type SurveyResultV2 = z.infer<typeof SurveyResultV2>;

/** A usual size is a guess and the ceiling only confirms: neither gives a real scale. */
export const givesScale = (kind: ReferenceKind): boolean =>
  kind !== "typical" && kind !== "ceiling";

type Measures = Pick<
  SurveyResultV2,
  "muros" | "altura" | "espesor" | "diagonales" | "vanos" | "equipos" | "instalaciones"
>;

/** Every size in the result. */
export function measuresOf(result: Measures): MeasuredV2[] {
  return [
    ...result.muros,
    ...(result.altura ? [result.altura] : []),
    ...(result.espesor ? [result.espesor] : []),
    ...result.diagonales,
    ...result.vanos.flatMap((v) => [v.desde, v.ancho, v.alto, v.antepecho]),
    ...result.equipos.flatMap((e) => [e.ancho, e.fondo, e.alto, e.base]),
    ...result.instalaciones.map((i) => i.altura),
  ];
}
