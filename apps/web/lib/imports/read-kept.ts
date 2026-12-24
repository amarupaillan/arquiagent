import { createHash } from "node:crypto";

import type { Reading, ReadRequest } from "./contract";
import type { CadKind } from "./file-kind";
import { readCadFile } from "./read-file";

/** "Crear el plano" llega poco después de mirar lo leído: con esto alcanza de sobra. */
const KEEP_MS = 15 * 60_000;
/** Cada lectura de un plano grande pesa cerca de 1 MB. */
const MAX = 4;

interface Kept {
  at: number;
  reading: Reading;
}
// Vive en memoria porque la app corre en un solo proceso (docs/RIESGOS.md), igual que `once`.
const shared = globalThis as { arquiagentReadings?: Map<string, Kept> };
const readings = (shared.arquiagentReadings ??= new Map());

/**
 * Lee un plano de CAD, o entrega lo que ya se leyó del mismo archivo con el mismo pedido: un plano real
 * toma medio minuto, y sin esto se leía dos veces seguidas, al mostrarlo y al crearlo.
 */
export async function readCadFileKept(
  bytes: Uint8Array,
  kind: CadKind,
  request: ReadRequest,
  options: Parameters<typeof readCadFile>[3] = {},
): Promise<Reading> {
  const key = `${createHash("sha256").update(bytes).digest("hex")} ${kind} ${JSON.stringify(request)}`;
  const known = readings.get(key);
  if (known && Date.now() - known.at < KEEP_MS) return structuredClone(known.reading);
  const reading = await readCadFile(bytes, kind, request, options);
  readings.delete(key);
  readings.set(key, { at: Date.now(), reading: structuredClone(reading) });
  // La más antigua es la primera que entró.
  while (readings.size > MAX) readings.delete(readings.keys().next().value as string);
  return reading;
}

/** Para las pruebas, que cambian lo que contesta el lector con el mismo archivo. */
export const forgetReadings = (): void => readings.clear();
