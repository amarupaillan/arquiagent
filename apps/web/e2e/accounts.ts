// Cuentas de prueba para la base local de Supabase (CLI). Nunca apuntan a un proyecto real:
// global-setup.ts se niega a correr si la URL no es local.
export const SEED_ORG_ID = "00000000-0000-4000-8000-000000000001";
export const SEED_PROJECT_ID = "00000000-0000-4000-8000-000000000101";

export const E2E_ADMIN_EMAIL = "e2e-admin@example.com";
export const E2E_VIEWER_EMAIL = "e2e-viewer@example.com";
export const E2E_ARCHITECT_EMAIL = "e2e-architect@example.com";
export const E2E_OUTSIDER_EMAIL = "e2e-outsider@example.com";

/** Contraseñas aleatorias por corrida: se generan en global-setup y se pasan por variables de entorno. */
export function e2ePassword(role: "ADMIN" | "VIEWER" | "ARCHITECT" | "OUTSIDER"): string {
  const value = process.env[`E2E_${role}_PASSWORD`];
  if (!value) throw new Error(`Falta E2E_${role}_PASSWORD: global-setup no corrió.`);
  return value;
}
