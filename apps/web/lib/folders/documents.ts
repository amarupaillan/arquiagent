import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { Member } from "../auth/session";
import { howToExport } from "../imports/formats";
import { PlanError } from "../plans/errors";
import type { Db } from "../plans/store";
import { updatedExactlyOne } from "../projects/updates";
import { verifySourceContent } from "../projects/source-files";
import { isNotThere, refusal } from "./errors";
import {
  DOCUMENT_KINDS,
  DOCUMENT_MAX_BYTES,
  type DocumentKind,
  type FolderDocument,
  isDocumentKind,
} from "./types";

const BUCKET = "documents";

/** El tipo sale de la extensión, no de lo que diga el navegador. Todos están en la lista del bucket. */
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  dxf: "application/dxf",
  dwg: "application/acad",
  dwfx: "model/vnd.dwfx+xps",
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const ascii = (bytes: Uint8Array): string => String.fromCharCode(...bytes.subarray(0, 4096));
const signed =
  (kind: Parameters<typeof verifySourceContent>[0]) =>
  (head: Uint8Array): boolean =>
    verifySourceContent(kind, head);
const zipped = (head: Uint8Array): boolean => ascii(head).startsWith("PK\x03\x04");

/** Cómo se ve cada archivo por dentro: no basta con el nombre. */
const LOOKS: Record<string, (head: Uint8Array) => boolean> = {
  pdf: signed("pdf"),
  png: signed("png"),
  jpg: signed("jpg"),
  jpeg: signed("jpg"),
  webp: signed("webp"),
  dwg: signed("dwg"),
  dxf: (head) => signed("dxf")(head) || ascii(head).startsWith("AutoCAD Binary DXF"),
  dwfx: zipped,
  xlsx: zipped,
  xls: (head) => ascii(head).startsWith("\xd0\xcf\x11\xe0"),
  svg: (head) => /<svg[\s>]/i.test(ascii(head)),
  csv: (head) => !head.subarray(0, 4096).includes(0),
};

const missing = (): PlanError =>
  new PlanError(404, "NOT_FOUND", "Ya no encuentro ese documento. Vuelva a cargar la página.");
const bad = (message: string): PlanError => new PlanError(400, "BAD_INPUT", message);

const extensionOf = (name: string): string => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

const COLUMNS = "id, class, name, size_bytes, created_at";

interface Row {
  id: string;
  class: string;
  name: string;
  size_bytes: number;
  created_at: string;
}

const documentOf = (row: Row, kind: DocumentKind): FolderDocument => ({
  id: row.id,
  kind,
  name: row.name,
  bytes: row.size_bytes,
  createdAt: row.created_at,
});

export async function listDocuments(
  db: Db,
  member: Member,
  folderId: string,
): Promise<FolderDocument[]> {
  const { data, error } = await db
    .from("folder_document")
    .select(COLUMNS)
    .eq("org_id", member.orgId)
    .eq("folder_id", folderId)
    .is("removed_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    if (isNotThere(error.code)) return [];
    throw refusal(error);
  }
  return data.flatMap((row) => (isDocumentKind(row.class) ? [documentOf(row, row.class)] : []));
}

function checkFile(kind: DocumentKind, name: string, bytes: Uint8Array): void {
  const { label, extensions } = DOCUMENT_KINDS[kind];
  const allowed: readonly string[] = extensions;
  if (!allowed.includes(extensionOf(name))) {
    throw bad(
      howToExport(ascii(bytes), name) ??
        `En "${label}" van archivos ${allowed.join(", ")}. Guárdelo en uno de esos y súbalo de nuevo.`,
    );
  }
  if (bytes.length === 0) throw bad("El archivo está vacío. Revise cuál eligió.");
  if (bytes.length > DOCUMENT_MAX_BYTES) {
    throw bad("El archivo supera 50 MB. Divídalo o exporte una versión más liviana.");
  }
  if (!LOOKS[extensionOf(name)]?.(bytes)) {
    throw bad(
      "Ese archivo no es lo que dice su nombre, o está dañado. Ábralo, guárdelo de nuevo y súbalo.",
    );
  }
}

