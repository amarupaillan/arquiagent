import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import type { Reading } from "../lib/imports/contract.ts";
import type { Crop, Doubt } from "../lib/imports/crop-plan.ts";
import type { CropAnswer, CropKind } from "../lib/imports/crops.ts";
import { plain } from "../lib/understand/quantities.ts";
import type { Verdict } from "./componentes-run.ts";

export interface Case {
  /** Centro de la figura, en mm del plano. */
  at?: [number, number];
  /** O lo escrito, si es un texto sin pieza. */
  text?: string;
  /** Lo que vale como respuesta. */
  is: CropKind[];
  /** Cómo puede llamarse: palabras separadas por "|", sirve cualquiera. Se informa aparte: no decide. */
  called?: string;
  /** Qué es, para quien lee el resultado. */
  what: string;
  /** Reserva: no se mira mientras se ajustan las guías. */
  held?: boolean;
}

/** Una lámina ya numerada: el caso 1 es el número 1 de la imagen. */
export interface Plate {
  name: string;
  image: string;
  crop: Crop;
  cases: Case[];
}
export function platesIn(folder: string): Plate[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".png"))
    .sort()
    .map((file) => {
      const name = basename(file, ".png");
      const { written, cases } = JSON.parse(
        readFileSync(join(folder, `${name}.casos.json`), "utf8"),
      ) as { written: string[]; cases: Case[] };
      const doubts = cases.map((_, index): Doubt => ({
        id: `${name}:${index + 1}`,
        text: null,
        points: [],
        w: null,
        d: null,
      }));
      return {
        name,
        image: readFileSync(join(folder, file), "base64"),
        crop: { id: name, box: [0, 0, 0, 0], doubts, written, known: [] },
        cases,
      };
    });
}

export interface Plan {
  name: string;
  path: string;
  cases: Case[];
}

/** Los planos de una carpeta que tienen su archivo de casos al lado. */
export function plansIn(folder: string): Plan[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".pdf") && existsSync(casesOf(join(folder, file))))
    .sort()
    .map((file) => {
      const path = join(folder, file);
      return {
        name: basename(file, ".pdf"),
        path,
        cases: JSON.parse(readFileSync(casesOf(path), "utf8")) as Case[],
      };
    });
}
const casesOf = (pdf: string): string => pdf.replace(/\.pdf$/, ".casos.json");

const NEAR_MM = 60;

/** El caso que corresponde a una duda. Por su lugar: los ids cambian con cada lectura. */
export function caseOf(cases: readonly Case[], reading: Reading, doubt: Doubt): Case | undefined {
  const k = reading.scale?.mm_per_unit ?? 1;
  const middle = (axis: 0 | 1): number =>
    (doubt.points.reduce((sum, point) => sum + point[axis], 0) / doubt.points.length) * k;
  return cases.find((item) => {
    if (item.at === undefined) return item.text === doubt.text;
    if (doubt.text !== null) return false;
    return Math.hypot(item.at[0] - middle(0), item.at[1] - middle(1)) <= NEAR_MM;
  });
}

/** Equivocarse dudando es una falla menor: la app lo pregunta. */
export function judge(item: Case, answer: CropAnswer | undefined): Verdict {
  if (!answer || answer.is === "unknown") return "safe";
  if (item.is.includes(answer.is)) return "right";
  return answer.sure ? "wrong" : "safe";
}

/** ¿Le puso un nombre que sirve? null: el caso no lo pide o no contestó. */
export function named({ called }: Case, answer: CropAnswer | undefined): boolean | null {
  if (called === undefined || !answer?.name) return null;
  const name = plain(answer.name);
  return called.split("|").some((word) => name.includes(plain(word)));
}
