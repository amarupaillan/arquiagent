import { IMPORT_MAX_BYTES } from "../imports/file-kind.ts";
import {
  AS_PHOTO,
  type Format,
  LIST_MAX_BYTES,
  LISTS,
  MEASURED,
  NOT_READ,
} from "../imports/formats.ts";

/**
 * Qué se puede subir en cada lugar de la app. Los topes y los formatos salen del código que lee los
 * archivos, y `tests/uploads.test.ts` revisa que lo que se promete aquí sea lo que se acepta.
 */
export interface UploadGuide {
  /** Con el que conviene en primer lugar. Lo que no se puede leer dice cómo sacar algo que sí. */
  formats: readonly Format[];
  max: string;
  example: string;
}

export const mb = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MB`;

export const PLAN_GUIDE: UploadGuide = {
  formats: [...MEASURED, ...AS_PHOTO, ...NOT_READ],
  max: `Hasta ${mb(IMPORT_MAX_BYTES)}.`,
  example: "la planta de la cocina, exportada a PDF desde AutoCAD, con sus cotas a la vista.",
};

export const CODES_GUIDE: UploadGuide = {
  formats: LISTS,
  max: `Hasta ${mb(LIST_MAX_BYTES)}.`,
  example:
    "un Excel con el número, el equipo, la marca, el modelo y la cantidad, cada uno en su columna y con su título.",
};

/** Donde solo cabe una línea. */
export const CHAT_PHOTO = "Foto (JPG, PNG, HEIC) o PDF, del que uso la primera página.";
export const SEARCH_PHOTO =
  "La foto puede ser JPG, PNG o HEIC. Que se vea el equipo completo o su placa, con la marca y el modelo.";
