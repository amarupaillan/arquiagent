"use server";

import { notFound, redirect } from "next/navigation";

import {
  CAN_EDIT_BACKGROUND,
  CAN_EDIT_PROJECTS,
  requireMember,
  requireRole,
} from "../../../lib/auth/session";
import { planBackgroundUpload } from "../../../lib/projects/background-upload";
import {
  signedBackgroundUrl,
  type BackgroundUrlResult,
} from "../../../lib/projects/background-url";
import { updatedExactlyOne } from "../../../lib/projects/updates";
import { randomUUID } from "node:crypto";
import {
  backgroundSettingsSchema,
  calibrationSettingsSchema,
  readProjectSettings,
  toSettingsJson,
  type ProjectSettings,
} from "../../../lib/projects/settings";
import { calibrationFromPoints } from "../../../lib/projects/calibration";
import { createProjectSchema } from "../../../lib/projects/forms";
import { readObjectHead } from "../../../lib/projects/object-head";
import {
  SIGNED_READ_SECONDS,
  extensionForMime,
  isPathInProject,
} from "../../../lib/projects/storage-paths";
import {
  BACKGROUND_KINDS,
  SOURCE_MAX_BYTES,
  kindFromFileName,
  verifySourceContent,
} from "../../../lib/projects/source-files";
import { createServerSupabase } from "../../../lib/supabase/server";

export type ActionResult = { error?: string } | undefined;

