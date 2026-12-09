"use server";

import { notFound, redirect } from "next/navigation";

import { CAN_EDIT_PROJECTS, CAN_UPLOAD_BACKGROUND, requireRole } from "../../../lib/auth/session";
import {
  backgroundSettingsSchema,
  calibrationSettingsSchema,
  readProjectSettings,
  toSettingsJson,
  type ProjectSettings,
} from "../../../lib/projects/settings";
import { calibrationFromPoints } from "../../../lib/projects/calibration";
import { createProjectSchema } from "../../../lib/projects/forms";
import { extensionForMime, isPathInProject } from "../../../lib/projects/storage-paths";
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
    .select("id, org_id, settings")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) notFound();
  return { supabase, project, settings: readProjectSettings(project.settings) };
}

export type SaveBackgroundInput = {
  projectId: string;
  path: string;
  name: string;
  mime: string;
  width: number;
  height: number;
};

/** Registra el fondo ya subido a Storage. Valida ruta, tipo y que el archivo exista. */
export async function saveBackground(input: SaveBackgroundInput): Promise<ActionResult> {
  await requireRole(CAN_UPLOAD_BACKGROUND);
  const { supabase, project, settings } = await loadProjectSettings(input.projectId);

  if (!isPathInProject(input.path, project.org_id, project.id)) {
    return { error: "La ruta del archivo no corresponde a este proyecto." };
  }
  const extension = extensionForMime(input.mime);
  if (extension === null || !input.path.endsWith(`.${extension}`)) {
    return { error: "Tipo de archivo no permitido. Use PNG, JPG, WEBP o PDF." };
  }

  const isPdf = input.mime === "application/pdf";
  const fondo = backgroundSettingsSchema.safeParse({
    tipo: isPdf ? "pdf" : "imagen",
    ruta: input.path,
    nombre: input.name.slice(0, 120),
    ancho: input.width,
    alto: input.height,
    unidad: isPdf ? "pt" : "px",
  });
  if (!fondo.success) {
    return { error: "No pudimos leer las dimensiones del archivo." };
  }

  // Confirma que el objeto existe y lo subió quien lo registra (RLS de Storage).
  const folder = input.path.slice(0, input.path.lastIndexOf("/"));
  const fileName = input.path.slice(input.path.lastIndexOf("/") + 1);
  const { data: listed } = await supabase.storage
    .from("sources")
    .list(folder, { limit: 100, search: fileName });
  if (!listed?.some((entry) => entry.name === fileName)) {
    return { error: "El archivo no está en Storage. Vuelva a subirlo." };
  }

  // Un fondo nuevo invalida la calibración anterior.
  const next: ProjectSettings = { ...settings, fondo: fondo.data };
  delete next.calibracion;
  const { error } = await supabase
    .from("project")
    .update({ settings: toSettingsJson(next) })
    .eq("id", project.id);
  if (error) {
    return { error: "No pudimos guardar el fondo." };
  }

  redirect(`/proyectos/${project.id}/calibrar`);
}

export type SaveCalibrationInput = {
  projectId: string;
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  distanceMm: number;
};

/** Guarda la escala. Recalcula en el servidor: el cliente no decide mm por unidad. */
export async function saveCalibration(input: SaveCalibrationInput): Promise<ActionResult> {
  await requireRole(CAN_EDIT_PROJECTS);
  const { supabase, project, settings } = await loadProjectSettings(input.projectId);
  if (!settings.fondo) {
    return { error: "Primero cargue el fondo del proyecto." };
  }

  const inside = [input.p1, input.p2].every(
    (point) =>
      point.x >= 0 &&
      point.x <= settings.fondo!.ancho &&
      point.y >= 0 &&
      point.y <= settings.fondo!.alto,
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

  const { error } = await supabase
    .from("project")
    .update({ settings: toSettingsJson({ ...settings, calibracion: calibration.data }) })
    .eq("id", project.id);
  if (error) {
    return { error: "No pudimos guardar la escala." };
  }

  redirect(`/proyectos/${project.id}`);
}
