import { stat } from "node:fs/promises";
import { join } from "node:path";

import { Correction } from "@arquiagent/plan-contract";

import { appendJsonLine, orgFileName, readJsonLines, rewriteJsonLines } from "../jsonl.ts";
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
  /** Borra lo de un plano. Hay que llamarla cuando se borre el plano. Devuelve cuántas eran. */
  forgetProject(orgId: string, projectId: string): Promise<number>;
}

/** Un año: alcanza para que un proyecto enseñe al siguiente, y no se guardan frases para siempre. */
export const RETENTION_DAYS = 365;
/** Por organización. Una corrección pesa cerca de 1 kB: son varios miles. Al llegar, sale lo antiguo. */
export const MAX_FILE_BYTES = 5_000_000;
const MAX_IN_MEMORY = 2000;
/** Una sola anotación con un plano entero adentro no enseña nada y llenaría el registro. */
export const MAX_RECORD_BYTES = 100_000;
/** Al recortar se deja aire, para no reescribir el archivo con cada frase. */
const TRIM_TO = 0.75;

const byteSize = (correction: Correction): number =>
  Buffer.byteLength(JSON.stringify(correction)) + 2;

interface Shelf {
  read(orgId: string): Promise<Map<string, Correction>>;
  write(correction: Correction): Promise<void>;
  /** Deja solo estas. */
  replace(orgId: string, left: readonly Correction[]): Promise<void>;
  /** ¿Hay que botar lo más antiguo? */
  isFull(orgId: string, count: number): Promise<boolean>;
  trim(all: readonly Correction[]): Correction[];
}

function storeOn(shelf: Shelf, now: () => Date): CorrectionStore {
  // Todo pasa de a uno: si no, cerrar una corrección mientras se olvida su plano la haría volver.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const done = queue.then(run);
    queue = done.catch(() => undefined);
    return done;
  };
  /** Lo vigente. Lo que venció se borra de verdad, no solo se esconde. */
  const current = async (orgId: string): Promise<Map<string, Correction>> => {
    const all = await shelf.read(orgId);
    const oldest = now().getTime() - RETENTION_DAYS * 86_400_000;
    const left = [...all].filter(([, item]) => Date.parse(item.at) >= oldest);
    if (left.length === all.size) return all;
    await shelf.replace(
      orgId,
      left.map(([, item]) => item),
    );
    return new Map(left);
  };
  const save = async (correction: Correction): Promise<void> => {
    if (byteSize(correction) > MAX_RECORD_BYTES) {
      throw new Error("Esa corrección es demasiado grande para guardarla.");
    }
    await shelf.write(correction);
    const { org_id: orgId } = correction;
    const all = await current(orgId);
    if (await shelf.isFull(orgId, all.size)) {
      await shelf.replace(orgId, shelf.trim([...all.values()]));
    }
  };
  return {
    add: (correction) =>
      inTurn(async () => {
        const valid = Correction.parse(correction);
        if ((await current(valid.org_id)).has(valid.id)) {
          throw new Error("Esa corrección ya está anotada.");
        }
        await save(valid);
      }),
    settle: (orgId, id, end) =>
      inTurn(async () => {
        const found = (await current(orgId)).get(id);
        if (!found) return false;
        await save(Correction.parse({ ...found, ...end }));
        return true;
      }),
    list: (orgId) => inTurn(async () => [...(await current(orgId)).values()]),
    similar: (query) =>
      inTurn(async () => rankSimilar([...(await current(query.org)).values()], query, now())),
    forgetProject: (orgId, projectId) =>
      inTurn(async () => {
        const all = [...(await current(orgId)).values()];
        const left = all.filter((item) => item.project_id !== projectId);
        if (left.length < all.length) await shelf.replace(orgId, left);
        return all.length - left.length;
      }),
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
      async replace(orgId, left) {
        byOrg.set(orgId, new Map(left.map((item) => [item.id, structuredClone(item)])));
      },
      isFull: async (_orgId, count) => count > MAX_IN_MEMORY,
      trim: (all) =>
        newestFirst(all)
          .slice(0, MAX_IN_MEMORY * TRIM_TO)
          .reverse(),
    },
    now,
  );
}

/**
 * En archivos, para el computador de la oficina: `<dir>/corrections/<org>.jsonl`, un archivo por
 * organización. Solo se agregan líneas; la última de cada id es la que vale. Un solo proceso escribe.
 * Trae frases de proyectos reales: la carpeta va fuera del repo y solo la lee su dueño.
 */
export function createFileCorrections(
  dir: string,
  now: () => Date = () => new Date(),
  { maxBytes = MAX_FILE_BYTES }: { maxBytes?: number } = {},
): CorrectionStore {
  const fileOf = (orgId: string): string => join(dir, "corrections", orgFileName(orgId));
  return storeOn(
    {
      async read(orgId) {
        const { values, broken } = await readJsonLines(fileOf(orgId));
        const found = new Map<string, Correction>();
        let unreadable = broken;
        for (const value of values) {
          const correction = Correction.safeParse(value).data;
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
      write: (correction) => appendJsonLine(fileOf(correction.org_id), correction),
      replace: (orgId, left) => rewriteJsonLines(fileOf(orgId), left),
      isFull: async (orgId) => (await stat(fileOf(orgId))).size > maxBytes,
      trim(all) {
        let bytes = 0;
        return newestFirst(all)
          .filter((item) => (bytes += byteSize(item)) <= maxBytes * TRIM_TO)
          .reverse();
      },
    },
    now,
  );
}

const newestFirst = (all: readonly Correction[]): Correction[] =>
  all.toReversed().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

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
