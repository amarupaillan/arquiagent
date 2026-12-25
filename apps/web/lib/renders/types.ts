import { z } from "zod";

import { PhotoFacts } from "../photos/types.ts";

/** Tamaños que se ofrecen, por su lado más largo. */
export const SIZES = [
  { key: "borrador", side: 960, name: "Borrador", detail: "para revisar la luz y la cámara" },
  { key: "normal", side: 1920, name: "Normal", detail: "para la pantalla y el PDF" },
  { key: "grande", side: 3840, name: "4K", detail: "para imprimir grande" },
] as const;
export type SizeKey = (typeof SIZES)[number]["key"];

/** Lo que confirma la persona. El plano, con sus terminaciones y luces, no viene: es el de esa versión, tal como está en la base. */
export const RenderOrder = z.strictObject({
  revision: z.uuid(),
  camera: PhotoFacts.shape.camera,
  size: z.enum(["borrador", "normal", "grande"]),
  /** Ancho dividido por alto de lo que tenía en pantalla. */
  aspect: z.number().min(0.4).max(3),
  /** Aceptó que un producto cuyo 3D no llega salga con su forma simple. */
  plain_models: z.literal(true).optional(),
});
export type RenderOrder = z.infer<typeof RenderOrder>;

export const RENDER_STATES = [
  "preparing",
  "queued",
  "rendering",
  "ready",
  "failed",
  "cancelled",
] as const;
export type RenderState = (typeof RENDER_STATES)[number];
export type EngineName = "modal" | "local";

/** Un render, como lo ve la pantalla. */
export const RenderJob = z.object({
  id: z.string(),
  at: z.string(),
  state: z.enum(RENDER_STATES),
  engine: z.enum(["modal", "local"]),
  revision: z.uuid(),
  version: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  /** Por qué no resultó, en palabras. */
  message: z.string().optional(),
  /** La foto que dejó. */
  photo: z.string().optional(),
});
export type RenderJob = z.infer<typeof RenderJob>;

export const isActive = ({ state }: Pick<RenderJob, "state">): boolean =>
  state === "preparing" || state === "queued" || state === "rendering";

export const STATE_TEXT: Readonly<Record<RenderState, string>> = {
  preparing: "Preparando la escena",
  queued: "En cola",
  rendering: "Renderizando",
  ready: "Listo",
  failed: "No resultó",
  cancelled: "Cancelado",
};

/** Lo que se necesita saber antes de confirmar. */
export interface RenderOffer {
  /** null: este servidor no tiene dónde calcularlos. */
  engine: EngineName | null;
  /** Falta algo de la conexión: qué, en palabras. */
  problem?: string;
  /** Gasto del mes y tope, USD. Solo si se paga. */
  budget?: { spent: number; cap: number };
  /** El lado más largo que puede calcular, en píxeles. */
  biggest: number;
  /** Por tamaño: lo más que puede costar uno, USD. */
  most: Record<SizeKey, number>;
}

/** `MOST_PIXELS` de `services/render-worker`: una vista casi cuadrada en 4K se pasaría. */
const MOST_PIXELS = 3840 * 2880;

export function pixelsOf(
  size: SizeKey,
  aspect: number,
  biggest: number,
): { width: number; height: number } {
  const wanted = SIZES.find((item) => item.key === size)?.side ?? biggest;
  const long = aspect >= 1 ? aspect : 1 / aspect;
  // Pares: los programas que después abren la foto lo agradecen.
  const even = (n: number): number => Math.round(n / 2) * 2;
  const sized = (side: number): { width: number; height: number } =>
    aspect >= 1
      ? { width: side, height: even(side / aspect) }
      : { width: even(side * aspect), height: side };
  const side = Math.min(wanted, biggest, Math.floor(Math.sqrt(MOST_PIXELS * long) / 2) * 2);
  const { width, height } = sized(side);
  // El redondeo puede pasarse por una línea.
  return width * height <= MOST_PIXELS ? { width, height } : sized(side - 2);
}
