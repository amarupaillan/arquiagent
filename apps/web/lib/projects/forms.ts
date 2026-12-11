import { z } from "zod";

export const PROJECT_START_KINDS = ["blank", "image", "pdf"] as const;
export type ProjectStartKind = (typeof PROJECT_START_KINDS)[number];

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Ponga un nombre al proyecto.").max(120),
  clientName: z.string().trim().max(120).optional(),
  address: z.string().trim().max(200).optional(),
  start: z.enum(PROJECT_START_KINDS, { error: "Elija cómo empezar el proyecto." }),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const INVITE_ROLES = ["architect", "operator", "viewer", "admin"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

export const ROLE_LABELS: Record<InviteRole, string> = {
  admin: "Administrador",
  operator: "Operador",
  architect: "Arquitecto",
  viewer: "Solo lectura",
};

export const inviteSchema = z.object({
  email: z.email("Ingrese un correo válido.").max(254),
  role: z.enum(INVITE_ROLES, { error: "Elija un rol válido." }),
});

/**
 * True si el admin se está invitando a sí mismo. Invitar usa service_role, que no pasa por el
 * disparador membership_guard_own: sin esta guarda podría cambiar su propio rol.
 */
export function isSelfInvite(email: string, ownEmail: string | undefined): boolean {
  if (!ownEmail) return false;
  return email.trim().toLowerCase() === ownEmail.trim().toLowerCase();
}

export const passwordSchema = z
  .string()
  .min(12, "La contraseña debe tener al menos 12 caracteres.")
  .max(72, "La contraseña no puede superar 72 caracteres.");
