// Lo que las pantallas pueden usar de los proyectos (sin "server-only").
import { SOURCE_MAX_BYTES } from "../projects/source-files";

export interface Folder {
  id: string;
  name: string;
  about: string | null;
  location: string | null;
  kind: "kitchen";
  createdAt: string;
  /** Sus planos que no están en la papelera. */
  planIds: string[];
}

/** El mismo tope del bucket `documents` (migración 20261226120000). */
export const DOCUMENT_MAX_BYTES = SOURCE_MAX_BYTES;

/** Las clases de documento, qué dicen en pantalla y qué archivos acepta cada una. */
export const DOCUMENT_KINDS = {
  plan_source: {
    label: "Planos de origen",
    extensions: ["pdf", "dwg", "dxf", "dwfx", "svg", "png", "jpg", "jpeg", "webp"],
  },
  equipment_sheet: {
    label: "Fichas de equipos",
    extensions: ["pdf", "xlsx", "xls", "csv", "png", "jpg", "jpeg"],
  },
  section: { label: "Cortes y alturas", extensions: ["pdf", "dwg", "dxf", "png", "jpg", "jpeg"] },
  installation: {
    label: "Instalaciones",
    extensions: ["pdf", "dwg", "dxf", "png", "jpg", "jpeg"],
  },
  catalog: { label: "Catálogos", extensions: ["pdf", "xlsx", "xls", "csv"] },
  photo: { label: "Fotos del local", extensions: ["jpg", "jpeg", "png", "webp"] },
} as const satisfies Record<string, { label: string; extensions: readonly string[] }>;

export type DocumentKind = keyof typeof DOCUMENT_KINDS;

export const isDocumentKind = (value: unknown): value is DocumentKind =>
  typeof value === "string" && Object.hasOwn(DOCUMENT_KINDS, value);

export interface FolderDocument {
  id: string;
  kind: DocumentKind;
  name: string;
  bytes: number;
  createdAt: string;
}
