import type { Fate, Format } from "../imports/formats.ts";
import { type FormatInfo, LIBRARY_FORMATS } from "../library/formats.ts";
import { FILE_MAX, FILES_MAX, PHOTO_MAX } from "../library/intake/unpack.ts";
import { mb, type UploadGuide } from "./guides.ts";

/** Lo que se puede traer de un equipo. Aparte de las otras guías para no cargar la tabla donde no se usa. */

const FATE_OF = { opens: "ok", partial: "partly", kept: "kept", no: "no" } as const;
const FATE_ORDER: readonly Fate[] = ["best", "ok", "partly", "kept", "no"];
const KIND = {
  model: "3D en ",
  drawing: "Dibujo en ",
  sheet: "Ficha en ",
  photo: "Foto ",
  package: "",
};
const named = ({ name, extensions: [first] }: FormatInfo): string =>
  name.toUpperCase().includes(first.toUpperCase()) ? name : `${name} (${first.toUpperCase()})`;

const LIST = new Intl.ListFormat("es", { type: "conjunction" });
/** "Familia de Revit" y "SketchUp" ya se explican solos: no llevan "3D en". */
const nounOf = (use: FormatInfo["use"], names: readonly string[]): string =>
  names.every((name) => name.endsWith(")")) ? "" : KIND[use];

/** La tabla de la librería en filas: los que corren la misma suerte van juntos. */
function equipmentRows(): Format[] {
  // Del equipo conviene su 3D y su ficha: el primero de cada uso es el mejor.
  const best = (["model", "sheet"] as const).map((use) =>
    LIBRARY_FORMATS.find((format) => format.use === use && format.state === "opens"),
  );
  const rows = new Map<
    string,
    { fate: Fate; how: string; use: FormatInfo["use"]; names: string[] }
  >();
  for (const format of LIBRARY_FORMATS) {
    const fate = best.includes(format) ? "best" : FATE_OF[format.state];
    const how = [format.what, format.instead].filter(Boolean).join(" ");
    const key = `${fate} ${format.use} ${how}`;
    const row = rows.get(key) ?? { fate, how, use: format.use, names: [] };
    row.names.push(named(format));
    rows.set(key, row);
  }
  return [...rows.values()]
    .toSorted((a, b) => FATE_ORDER.indexOf(a.fate) - FATE_ORDER.indexOf(b.fate))
    .map(({ fate, how, use, names }) => ({
      fate,
      how,
      name: `${nounOf(use, names)}${LIST.format(names)}`,
    }));
}

export const EQUIPMENT_GUIDE: UploadGuide = {
  formats: equipmentRows(),
  max: `Hasta ${mb(FILE_MAX)} cada archivo y ${mb(PHOTO_MAX)} cada foto. Hasta ${FILES_MAX} archivos por tanda.`,
  example: "una carpeta con el STEP del horno, su ficha en PDF y una foto.",
};
