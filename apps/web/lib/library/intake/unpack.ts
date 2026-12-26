import { kindOfFile, type Kind } from "./sort.ts";
import { readZip, ZipError } from "./zip.ts";

/** Un archivo listo para repartir. Los que vienen en un ZIP se abren recién cuando hacen falta. */
export interface Found {
  id: string;
  path: string;
  kind: Kind;
  size: number;
  open(): Promise<Blob>;
}
export interface Closed {
  path: string;
  why: string;
}
export interface Unpacked {
  found: Found[];
  /** Lo que no se pudo abrir o no sirve, con el motivo. */
  closed: Closed[];
}

const MB = 1024 * 1024;
export const FILE_MAX = 50 * MB;
export const PHOTO_MAX = 10 * MB;
/** Un ZIP dentro de otro se abre en memoria y ahí queda: el tope es de todos juntos. */
const INNER_ZIPS_MAX = 250 * MB;
export const FILES_MAX = 2000;

const ZIP_SAYS: Readonly<Record<ZipError["why"], string>> = {
  damaged: "Está dañado o incompleto. Bájelo de nuevo.",
  locked: "Tiene clave. Ábralo en el computador y traiga los archivos sueltos.",
  too_big: "Pesa más de 50 MB al abrirlo. Pida uno más liviano o una foto.",
  too_many: "Trae demasiados archivos. Divídalo en varios.",
  unsupported:
    "Está guardado de una forma que no abro. Ábralo en el computador y arrastre la carpeta.",
};
/** Por qué no se pudo abrir algo, en palabras. */
export const whyClosed = (error: unknown): string =>
  error instanceof ZipError
    ? ZIP_SAYS[error.why]
    : "No lo pude leer: se movió, o no ha bajado de la nube. Ábralo una vez y tráigalo de nuevo.";

export interface Picked {
  /** Con sus carpetas, si se soltó una carpeta. */
  path: string;
  file: Blob;
}

/** Abre los ZIP, incluso uno dentro de otro, y aparta lo que no sirve. No sube nada. */
export async function unpack(
  picked: readonly Picked[],
  from = 0,
  innerMax = INNER_ZIPS_MAX,
): Promise<Unpacked> {
  let left = innerMax;
  const found: Found[] = [];
  const closed: Closed[] = [];

  const take = (path: string, size: number, open: () => Promise<Blob>): void => {
    const kind = kindOfFile(path);
    if (typeof kind !== "string") closed.push({ path, why: kind.why });
    else if (size === 0)
      closed.push({ path, why: "Está vacío: no trae nada adentro. Pídalo o bájelo de nuevo." });
    else if (size > FILE_MAX)
      closed.push({
        path,
        why: "Pesa más de 50 MB, que es el máximo. Pida una versión más liviana.",
      });
    else if (kind === "photo" && size > PHOTO_MAX) {
      closed.push({
        path,
        why: "La foto pesa más de 10 MB, que es el máximo. Guárdela más chica.",
      });
    } else if (from + found.length >= FILES_MAX) {
      closed.push({ path, why: `Son más de ${FILES_MAX} archivos: tráigalo en otra tanda.` });
    } else found.push({ id: `f${from + found.length}`, path, kind, size, open });
  };

  const openZip = async (path: string, zip: Blob, inside: boolean): Promise<void> => {
    try {
      const folder = path.replace(/\.zip$/i, "");
      for (const entry of await readZip(zip)) {
        const full = `${folder}/${entry.path}`;
        if (!isZip(entry.path)) take(full, entry.size, () => entry.open(FILE_MAX));
        else if (inside)
          closed.push({ path: full, why: "Es un ZIP dentro de otro ZIP. Ábralo antes." });
        else if (entry.size > left) {
          closed.push({
            path: full,
            why: "Los ZIP que vienen dentro pesan demasiado juntos. Ábralo antes, o tráigalo aparte.",
          });
        } else {
          // Se cuenta antes de abrirlo: uno dañado también gastó memoria.
          left -= entry.size;
          await entry.open(entry.size).then(
            (inner) => openZip(full, inner, true),
            (error: unknown) => closed.push({ path: full, why: whyClosed(error) }),
          );
        }
      }
    } catch (error) {
      closed.push({ path, why: whyClosed(error) });
    }
  };

  for (const { path, file } of picked) {
    if (/(?:^|\/)\.[^/]*$/.test(path)) continue;
    if (isZip(path)) await openZip(path, file, false);
    else take(path, file.size, () => Promise.resolve(file));
  }
  return { found, closed };
}
const isZip = (path: string): boolean => /\.zip$/i.test(path);
