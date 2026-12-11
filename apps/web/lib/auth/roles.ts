// Roles que habilitan cada acción en la interfaz. La autorización real la hace RLS en la base;
// estas listas solo deciden qué se muestra y qué páginas redirigen. Sin "server-only": se prueba.
import type { Database } from "../database.types";

export type Role = Database["public"]["Enums"]["member_role"];

/** Crear proyectos (RLS `project_insert_operator`). */
export const CAN_EDIT_PROJECTS: readonly Role[] = ["operator", "admin"];

/**
 * D34: subir el fondo, asociarlo y calibrar la escala. Solo cambia `project.settings`
 * (RLS `project_update_operator` y `project_update_architect` con su disparador).
 */
export const CAN_EDIT_BACKGROUND: readonly Role[] = ["admin", "operator", "architect"];

/** Croquis, correcciones y versiones del plano (RLS `revision_insert_architect` e `intent_*`). */
export const CAN_DRAW: readonly Role[] = ["architect", "admin"];
