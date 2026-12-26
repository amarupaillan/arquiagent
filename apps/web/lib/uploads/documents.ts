import { DOCUMENT_KINDS, DOCUMENT_MAX_BYTES, type DocumentKind } from "../folders/types.ts";
import { mb, type UploadGuide } from "./guides.ts";

/** Lo que solo una persona puede decir de cada clase. Los formatos y el tope salen de `lib/folders/types.ts`. */
const SAID: Readonly<Record<DocumentKind, { what: string; best: string; example: string }>> = {
  plan_source: {
    what: "Los planos que le mandaron, tal como llegaron. Para trabajar sobre uno, súbalo además con «Nuevo plano en este proyecto».",
    best: "Exportado del CAD conserva las medidas.",
    example: "la planta general del local que mandó el cliente.",
  },
  equipment_sheet: {
    what: "Las hojas que dicen las medidas y conexiones de cada equipo, o qué equipo es cada número del plano.",
    best: "Con texto que se pueda seleccionar, no escaneado.",
    example: "la ficha del horno, con sus medidas y su consumo eléctrico.",
  },
  section: {
    what: "Los dibujos que muestran el local de lado: altura del cielo, vigas y ductos.",
    best: "Exportado del CAD conserva las medidas.",
    example: "el corte A-A, con la altura del cielo anotada.",
  },
  installation: {
    what: "Los planos de agua, desagüe, gas, electricidad y ventilación.",
    best: "Exportado del CAD conserva las medidas.",
    example: "el plano de desagües de la cocina.",
  },
  catalog: {
    what: "La lista de productos de una marca, con sus modelos.",
    best: "Con texto que se pueda seleccionar, no escaneado.",
    example: "el catálogo de hornos de este año.",
  },
  photo: {
    what: "Fotos del lugar donde va la cocina.",
    best: "Es como las guarda la cámara, o casi todas.",
    example: "una foto desde cada esquina del local vacío.",
  },
};

export const documentSaid = (kind: DocumentKind): string => SAID[kind].what;

const LIST = new Intl.ListFormat("es", { type: "conjunction" });

/** Qué se puede subir en cada clase. El primer formato de la lista es el que conviene. */
export function documentGuide(kind: DocumentKind): UploadGuide {
  const { best, example } = SAID[kind];
  // JPEG es el mismo JPG: nombrar los dos confunde.
  const [first = "", ...rest] = DOCUMENT_KINDS[kind].extensions
    .filter((extension) => extension !== "jpeg")
    .map((extension) => extension.toUpperCase());
  return {
    formats: [
      { name: first, fate: "best", how: best },
      { name: LIST.format(rest), fate: "ok", how: "También se guardan." },
    ],
    max: `Hasta ${mb(DOCUMENT_MAX_BYTES)} cada archivo.`,
    example,
  };
}

/** Por qué no vale la pena mandar un archivo. null: se manda, y el servidor lo mira por dentro. */
export function documentRefusal(kind: DocumentKind, file: { name: string; size: number }) {
  if (file.size === 0) return "Está vacío: no trae nada adentro. Guárdelo de nuevo y súbalo.";
  if (file.size > DOCUMENT_MAX_BYTES) {
    return `Pesa más de ${mb(DOCUMENT_MAX_BYTES)}, que es el máximo. Divídalo o guárdelo más liviano.`;
  }
  return kind === "photo" && /\.hei[cf]$/i.test(file.name)
    ? "Es una foto HEIC, de iPhone. Ábrala, guárdela como JPG y súbala."
    : null;
}

export const sizeText = (bytes: number): string =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString("es-CL", { maximumFractionDigits: 1 })} MB`;
