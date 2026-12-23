import { z } from "zod";

/** Drawn with the 23 pieces of scene-core; `generico` is a plain volume. */
export const TEMPLATES = [
  "meson",
  "lavafondos",
  "repisa",
  "campana",
  "horno",
  "cocina",
  "refrigerador",
  "generico",
] as const;
export type Template = (typeof TEMPLATES)[number];

export const MARKERS = [
  "agua_fria",
  "agua_caliente",
  "gas",
  "desague",
  "enchufe",
  "tablero",
  "extraccion",
] as const;

const Ref = z.string().min(1).max(50);
const share = z.number().min(0).max(1);

/**
 * All that the model can say. There is no place in it for a size or a position in millimetres: it
 * names things by id, cuts a box by shares and points at a photo. The code does the measuring.
 */
export const Answer = z.strictObject({
  vanos: z
    .array(
      z.strictObject({
        id: Ref,
        tipo: z.enum(["puerta", "ventana", "paso"]),
        bisagra: z.enum(["izquierda", "derecha"]),
      }),
    )
    .max(100),
  /** One box that is really several things. Its pieces are named `<bulto>/1`, `<bulto>/2`… */
  partir: z
    .array(
      z.strictObject({
        bulto: Ref,
        /** ancho: from left to right seen from its front. alto: from the bottom up. */
        lado: z.enum(["ancho", "alto"]),
        cortes: z.array(share).min(1).max(5),
      }),
    )
    .max(50),
  equipos: z
    .array(
      z.strictObject({
        /** Several: they are one thing. */
        bultos: z.array(Ref).min(1).max(6),
        plantilla: z.enum(TEMPLATES),
        nombre: z.string().min(1).max(80),
        /** Bowls of a sink. */
        tazas: z.literal([1, 2, 3, 4]).optional(),
        /** Only when no template fits. See special.ts. */
        especial: z.string().max(4000).optional(),
      }),
    )
    .max(300),
  instalaciones: z
    .array(
      z.strictObject({
        tipo: z.enum(MARKERS),
        /** Id of a wall, or "piso". */
        en: Ref,
        foto: Ref,
        /** Where it is in that photo: from the left and from the top, 0 to 1. */
        u: share,
        v: share,
      }),
    )
    .max(60),
});
export type Answer = z.infer<typeof Answer>;

export const EMPTY_ANSWER: Answer = { vanos: [], partir: [], equipos: [], instalaciones: [] };
