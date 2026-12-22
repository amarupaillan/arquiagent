// Avisos del ingreso, sin dependencias de Next ni de Supabase (los usan el servidor y el formulario).

export type AuthFormState = { error?: string; message?: string } | undefined;

export const NO_CONNECTION =
  "No hay conexión con el servicio de cuentas. Revise el wifi y vuelva a intentarlo en un minuto. Su contraseña no es el problema.";

/** Supabase no respondió o falló por dentro: no se sabe si la clave estaba buena. */
export function isConnectionFailure(error: { status?: number | undefined }): boolean {
  return !error.status || error.status >= 500;
}

/** El navegador lanza `TypeError` si no llega a la app. Lo demás (la redirección de Next) sigue. */
export async function sendSignIn(
  send: (previous: AuthFormState, form: FormData) => Promise<AuthFormState>,
  previous: AuthFormState,
  form: FormData,
): Promise<AuthFormState> {
  try {
    return await send(previous, form);
  } catch (error) {
    if (error instanceof TypeError) return { error: NO_CONNECTION };
    throw error;
  }
}
