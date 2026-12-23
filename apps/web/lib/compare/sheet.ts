import { type Doc, type Drawing, planDrawing } from "@arquiagent/plan-core";
import { SceneDoc } from "@arquiagent/scene-core";
import { z } from "zod";

import { planExtras } from "../../components/plan/extras";
import { chileanDate, plainName } from "../plans/sheet-file";
import { type Comparison, comparisonOf, type Scenes } from "./comparison";
import { KINDS, LOOK } from "./kinds";
import { marksOf } from "./marks";

/** Parte de la hoja A4 donde va cada plano, y letra y número impresos, en mm. */
const WINDOW = { width: 131, height: 122 } as const;
const TEXT_MM = 2.7;
const MIN_TEXT_MM = 2.1;
const BADGE_MM = 2.3;

/** Una foto de la maqueta pesa unos 300 KB; con esto alcanza de sobra. */
const PICTURE_MAX = 3 * 1024 * 1024;
export const FORM_MAX = 9 * 1024 * 1024;
const JPEG = "data:image/jpeg;base64,";

const Picture = z
  .string()
  .max(PICTURE_MAX)
  // `/9j/` son los primeros bytes de todo JPEG.
  .refine(
    (text) =>
      text.startsWith(`${JPEG}/9j/`) && /^[A-Za-z0-9+/]+={0,2}$/.test(text.slice(JPEG.length)),
  )
  .transform((text) => text.slice(JPEG.length));
const Json = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: "custom", message: "no es JSON" });
    return z.NEVER;
  }
});

/** Lo que manda la pantalla. El plano no viene aquí: se lee de la base. */
export const SheetForm = z.object({
  antes: z.uuid(),
  despues: z.uuid(),
  /** Viven en el navegador: hay que creerle, pero solo si tienen la forma correcta. */
  terminaciones: Json.pipe(
    z.object({ before: SceneDoc.nullable(), after: SceneDoc.nullable() }),
  ).optional(),
  /** La maqueta de cada versión, o una sola con las dos encimadas. */
  fotoAntes: Picture.optional(),
  fotoDespues: Picture.optional(),
  fotoEncimadas: Picture.optional(),
});
export type SheetForm = z.infer<typeof SheetForm>;

export function readSheetForm(form: FormData): SheetForm | null {
  // Vacía es como no mandarla.
  const picture = (name: string): unknown => form.get(name) || undefined;
  const read = SheetForm.safeParse({
    antes: form.get("antes"),
    despues: form.get("despues"),
    terminaciones: form.get("terminaciones") ?? undefined,
    fotoAntes: picture("fotoAntes"),
    fotoDespues: picture("fotoDespues"),
    fotoEncimadas: picture("fotoEncimadas"),
  });
  return read.success ? read.data : null;
}

export interface SheetSide {
  seq: number;
  at: Date | null;
  doc: Doc;
}

type Bounds = Drawing["bounds"];
export const union = (a: Bounds, b: Bounds): Bounds => ({
  min_x: Math.min(a.min_x, b.min_x),
  min_y: Math.min(a.min_y, b.min_y),
  max_x: Math.max(a.max_x, b.max_x),
  max_y: Math.max(a.max_y, b.max_y),
});

/** Entrada del exportador de Python (`cad_worker.compare_sheet`). */
export function comparePayload(input: {
  company: string;
  name: string;
  before: SheetSide;
  after: SheetSide;
  scenes: Scenes;
  pictures: Pick<SheetForm, "fotoAntes" | "fotoDespues" | "fotoEncimadas">;
}): string {
  const { before, after, pictures } = input;
  const comparison: Comparison = comparisonOf(before.doc, after.doc, input.scenes);
  // La letra se elige para el papel, y las cotas se alejan según la letra: se mide y se dibuja.
  const rough = union(planDrawing(before.doc).bounds, planDrawing(after.doc).bounds);
  const scale = Math.max(
    (rough.max_x - rough.min_x) / WINDOW.width,
    (rough.max_y - rough.min_y) / WINDOW.height,
    1,
  );
  const options = { textMm: TEXT_MM * scale, minTextMm: MIN_TEXT_MM * scale };
  const drawings = {
    before: planDrawing(before.doc, options),
    after: planDrawing(after.doc, options),
  };
  const caption = ({ seq, at }: SheetSide): string =>
    `Versión ${seq}${at ? ` · ${chileanDate(at)}` : ""}`;
  const present = KINDS.filter((kind) => comparison.entries.some((entry) => entry.kind === kind));
  return JSON.stringify({
    title: { company: input.company, name: input.name },
    headline: comparison.headline,
    notes: comparison.notes,
    looks: LOOK,
    legend: present,
    view: union(drawings.before.bounds, drawings.after.bounds),
    sides: (["before", "after"] as const).map((side) => {
      const { doc } = input[side];
      const drawing = drawings[side];
      const { elements, rooms } = planExtras(doc, drawing);
      return {
        caption: caption(input[side]),
        drawing,
        elements,
        rooms,
        marks: marksOf(
          doc,
          drawing,
          comparison.entries,
          side,
          BADGE_MM * scale,
          rooms,
          drawing.text_mm,
        ),
      };
    }),
    changes: comparison.entries.map(({ n, kind, text }) => ({ n, kind, text })),
    pictures: (pictures.fotoEncimadas
      ? [
          {
            caption: `${caption(after)}. Lo tenue es cómo estaba en la versión ${before.seq}`,
            jpeg: pictures.fotoEncimadas,
          },
        ]
      : [
          { caption: caption(before), jpeg: pictures.fotoAntes },
          { caption: caption(after), jpeg: pictures.fotoDespues },
        ]
    ).filter(({ jpeg }) => jpeg !== undefined),
  });
}

export const compareFileName = (name: string, before: number, after: number): string =>
  `${plainName(name)}-v${before}-y-v${after}.pdf`;
