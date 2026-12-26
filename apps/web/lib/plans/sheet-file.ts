import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

import type { PlanDoc } from "@arquiagent/plan-contract";
import { type Doc, planSheet } from "@arquiagent/plan-core";
import { type IfcProduct, ifcJob } from "@arquiagent/scene-core";
import type { Page } from "@arquiagent/scene-core/drawings";

export const SHEET_TYPES = {
  pdf: "application/pdf",
  dxf: "application/dxf",
  ifc: "application/x-step",
} as const;
export type SheetFormat = keyof typeof SHEET_TYPES;

export interface SheetData {
  doc: Doc;
  company: string;
  name: string;
  version: number;
  /** Fecha de la versión que se exporta. */
  createdAt: Date;
}

const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
const FIRST_IFC_TIMEOUT_MS = 5 * 60_000;

/**
 * El programa y lo que va antes de `-I -m`. La librería de IFC pesa y no viene instalada: `uv run` la
 * agrega la primera vez que se pide, con las versiones de `uv.lock`. Con `CAD_PYTHON` ya tiene que estar.
 */
export function pythonFor(
  exporter: string,
  env: Readonly<Record<string, string | undefined>>,
): [string, ...string[]] {
  if (env.CAD_PYTHON) return [env.CAD_PYTHON];
  if (exporter !== "ifc_export") return [resolve(process.cwd(), "../../.venv/bin/python")];
  const uv = ["run", "--frozen", "--no-dev", "--directory", resolve(process.cwd(), "../..")];
  return [uvPath(env), ...uv, "--package", "arquiagent-cad-worker", "--extra", "ifc", "python"];
}

/**
 * `uv` no siempre está en el `PATH` de la app: en el Mac la arranca launchd con uno corto
 * (`infra/local-app.sh`). Se busca también donde sus instaladores lo dejan.
 */
export function uvPath(
  env: Readonly<Record<string, string | undefined>>,
  exists: (path: string) => boolean = existsSync,
): string {
  const home = env.HOME ? [join(env.HOME, ".local/bin"), join(env.HOME, ".cargo/bin")] : [];
  const folders = [...(env.PATH?.split(delimiter) ?? []), ...home];
  const found = [...folders, "/opt/homebrew/bin", "/usr/local/bin"]
    .filter(Boolean)
    .map((folder) => join(folder, "uv"))
    .find(exists);
  return found ?? "uv";
}

/** Entrada del exportador de Python (`cad_worker.plan_sheet`). */
export function sheetPayload(format: Exclude<SheetFormat, "ifc">, data: SheetData): string {
  return JSON.stringify({
    format,
    doc: data.doc,
    sheet: planSheet(data.doc),
    title: titleOf(data),
  });
}

/** Entrada de `cad_worker.views_sheet`: elevaciones, cortes y fabricación. */
export function viewsPayload(
  format: Exclude<SheetFormat, "ifc">,
  data: SheetData,
  pages: readonly Page[],
): string {
  return JSON.stringify({ format, pages, title: titleOf(data) });
}

/** Entrada de `cad_worker.ifc_export`: el modelo BIM. */
export function ifcPayload(
  planId: string,
  data: SheetData,
  products?: ReadonlyMap<string, IfcProduct>,
): string {
  const { company, name, version } = data;
  return JSON.stringify(
    ifcJob(data.doc as unknown as PlanDoc, planId, { company, name, version }, products),
  );
}

const titleOf = (data: SheetData) => ({
  company: data.company,
  name: data.name,
  version: data.version,
  date: chileanDate(data.createdAt),
  status: "Borrador",
});

/** 11-12-2026, según el reloj de Chile y no el del servidor. */
export function chileanDate(date: Date): string {
  return new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Santiago",
  }).format(date);
}

/** `Cocina Ñuñoa` v3 → `cocina-nunoa-v3.pdf`: sirve en cualquier computador. */
export function sheetFileName(name: string, version: number, format: SheetFormat | "xlsx"): string {
  return `${plainName(name)}-v${version}.${format}`;
}

/** Un nombre sin tildes ni símbolos, para un archivo. */
export function plainName(name: string): string {
  const plain = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return plain || "plano";
}

/** El PDF se abre en el navegador; el DXF y el IFC se bajan. */
export function sheetResponse(
  file: Uint8Array<ArrayBuffer>,
  format: SheetFormat,
  name: string,
): Response {
  const disposition = format === "pdf" ? "inline" : "attachment";
  return new Response(file, {
    headers: {
      "Content-Type": SHEET_TYPES[format],
      "Content-Length": String(file.byteLength),
      "Content-Disposition": `${disposition}; filename="${name}"`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Corre el exportador en un proceso aparte. Los datos van por la entrada estándar y el archivo
 * vuelve por la salida: no se arma ninguna línea de comandos con lo que escribió la persona.
 */
export function renderSheet(
  payload: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  exporter:
    | "plan_sheet"
    | "compare_sheet"
    | "views_sheet"
    | "quote_sheet"
    | "services_sheet"
    | "ifc_export" = "plan_sheet",
): Promise<Uint8Array<ArrayBuffer>> {
  const [python, ...before] = pythonFor(exporter, env);
  return new Promise((done, fail) => {
    const child = spawn(python, [...before, "-I", "-m", `cad_worker.${exporter}`], {
      env: { PATH: env.PATH, HOME: env.HOME, MPLBACKEND: "Agg", NODE_ENV: "production" },
      stdio: ["pipe", "pipe", "pipe"],
      // La primera exportación a IFC además instala su librería.
      timeout: exporter === "ifc_export" ? FIRST_IFC_TIMEOUT_MS : TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let complaint = "";
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      complaint = (complaint + chunk.toString("utf8")).slice(-500);
    });
    child.on("error", fail);
    // Si el proceso muere antes de leer todo, el error que importa es su código de salida.
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      if (code === 0 && size > 0 && size <= MAX_OUTPUT_BYTES) {
        done(new Uint8Array(Buffer.concat(chunks)));
      } else {
        fail(new Error(`exportador: código ${code}. ${complaint.trim()}`));
      }
    });
    child.stdin.end(payload);
  });
}
