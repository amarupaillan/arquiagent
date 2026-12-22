import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { Correction } from "@arquiagent/plan-contract";

import { rankSimilar, type SimilarQuery } from "./similar.ts";

export type Settlement = Pick<Correction, "outcome"> & Partial<Pick<Correction, "wrong" | "final">>;

/**
 * Registro de correcciones. Toda lectura pide la organización: no hay forma de pedir "todas". Lo que
 * se guarda se valida con el contrato; algo que no cumple es un error de programación y se lanza.
 */
export interface CorrectionStore {
  add(correction: Correction): Promise<void>;
  /** Anota cómo terminó. false: no existe en esa organización. */
  settle(orgId: string, id: string, end: Settlement): Promise<boolean>;
  list(orgId: string): Promise<Correction[]>;
  similar(query: SimilarQuery): Promise<Correction[]>;
}

interface Shelf {
  read(orgId: string): Promise<Map<string, Correction>>;
  write(correction: Correction): Promise<void>;
}

function storeOn(shelf: Shelf, now: () => Date): CorrectionStore {
  return {
    async add(correction) {
      const valid = Correction.parse(correction);
      if ((await shelf.read(valid.org_id)).has(valid.id)) {
        throw new Error("Esa corrección ya está anotada.");
      }
      await shelf.write(valid);
    },
    async settle(orgId, id, end) {
      const found = (await shelf.read(orgId)).get(id);
      if (!found) return false;
      await shelf.write(Correction.parse({ ...found, ...end }));
      return true;
    },
    async list(orgId) {
      return [...(await shelf.read(orgId)).values()];
    },
    async similar(query) {
      return rankSimilar([...(await shelf.read(query.org)).values()], query, now());
    },
  };
}

/** En memoria: pruebas, y la app cuando no hay carpeta configurada (se pierde al reiniciar). */
export function createMemoryCorrections(now: () => Date = () => new Date()): CorrectionStore {
  const byOrg = new Map<string, Map<string, Correction>>();
  return storeOn(
    {
      async read(orgId) {
        return new Map(structuredClone([...(byOrg.get(orgId) ?? new Map<string, Correction>())]));
      },
      async write(correction) {
        const shelf = byOrg.get(correction.org_id) ?? new Map<string, Correction>();
        shelf.set(correction.id, structuredClone(correction));
        byOrg.set(correction.org_id, shelf);
      },
    },
    now,
  );
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * En archivos, para el computador de la oficina: `<dir>/corrections/<org>.jsonl`, un archivo por
 * organización. Solo se agregan líneas; la última de cada id es la que vale. Un solo proceso escribe.
 * Trae frases de proyectos reales: la carpeta va fuera del repo y solo la lee su dueño.
 */
export function createFileCorrections(
  dir: string,
  now: () => Date = () => new Date(),
): CorrectionStore {
  const folder = join(dir, "corrections");
  const fileOf = (orgId: string): string => {
    // El nombre del archivo sale de este id: si no es un UUID, no se toca el disco.
    if (!UUID.test(orgId)) throw new Error("Organización inválida.");
    return join(folder, `${orgId.toLowerCase()}.jsonl`);
  };
  let queue: Promise<void> = Promise.resolve();
  return storeOn(
    {
      async read(orgId) {
        const file = fileOf(orgId);
        await queue;
        const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return "";
          throw error;
        });
        const found = new Map<string, Correction>();
        let unreadable = 0;
        for (const line of text.split("\n")) {
          if (line === "") continue;
          const correction = readLine(line);
          // Aunque el archivo traiga una línea de otra organización, no sale de aquí.
          if (correction && correction.org_id.toLowerCase() === orgId.toLowerCase()) {
            found.set(correction.id, correction);
          } else {
            unreadable += 1;
          }
        }
        if (unreadable > 0) {
          console.error(JSON.stringify({ event: "corrections_unreadable", lines: unreadable }));
        }
        return found;
      },
      write(correction) {
        const file = fileOf(correction.org_id);
        const done = queue.then(async () => {
          await mkdir(folder, { recursive: true, mode: 0o700 });
          await appendFile(file, `${JSON.stringify(correction)}\n`, { mode: 0o600 });
        });
        queue = done.catch(() => undefined);
        return done;
      },
    },
    now,
  );
}

function readLine(line: string): Correction | null {
  try {
    const parsed = Correction.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// En el build de producción las rutas pueden cargar copias distintas del módulo.
const KEY = Symbol.for("arquiagent.corrections");

/** El registro de esta app: en `ARQUIAGENT_DATA_DIR` si está, o en memoria. */
export function corrections(
  env: Readonly<Record<string, string | undefined>> = process.env,
): CorrectionStore {
  const shared = globalThis as Record<symbol, unknown>;
  shared[KEY] ??= env.ARQUIAGENT_DATA_DIR
    ? createFileCorrections(env.ARQUIAGENT_DATA_DIR)
    : createMemoryCorrections();
  return shared[KEY] as CorrectionStore;
}
