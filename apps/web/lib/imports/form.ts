import { z } from "zod";

import { PlanError } from "../plans/errors";
import { isJpeg, NAME_MAX, PHOTO_MAX_BYTES } from "../plans/message-form";
import { Changes } from "./changes";
import { ReadRequest } from "./contract";
import {
  type CadKind,
  fileKind,
  HEAD_BYTES,
  IMPORT_MAX_BYTES,
  isCad,
  NOT_CAD,
  refusal,
  TOO_BIG,
} from "./file-kind";

export interface CadUpload {
  bytes: Uint8Array;
  kind: CadKind;
  /** Nombre que le puso la persona: solo para mostrarlo. */
  fileName: string;
  request: ReadRequest;
}
export interface ImportForm extends CadUpload {
  changes: Changes;
  name: string;
  photo: Uint8Array | null;
  /** Plano que un primer intento alcanzó a crear. */
  plan: string | null;
}

/** Con la foto y lo demás del formulario. */
const BODY_MAX = IMPORT_MAX_BYTES + PHOTO_MAX_BYTES + 4 * 1024 * 1024;

const invalid = (message: string): PlanError => new PlanError(400, "INVALID", message);
const RETRY = "Algo se perdió en el camino. Elija el archivo de nuevo.";

/** El formulario, sin leer en memoria uno que ya dice pesar demasiado. */
export async function formOf(request: Request): Promise<FormData> {
  if (Number(request.headers.get("content-length") ?? 0) > BODY_MAX) {
    throw new PlanError(413, "TOO_BIG", TOO_BIG);
  }
  try {
    return await request.formData();
  } catch {
    throw invalid(RETRY);
  }
}

export async function readUpload(form: FormData): Promise<CadUpload> {
  const file = form.get("file");
  if (!(file instanceof Blob)) throw invalid("Elija un archivo.");
  const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
  const raw = file instanceof File ? file.name : "";
  const kind = fileKind(head, raw);
  const why = refusal(kind, file.size, head, raw);
  if (why !== null || !isCad(kind)) {
    throw new PlanError(file.size > IMPORT_MAX_BYTES ? 413 : 400, "FILE", why ?? NOT_CAD);
  }
  return {
    bytes: new Uint8Array(await file.arrayBuffer()),
    kind,
    fileName: shownName(raw, kind),
    request: jsonField(form, "request", ReadRequest),
  };
}

export async function readImportForm(form: FormData): Promise<ImportForm> {
  const upload = await readUpload(form);
  const name = z
    .string()
    .trim()
    .max(NAME_MAX)
    .safeParse(form.get("name") ?? "");
  if (!name.success) throw invalid(`El nombre es muy largo (máximo ${NAME_MAX} letras).`);
  const plan = z.uuid().nullable().safeParse(form.get("plan"));
  if (!plan.success) throw invalid("Ese plano no existe.");
  const photo = form.get("photo");
  let bytes: Uint8Array | null = null;
  if (photo instanceof Blob && photo.size > 0) {
    if (photo.size > PHOTO_MAX_BYTES) throw invalid("La imagen de la página es muy pesada.");
    bytes = new Uint8Array(await photo.arrayBuffer());
    if (!isJpeg(bytes)) throw invalid(RETRY);
  }
  return {
    ...upload,
    changes: jsonField(form, "changes", Changes),
    name: name.data,
    photo: bytes,
    plan: plan.data,
  };
}

function jsonField<T extends z.ZodType>(form: FormData, key: string, schema: T): z.infer<T> {
  const raw = form.get(key);
  let value: unknown = {};
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      throw invalid(RETRY);
    }
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw invalid(RETRY);
  return parsed.data;
}

/** `C:\planos\Cocina.PDF` → `Cocina.PDF`, sin caracteres invisibles y de un largo que se pueda leer. */
export function shownName(raw: string, kind: CadKind): string {
  const base = (raw.split(/[\\/]/).at(-1) ?? "").replace(/[\p{C}«»]/gu, "").trim();
  return base === "" ? `plano.${kind}` : base.slice(0, 120);
}

/** `Cocina Las Lomas.pdf` → `Cocina Las Lomas`: buen nombre para el plano si no se puso otro. */
export const planNameFrom = (fileName: string): string =>
  fileName
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .trim()
    .slice(0, NAME_MAX) || "Plano importado";
