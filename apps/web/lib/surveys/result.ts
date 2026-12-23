import { SurveyResultV2 } from "@arquiagent/scan-contract";
import { z } from "zod";

/**
 * Lo que sube Levanta en `survey_version.result`, versión 1. Viene de otra app: se revisa entero antes
 * de dibujarlo. Milímetros, por las caras interiores, en el sentido del reloj y con la y hacia ARRIBA.
 */
const mm = z.number().finite().min(0).max(100_000);
const coord = z.number().finite().min(-200_000).max(200_000);
/** Sin `con` es aproximada: nadie la midió en la pieza. */
const Measured = z.object({ mm, con: z.enum(["laser", "huincha"]).optional() });
export type Measured = z.infer<typeof Measured>;

const Opening = z.object({
  muro: z.number().int().min(0),
  tipo: z.enum(["puerta", "ventana", "paso"]),
  bisagra: z.enum(["izquierda", "derecha"]),
  desde: Measured,
  ancho: Measured,
  alto: Measured,
  antepecho: Measured,
});

type Corner = [number, number];

export const SurveyResult = z
  .object({
    puntos: z
      .array(z.tuple([coord, coord]))
      .min(3)
      .max(60),
    /** Del punto i al siguiente. */
    muros: z.array(Measured),
    altura: Measured.nullable(),
    espesor: Measured.nullable(),
    diagonales: z
      .array(Measured.extend({ a: z.number().int().min(0), b: z.number().int().min(0) }))
      .max(200),
    vanos: z.array(Opening).max(100),
    escuadra: z.enum(["medida", "supuesta"]),
    /** Lo que no calza, en palabras de Levanta. */
    avisos: z.array(z.string().max(500)).max(50),
  })
  .refine(({ puntos, muros }) => puntos.length === muros.length, "un muro por esquina")
  .refine(({ muros, vanos }) => vanos.every((vano) => vano.muro < muros.length), "vano sin muro")
  .refine(({ puntos }) => possible(puntos), "contorno imposible");
export type SurveyResult = z.infer<typeof SurveyResult>;

type OnlyV2 = "equipos" | "instalaciones" | "escala";
/** Lo medido, de cualquiera de las dos versiones. La 1 no trae equipos, instalaciones ni escala. */
export type AnyResult = Omit<SurveyResultV2, OnlyV2> & Partial<Pick<SurveyResultV2, OnlyV2>>;

/** null: no se entiende. Una forma más nueva de guardar lo medido no se adivina. */
export function readResult(raw: unknown, version = 1): AnyResult | null {
  if (version === 1) return SurveyResult.safeParse(raw).data ?? null;
  if (version !== 2) return null;
  const read = SurveyResultV2.safeParse(raw);
  return read.success && possible(read.data.puntos) ? read.data : null;
}

/** En el sentido del reloj y sin muros que se crucen. */
const possible = (points: readonly Corner[]): boolean =>
  clockwiseArea(points) > 1 && !crosses(points);

/** En mm². Positiva si va en el sentido del reloj, con la y hacia arriba. */
export function clockwiseArea(points: readonly Corner[]): number {
  return (
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length] as Corner;
      return sum + (nx * y - x * ny);
    }, 0) / 2
  );
}

const turn = (a: Corner, b: Corner, c: Corner): number =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

function crosses(points: readonly Corner[]): boolean {
  const at = (i: number): Corner => points[i % points.length] as Corner;
  return points.some((a, i) =>
    points.some((c, j) => {
      const b = at(i + 1);
      const d = at(j + 1);
      return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
    }),
  );
}
