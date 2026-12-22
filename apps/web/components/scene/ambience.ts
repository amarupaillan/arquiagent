/**
 * Punto de extensión: personas y ambiente hechos con IA, encima de una foto ya guardada. Todavía no
 * hay ninguna, y no se usa ninguna cuenta externa.
 *
 * Para que nunca toque muros, medidas ni equipos, no devuelve otra foto: solo una lámina transparente
 * del mismo tamaño, que se pone encima. La foto original queda guardada tal cual.
 *
 * El botón va en `render-view.tsx`, junto a "Descargar", y solo si `AMBIENCE` no es null.
 */
export interface AmbienceLayer {
  /** Texto del botón. */
  readonly label: string;
  /** PNG transparente con lo agregado, del mismo tamaño que la foto. */
  readonly draw: (photo: Blob, signal: AbortSignal) => Promise<Blob>;
}

export const AMBIENCE: AmbienceLayer | null = null;
