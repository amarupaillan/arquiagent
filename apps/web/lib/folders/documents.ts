import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { Member } from "../auth/session";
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

/** Los que se pueden reconocer por dentro. */
const CHECKED: Record<string, Parameters<typeof verifySourceContent>[0]> = {
  pdf: "pdf",
  png: "png",
  jpg: "jpg",
  jpeg: "jpg",
  webp: "webp",
  dwg: "dwg",
};

const missing = (): PlanError =>
  new PlanError(404, "NOT_FOUND", "Ya no encuentro ese documento. Vuelva a cargar la página.");
const bad = (message: string): PlanError => new PlanError(400, "BAD_INPUT", message);

const extensionOf = (name: string): string => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

export async function listDocuments(
  db: Db,
  member: Member,
  folderId: string,
): Promise<FolderDocument[]> {
  const { data, error } = await db
    .from("folder_document")
    .select("id, class, name, size_bytes, created_at")
    .eq("org_id", member.orgId)
    .eq("folder_id", folderId)
    .is("removed_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    if (isNotThere(error.code)) return [];
    throw refusal(error);
  }
  return data.flatMap((row) =>
    isDocumentKind(row.class)
      ? [
          {
            id: row.id,
            kind: row.class,
            name: row.name,
            bytes: row.size_bytes,
            createdAt: row.created_at,
          },
        ]
      : [],
  );
}

export async function addDocument(
  db: Db,
  member: Member,
  folderId: string,
  kind: DocumentKind,
  file: { name: string; bytes: Uint8Array },
): Promise<string> {
  const name = file.name.trim().slice(-255);
  const extension = extensionOf(name);
  const allowed: readonly string[] = DOCUMENT_KINDS[kind].extensions;
  if (!allowed.includes(extension)) {
    throw bad(`En "${DOCUMENT_KINDS[kind].label}" van archivos ${allowed.join(", ")}.`);
  }
  if (file.bytes.length === 0) throw bad("El archivo está vacío.");
  if (file.bytes.length > DOCUMENT_MAX_BYTES) throw bad("El archivo supera 50 MB.");
  const checked = CHECKED[extension];
  if (checked && !verifySourceContent(checked, file.bytes.subarray(0, 512))) {
    throw bad("Ese archivo no es lo que dice su nombre.");
  }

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

  const id = randomUUID();
  const path = `${member.orgId}/${folderId}/${id}.${extension}`;
  const uploaded = await db.storage
    .from(BUCKET)
    .upload(path, file.bytes, { contentType: MIME[extension], upsert: false });
  if (uploaded.error) {
    throw new PlanError(503, "UPLOAD_FAILED", "No pude guardar el archivo. Pruebe de nuevo.");
  }
  const { error } = await db.from("folder_document").insert({
    id,
    org_id: member.orgId,
    folder_id: folderId,
    class: kind,
    name,
    storage_path: path,
    sha256: createHash("sha256").update(file.bytes).digest("hex"),
    size_bytes: file.bytes.length,
  });
  if (error) throw refusal(error);
  return id;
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

/** Lo saca de la lista; el archivo se queda guardado. */
export async function removeDocument(
  db: Db,
  member: Member,
  folderId: string,
  documentId: string,
): Promise<void> {
  const { data, error } = await db
    .from("folder_document")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", documentId)
    .eq("folder_id", folderId)
    .eq("org_id", member.orgId)
    .is("removed_at", null)
    .select("id");
  if (error) throw refusal(error);
  if (!updatedExactlyOne(data)) throw missing();
}
