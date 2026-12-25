import { open } from "node:fs/promises";

import { lineSplitter } from "./progress";

const EVERY_MS = 250;

/**
 * Mira un archivo que otro proceso va escribiendo y entrega cada línea entera. `stop` lee lo que falte.
 */
export function follow(
  path: string,
  onLine: (line: string) => void,
): { stop: () => Promise<void> } {
  const split = lineSplitter(onLine);
  const decoder = new TextDecoder();
  let at = 0;
  let reading = Promise.resolve();

  const more = async (): Promise<void> => {
    const file = await open(path, "r").catch(() => null);
    if (!file) return; // todavía no hay nada que contar
    try {
      const chunk = new Uint8Array(1024 * 1024);
      for (;;) {
        const { bytesRead } = await file.read(chunk, 0, chunk.length, at);
        if (bytesRead === 0) return;
        at += bytesRead;
        split(decoder.decode(chunk.subarray(0, bytesRead), { stream: true }));
      }
    } finally {
      await file.close();
    }
  };
  const next = (): void => {
    // Una vuelta a la vez: dos juntas leerían lo mismo dos veces.
    reading = reading.then(more).catch(() => undefined);
  };
  const timer = setInterval(next, EVERY_MS);

  return {
    stop: () => {
      clearInterval(timer);
      next();
      return reading;
    },
  };
}
