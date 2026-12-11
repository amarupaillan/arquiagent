// D35: los archivos se leen solo por URL firmada de vencimiento corto (15 min para ver).
// La firma se pide con la sesión del usuario: Storage la niega si RLS no le deja leer el objeto.
import type { BackgroundSettings } from "./settings";
import { isPathInProject, SIGNED_READ_SECONDS } from "./storage-paths";

/** Lo mínimo del cliente de Storage (`supabase.storage.from(bucket)`) que se usa aquí. */
export type SignedUrlBucket = {
  createSignedUrl(
    path: string,
    expiresIn: number,
  ): Promise<{ data: { signedUrl: string } | null; error: unknown }>;
};

export type BackgroundUrlResult = { error?: string; url?: string };

/** URL firmada del fondo del proyecto. Nunca firma una ruta fuera de `<org>/<proyecto>/`. */
export async function signedBackgroundUrl(
  bucket: SignedUrlBucket,
  project: { id: string; org_id: string },
  background: BackgroundSettings | undefined,
): Promise<BackgroundUrlResult> {
  if (!background) return { error: "El proyecto no tiene fondo cargado." };
  if (!isPathInProject(background.path, project.org_id, project.id)) {
    return { error: "La ruta del fondo no corresponde a este proyecto." };
  }
  const { data, error } = await bucket.createSignedUrl(background.path, SIGNED_READ_SECONDS);
  if (error || !data?.signedUrl) {
    return { error: "No pudimos cargar el fondo. Recargue la página." };
  }
  return { url: data.signedUrl };
}
