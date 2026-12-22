/** `attachment; filename="cocina-v3.dxf"` → `cocina-v3.dxf`. */
export const fileNameOf = (disposition: string | null, fallback: string): string =>
  /filename="([^"/\\]+)"/.exec(disposition ?? "")?.[1] ?? fallback;

export type ShareResult = "shared" | "cancelled" | "tap-again" | "unsupported";

/** Lo que usa de `navigator`. En el computador y en http puede no existir. */
export interface Sharer {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
}

/**
 * Abre el menú de compartir. El iPad solo lo permite poco después de un toque, y hacer el archivo
 * toma unos segundos: si se pasó, hay que tocar de nuevo con el archivo ya listo.
 */
export async function shareFile(file: File, sharer: Sharer): Promise<ShareResult> {
  const data: ShareData = { files: [file] };
  if (!sharer.share || !sharer.canShare?.(data)) return "unsupported";
  try {
    await sharer.share(data);
    return "shared";
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    // InvalidStateError: el menú de compartir ya está abierto.
    if (name === "AbortError" || name === "InvalidStateError") return "cancelled";
    if (name === "NotAllowedError") return "tap-again";
    return "unsupported";
  }
}