export async function createProject(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const member = await requireRole(CAN_EDIT_PROJECTS);

  const parsed = createProjectSchema.safeParse({
    name: formData.get("name") ?? "",
    clientName: formData.get("clientName") || undefined,
    address: formData.get("address") || undefined,
    start: formData.get("start") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Revise los datos del proyecto." };
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("project")
    .insert({
      org_id: member.orgId,
      name: parsed.data.name,
      client_name: parsed.data.clientName || null,
      address: parsed.data.address || null,
      created_by: member.userId,
      settings: {},
    })
    .select("id")
    .single();
  if (error || !data) {
    return { error: "No pudimos crear el proyecto. Intente de nuevo." };
  }

  if (parsed.data.start === "blank") {
    redirect(`/proyectos/${data.id}`);
  }
  redirect(`/proyectos/${data.id}/fondo`);
}

async function loadProjectSettings(projectId: string) {
  const supabase = await createServerSupabase();
  const { data: project } = await supabase
    .from("project")
    .select("id, org_id, settings, trashed_at")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) notFound();
  // En la papelera no se cambia: ahí mismo se recupera (D57).
  if (project.trashed_at) redirect("/papelera");
  return { supabase, project, settings: readProjectSettings(project.settings) };
}

export type PrepareBackgroundInput = {
  projectId: string;
  fileName: string;
  mime: string;
  size: number;
};

export type PrepareBackgroundResult = { error?: string; path?: string };

/**
 * Paso 1 de la subida. Se autoriza ANTES de escribir en Storage: quien no puede actualizar el
 * proyecto (RLS `project_update_operator` o `project_update_architect`) no sube nada.
 */
export async function prepareBackgroundUpload(
  input: PrepareBackgroundInput,
): Promise<PrepareBackgroundResult> {
  await requireRole(CAN_EDIT_BACKGROUND);
  const { project } = await loadProjectSettings(input.projectId);
  const plan = planBackgroundUpload({
    orgId: project.org_id,
    projectId: project.id,
    fileName: input.fileName,
    mime: input.mime,
    size: input.size,
    token: randomUUID().replace(/-/g, ""),
  });
  if (!plan.ok) return { error: plan.error };
  return { path: plan.path };
}

export type SaveBackgroundInput = {
  projectId: string;
  path: string;
  name: string;
  mime: string;
  width: number;
  height: number;
};

/**
 * Registra el fondo ya subido a Storage. Valida ruta, tipo, tamaño, que el archivo exista y que su
 * contenido tenga la firma del tipo declarado (D35). Lo puede hacer el arquitecto (D34).
 */
export async function saveBackground(input: SaveBackgroundInput): Promise<ActionResult> {
  await requireRole(CAN_EDIT_BACKGROUND);
  const { supabase, project, settings } = await loadProjectSettings(input.projectId);

  if (!isPathInProject(input.path, project.org_id, project.id)) {
    return { error: "La ruta del archivo no corresponde a este proyecto." };
  }
  const extension = extensionForMime(input.mime);
  if (extension === null || !input.path.endsWith(`.${extension}`)) {
    return { error: "Tipo de archivo no permitido. Use PNG, JPG, WEBP o PDF." };
  }
  const kind = kindFromFileName(input.path);
  if (kind === null || !BACKGROUND_KINDS.includes(kind)) {
    return { error: "Tipo de archivo no permitido. Use PNG, JPG, WEBP o PDF." };
  }

  const isPdf = input.mime === "application/pdf";
  const background = backgroundSettingsSchema.safeParse({
    type: isPdf ? "pdf" : "image",
    path: input.path,
    name: input.name.slice(0, 120),
    width: input.width,
    height: input.height,
    unit: isPdf ? "pt" : "px",
  });
  if (!background.success) {
    return { error: "No pudimos leer las dimensiones del archivo." };
  }

  // Confirma que el objeto existe en el listado de su carpeta y que no supera 50 MB (D35). La
  // escritura la autoriza RLS de Storage; la ruta de la UI se cierra con prepareBackgroundUpload.
  const folder = input.path.slice(0, input.path.lastIndexOf("/"));
  const fileName = input.path.slice(input.path.lastIndexOf("/") + 1);
  const { data: listed } = await supabase.storage
    .from("sources")
    .list(folder, { limit: 100, search: fileName });
  const entry = listed?.find((item) => item.name === fileName);
  if (!entry) {
    return { error: "El archivo no está en Storage. Vuelva a subirlo." };
  }
  const storedSize = entry.metadata?.size;
  if (typeof storedSize === "number" && storedSize > SOURCE_MAX_BYTES) {
    return { error: "El archivo supera 50 MB." };
  }

  // Firma del contenido: se lee el inicio del objeto ya subido, no lo que declaró el navegador.
  const signed = await supabase.storage
    .from("sources")
    .createSignedUrl(input.path, SIGNED_READ_SECONDS);
  const head = signed.data?.signedUrl ? await readObjectHead(signed.data.signedUrl) : null;
  if (!head || !verifySourceContent(kind, head)) {
    return {
      error: "El contenido no coincide con el tipo de archivo. Vuelva a subirlo con otro archivo.",
    };
  }

  // Un fondo nuevo invalida la calibración anterior.
  const next: ProjectSettings = { ...settings, background: background.data };
  delete next.calibration;
  const { data, error } = await supabase
    .from("project")
    .update({ settings: toSettingsJson(next) })
    .eq("id", project.id)
    .select("id");
  if (error || !updatedExactlyOne(data)) {
    return {
      error: "No pudimos guardar el fondo. Revise que tenga permiso para editar el proyecto.",
    };
  }

  redirect(`/proyectos/${project.id}/calibrar`);
}

/**
 * URL firmada de 15 minutos para mostrar el fondo (D35). Lee con la sesión del usuario: si RLS no
 * deja ver el proyecto o leer el objeto (no es miembro), no se entrega nada.
 */
export async function getBackgroundUrl(projectId: string): Promise<BackgroundUrlResult> {
  await requireMember();
  const { supabase, project, settings } = await loadProjectSettings(projectId);
  return signedBackgroundUrl(supabase.storage.from("sources"), project, settings.background);
}

export type SaveCalibrationInput = {
  projectId: string;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  distanceMm: number;
};

/** Guarda la escala. Recalcula en el servidor: el cliente no decide mm por unidad. */
export async function saveCalibration(input: SaveCalibrationInput): Promise<ActionResult> {
  await requireRole(CAN_EDIT_BACKGROUND);
  const { supabase, project, settings } = await loadProjectSettings(input.projectId);
  const background = settings.background;
  if (!background) {
    return { error: "Primero cargue el fondo del proyecto." };
  }

  const inside = [input.p1, input.p2].every(
    (point) =>
      point.x >= 0 && point.x <= background.width && point.y >= 0 && point.y <= background.height,
  );
  if (!inside) {
    return { error: "Los puntos quedaron fuera del fondo." };
  }

  const result = calibrationFromPoints(input);
  if (!result.ok) {
    return { error: result.error };
  }
  const calibration = calibrationSettingsSchema.safeParse(result.value);
  if (!calibration.success) {
    return { error: "La calibración no es válida." };
  }

  const { data, error } = await supabase
    .from("project")
    .update({ settings: toSettingsJson({ ...settings, calibration: calibration.data }) })
    .eq("id", project.id)
    .select("id");
  if (error || !updatedExactlyOne(data)) {
    return {
      error: "No pudimos guardar la escala. Revise que tenga permiso para editar el proyecto.",
    };
  }

  redirect(`/proyectos/${project.id}`);
}
