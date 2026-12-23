import { z } from "zod";

const metres = z.number().finite().min(-10_000).max(10_000);
const Spot = z.object({ x: metres, y: metres, z: metres });

/** De dónde salió una foto. Sirve para repetirla igual. */
export const PhotoFacts = z.object({
  /** Versión del plano que se ve en la foto. */
  revision: z.uuid(),
  version: z.number().int().min(1),
  width: z.number().int().min(16).max(8192),
  height: z.number().int().min(16).max(8192),
  samples: z.number().int().min(0).max(100_000),
  /** En metros, con y hacia arriba. `lens` es de una cámara de 35 mm. */
  camera: z.object({ position: Spot, target: Spot, lens: z.number().min(8).max(200) }),
  /** Solo en los renders realistas: dónde se calculó, cuánto demoró y cuánto costó, aproximado. */
  render: z
    .object({
      engine: z.enum(["modal", "local"]),
      seconds: z.number().min(0),
      usd: z.number().min(0),
    })
    .optional(),
});
export type PhotoFacts = z.infer<typeof PhotoFacts>;

/** Lo que manda la pantalla. El número de versión y de dónde salió los pone el servidor. */
export const PhotoSent = PhotoFacts.omit({ version: true, render: true });
export type PhotoSent = z.infer<typeof PhotoSent>;

export interface SavedPhoto extends PhotoFacts {
  id: string;
  at: string;
}