/** `already`: el mismo archivo ya estaba en el proyecto, y no se guardó otra vez. */
export async function addDocument(
  db: Db,
  member: Member,
  folderId: string,
  kind: DocumentKind,
  file: { name: string; bytes: Uint8Array },
): Promise<{ document: FolderDocument; already: boolean }> {
  const name = file.name.trim().slice(-255);
  checkFile(kind, name, file.bytes);

  // Se mira antes de subir: lo que entra al almacenamiento ya no se puede borrar.
  const folder = await db
    .from("folder")
    .select("id")
    .eq("id", folderId)
    .eq("org_id", member.orgId)
    .is("trashed_at", null)
    .maybeSingle();
  if (folder.error) throw refusal(folder.error);
  if (!folder.data) {
    throw new PlanError(404, "NOT_FOUND", "Ya no encuentro ese proyecto. Vuelva a cargar.");
  }

  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  const same = await db
    .from("folder_document")
    .select(`${COLUMNS}, removed_at`)
    .eq("org_id", member.orgId)
    .eq("folder_id", folderId)
    .eq("sha256", sha256)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (same.error) throw refusal(same.error);
  if (same.data) {
    // Si lo habían quitado, vuelve con la clase y el nombre de ahora.
    if (same.data.removed_at === null && isDocumentKind(same.data.class)) {
      return { document: documentOf(same.data, same.data.class), already: true };
    }
    const back = { class: kind, name, removed_at: null };
    await change(db, member, folderId, same.data.id, back);
    return { document: documentOf({ ...same.data, name }, kind), already: false };
  }

  const id = randomUUID();
  const extension = extensionOf(name);
  const path = `${member.orgId}/${folderId}/${id}.${extension}`;
  const uploaded = await db.storage
    .from(BUCKET)
    .upload(path, file.bytes, { contentType: MIME[extension], upsert: false });
  if (uploaded.error) {
    throw new PlanError(503, "UPLOAD_FAILED", "No pude guardar el archivo. Pruebe de nuevo.");
  }
  const { data, error } = await db
    .from("folder_document")
    .insert({
      id,
      org_id: member.orgId,
      folder_id: folderId,
      class: kind,
      name,
      storage_path: path,
      sha256,
      size_bytes: file.bytes.length,
    })
    .select(COLUMNS)
    .single();
  if (error) throw refusal(error);
  return { document: documentOf(data, kind), already: false };
}

export async function openDocument(
  db: Db,
  member: Member,
  folderId: string,
  documentId: string,
): Promise<{ name: string; mime: string; data: Blob }> {
  const found = await db
    .from("folder_document")
    .select("name, storage_path")
    .eq("id", documentId)
    .eq("folder_id", folderId)
    .eq("org_id", member.orgId)
    .is("removed_at", null)
    .maybeSingle();
  if (found.error) throw refusal(found.error);
  if (!found.data) throw missing();
  const { data, error } = await db.storage.from(BUCKET).download(found.data.storage_path);
  if (error || !data) throw missing();
  const mime = MIME[extensionOf(found.data.storage_path)] ?? "application/octet-stream";
  return { name: found.data.name, mime, data };
}

async function change(
  db: Db,
  member: Member,
  folderId: string,
  documentId: string,
  values: { removed_at: string | null; class?: DocumentKind; name?: string },
): Promise<void> {
  const { data, error } = await db
    .from("folder_document")
    .update(values)
    .eq("id", documentId)
    .eq("folder_id", folderId)
    .eq("org_id", member.orgId)
    .select("id");
  if (error) throw refusal(error);
  if (!updatedExactlyOne(data)) throw missing();
}

/** Lo saca de la lista o lo devuelve; el archivo se queda guardado. */
export function trashDocument(
  db: Db,
  member: Member,
  folderId: string,
  documentId: string,
  trashed: boolean,
): Promise<void> {
  return change(db, member, folderId, documentId, {
    removed_at: trashed ? new Date().toISOString() : null,
  });
}
