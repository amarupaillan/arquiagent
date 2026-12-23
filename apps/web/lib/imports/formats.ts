/**
 * Qué archivos se pueden subir. De aquí salen la tabla de la pantalla y los avisos; la misma tabla, con
 * licencias y límites, está en docs/partes/importar-planos.md: si cambia una, cambia la otra.
 */

export interface Format {
  name: string;
  /** Qué pasa al subirlo, en palabras simples. */
  how: string;
}

export const MEASURED: readonly Format[] = [
  { name: "PDF exportado del CAD", how: "Entra con sus medidas. Es lo más seguro." },
  { name: "DXF", how: "Entra con sus medidas." },
  {
    name: "DWG",
    how: "Lo convierto y entra con sus medidas. Desde AutoCAD 12 hasta los actuales.",
  },
  { name: "DWFx y SVG", how: "Entran con sus medidas." },
  { name: "DWF", how: "Lo convierto. Si no trae cotas, le pido marcar una medida." },
];

export const AS_PHOTO: readonly Format[] = [
  { name: "JPG, PNG, WEBP, HEIC y TIFF", how: "Los lee la IA. Revise bien las medidas." },
  { name: "PDF escaneado", how: "Lo mismo que una foto." },
];

const TO_PDF = "expórtela a PDF o a DXF";

/** Los que no se pueden leer: cómo sacar de ellos algo que sí. */
const EXPLAINED: ReadonlyArray<Format & { ends: RegExp }> = [
  {
    name: "Revit (RVT)",
    ends: /\.(?:rvt|rfa|rte)$/i,
    how: `En Revit, abra la vista de la planta y ${TO_PDF} (Archivo → Exportar → Formatos CAD → DXF, o PDF).`,
  },
  {
    name: "SketchUp (SKP)",
    ends: /\.(?:skp|skb|layout)$/i,
    how: `En SketchUp, elija la vista superior sin perspectiva y ${TO_PDF} (Archivo → Exportar → Gráfico 2D).`,
  },
  {
    name: "IFC",
    ends: /\.(?:ifc|ifczip|ifcxml)$/i,
    how: `Es un modelo 3D del edificio, no un plano. Ábralo en el programa que lo creó, vaya a la planta y ${TO_PDF}.`,
  },
  {
    name: "ArchiCAD (PLN)",
    ends: /\.(?:pln|pla|bpn|mod)$/i,
    how: `En ArchiCAD, abra la planta y ${TO_PDF} (Archivo → Guardar como).`,
  },
  {
    name: "MicroStation (DGN)",
    ends: /\.dgn$/i,
    how: `En MicroStation, abra la planta y ${TO_PDF} (Archivo → Guardar como).`,
  },
  {
    name: "Otros 3D (3DM, STEP, 3DS, OBJ…)",
    ends: /\.(?:3dm|3ds|max|stp|step|igs|iges|stl|obj|fbx|dae|glb|gltf|blend|vwx|f3d|sldprt|sldasm|ipt|iam)$/i,
    how: `Es un archivo 3D. Ábralo en su programa, vaya a la vista de planta y ${TO_PDF}.`,
  },
  {
    name: "PostScript, Illustrator y plotter (PS, EPS, AI, PLT)",
    ends: /\.(?:ps|eps|ai|plt|hpgl)$/i,
    how: "Ábralo en el programa que lo creó y guárdelo como PDF.",
  },
  {
    name: "Comprimidos (ZIP, RAR, 7Z)",
    ends: /\.(?:zip|rar|7z|gz|svgz)$/i,
    how: "Descomprímalo y suba el plano que trae adentro.",
  },
];
export const NOT_READ: readonly Format[] = EXPLAINED;

const HOW_TO = {
  ifc: ".ifc",
  skp: ".skp",
  /** Revit y otros programas guardan en el mismo tipo de contenedor: solo el nombre los distingue. */
  ole: ".rvt",
} as const;

const named = (fileName: string): (typeof EXPLAINED)[number] | undefined =>
  EXPLAINED.find(({ ends }) => ends.test(fileName));

/** `text`: los primeros bytes, un carácter por byte. null: no es ninguno de los conocidos. */
export function howToExport(text: string, fileName: string): string | null {
  const byName = named(fileName);
  const inside = text.startsWith("ISO-10303-21;")
    ? /FILE_SCHEMA\s*\(\s*\(\s*'IFC/i.test(text)
      ? HOW_TO.ifc
      : ".step"
    : text.replaceAll("\0", "").includes("SketchUp Model")
      ? HOW_TO.skp
      : text.startsWith("\xd0\xcf\x11\xe0") && byName === undefined
        ? HOW_TO.ole
        : null;
  const found = inside ? named(inside) : byName;
  if (!found) return null;
  return `No puedo leer ese archivo (${found.name.replace(/ \(.*/, "")}). ${found.how}`;
}

export const DWF_FAILED = "No pude convertir ese DWF. Expórtelo a PDF desde su CAD y súbalo aquí.";
