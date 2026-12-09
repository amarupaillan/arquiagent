import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  BANK_VERSION,
  type BankCaseFile,
  type BankManifest,
  type RecordedReply,
} from "./format.ts";

export type BankLoad =
  | { status: "missing"; path: string; message: string }
  | { status: "invalid"; path: string; message: string }
  | {
      status: "ok";
      manifest: BankManifest;
      cases: Array<{ case: BankCaseFile; recorded: RecordedReply }>;
    };

const MESSAGE_MISSING = (path: string) =>
  `BANCO W03 AUSENTE: no existe ${path}. Hay que cargar los 30 croquis del arquitecto (Q7, docs/DECISIONS.md). Mientras tanto, la prueba de regresión se salta.`;

/** Carga el banco W03 desde disco. Nunca lanza: devuelve un estado explícito. */
export function loadBank(dir: string): BankLoad {
  const manifestPath = join(dir, "manifest.json");
  if (!existsSync(manifestPath)) {
    return { status: "missing", path: manifestPath, message: MESSAGE_MISSING(manifestPath) };
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as BankManifest;
    if (manifest.version !== BANK_VERSION || !Array.isArray(manifest.cases)) {
      return {
        status: "invalid",
        path: manifestPath,
        message: `Versión de banco no soportada (${String(manifest.version)}).`,
      };
    }
    const cases = manifest.cases.map((entry) => {
      const file = JSON.parse(readFileSync(join(dir, entry.file), "utf8")) as BankCaseFile;
      const recorded = JSON.parse(readFileSync(join(dir, entry.recorded), "utf8")) as RecordedReply;
      if (file.id !== entry.id || !Array.isArray(file.expected_ops)) {
        throw new Error(`croquis ${entry.id} mal formado`);
      }
      return { case: file, recorded };
    });
    return { status: "ok", manifest, cases };
  } catch (error) {
    return {
      status: "invalid",
      path: manifestPath,
      message: `Banco inválido: ${(error as Error).message}`,
    };
  }
}
