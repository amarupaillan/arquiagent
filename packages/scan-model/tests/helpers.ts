import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFakeAiProvider, createMeteredAi, type ScriptedReply } from "@arquiagent/ai-adapter";
import { ScanGeometry } from "@arquiagent/scan-contract";
import { locateSculta } from "@arquiagent/scene-core/engine";
import type { Answer } from "../src/answer.ts";
import type { AnswerCache } from "../src/cache.ts";
import { toRoom } from "../src/room.ts";

const file = new URL("../../scan-contract/fixtures/geometry-l-kitchen.json", import.meta.url);
/** A copy each time: tests change it. */
export const kitchen = (): ScanGeometry =>
  ScanGeometry.parse(JSON.parse(readFileSync(file, "utf8")));

/** 1 unit of the invented kitchen, in mm. */
export const MM = 1250;
export const SCALE = { mm_per_unit: MM, relative_error: 0.004, referencia: "r1" };
export const room = (change?: (g: ScanGeometry) => void) => {
  const geometry = kitchen();
  change?.(geometry);
  return toRoom(ScanGeometry.parse(geometry), MM);
};

export const equipo = (
  bultos: string[],
  plantilla: Answer["equipos"][number]["plantilla"],
  nombre: string,
  especial?: string,
): Answer["equipos"][number] => ({
  bultos,
  plantilla,
  nombre,
  ...(especial !== undefined && { especial }),
});

export const GOOD: Answer = {
  vanos: [
    { id: "v1", tipo: "puerta", bisagra: "derecha" },
    { id: "v2", tipo: "ventana", bisagra: "izquierda" },
  ],
  partir: [],
  equipos: [
    equipo(["b1"], "horno", "horno convector"),
    equipo(["b2"], "meson", "mesón"),
    equipo(["b3"], "cocina", "cocina 4 quemadores"),
    equipo(["b4"], "campana", "campana mural"),
  ],
  instalaciones: [{ tipo: "gas", en: "m2", foto: "f1", u: 0.4, v: 0.6 }],
};

export const NO_SCULTA = (() => {
  try {
    locateSculta();
    return false;
  } catch {
    console.warn("Sin Sculta en este equipo: se saltan las pruebas que construyen de verdad.");
    return true;
  }
})();

export const tempDir = () => mkdtempSync(join(tmpdir(), "scan-model-test-"));

export function memoryCache(): AnswerCache & { readonly kept: Map<string, unknown> } {
  const kept = new Map<string, unknown>();
  return {
    kept,
    get: async (key) => kept.get(key),
    set: async (key, value) => void kept.set(key, structuredClone(value)),
  };
}

/** A metered AI that answers what it is told to, without network. */
export function scripted(...replies: ScriptedReply[]) {
  const provider = createFakeAiProvider({ replies });
  const ai = createMeteredAi({
    provider,
    prices: { "claude-opus-5-6": price },
    sink: { record: () => undefined },
  });
  return { ai, calls: provider.calls };
}
const price = {
  inputUsdPerMTok: 4,
  outputUsdPerMTok: 20,
  source: "test",
  verifiedOn: "2026-12-22",
};

export const reply = (output: unknown, inputTokens = 1000, outputTokens = 100): ScriptedReply => ({
  output,
  usage: { inputTokens, outputTokens },
});

/** Smallest bytes that count as a photo. */
const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, n]);
export const PHOTOS = [
  { id: "f1", bytes: jpeg(1) },
  { id: "f2", bytes: jpeg(2) },
];
