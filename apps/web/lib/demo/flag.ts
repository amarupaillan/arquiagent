/** Sin pedir la IA de verdad con todas sus letras, la demostración no gasta. */
export const fakeAi = (env: Readonly<Record<string, string | undefined>> = process.env): boolean =>
  env.ARQUIAGENT_DEMO_AI === "fake" ||
  (env.ARQUIAGENT_DEMO === "1" && env.ARQUIAGENT_DEMO_AI !== "real");

/**
 * La demostración deja entrar sin contraseña, así que solo contesta a este mismo equipo y a sus
 * propias páginas: otra página web abierta en el navegador no puede mandarle nada.
 */
export function isOwnRequest(headers: Headers, url: { host: string }): boolean {
  const host = headers.get("host") ?? url.host;
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host)) return false;
  const origin = headers.get("origin");
  return origin === null || origin === `http://${host}`;
}

/**
 * Modo demostración (`ARQUIAGENT_DEMO=1`): la app corre con datos de ejemplo en un archivo local, sin
 * base alojada y con una persona de prueba que ya entró. Como se salta el ingreso, en producción se
 * niega a funcionar en vez de ignorarse.
 *
 * Este es el único archivo de `lib/demo` que el resto de la app importa de forma directa. Lo demás se
 * carga con `import()` y detrás de esta función.
 */
export function demoMode(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  if (env.ARQUIAGENT_DEMO !== "1") return false;
  if (env.NODE_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error(
      "ARQUIAGENT_DEMO=1 no se puede usar en producción: deja entrar sin contraseña.",
    );
  }
  return true;
}
