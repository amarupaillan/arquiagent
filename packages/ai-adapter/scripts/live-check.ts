/**
 * Prueba MANUAL con la CLI real del dueño (no corre en CI). Usa un croquis sintético generado
 * en memoria: 5 muros conocidos. No lee archivos del usuario, no imprime prompts ni stderr.
 *
 *   node --experimental-strip-types scripts/live-check.ts claude-cli
 *   AI_ALLOW_TOOLS_FOR_SYNTHETIC_ONLY=1 node --experimental-strip-types scripts/live-check.ts codex-cli
 */
import { deflateSync } from "node:zlib";

import { createClaudeCliProvider } from "../src/providers/claude-cli.ts";
import { createCodexCliProvider } from "../src/providers/codex-cli.ts";
import { createMeteredAi, type CallRecord } from "../src/metering.ts";
import { ANTHROPIC_PRICES } from "../src/pricing.ts";
import { AiError, type AiProvider } from "../src/types.ts";

const KNOWN_WALLS = 5;
const SIZE = 256;

/** PNG sintético en blanco y negro con 5 muros (4 del perímetro y 1 interior). */
function syntheticPlanPng(): Buffer {
  const pixels = Buffer.alloc(SIZE * SIZE, 255);
  const paint = (x: number, y: number): void => {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const px = x + dx;
        const py = y + dy;
        if (px >= 0 && py >= 0 && px < SIZE && py < SIZE) pixels[py * SIZE + px] = 0;
      }
    }
  };
  const hLine = (y: number, x0: number, x1: number): void => {
    for (let x = x0; x <= x1; x += 1) paint(x, y);
  };
  const vLine = (x: number, y0: number, y1: number): void => {
    for (let y = y0; y <= y1; y += 1) paint(x, y);
  };
  hLine(20, 20, 236);
  hLine(236, 20, 236);
  vLine(20, 20, 236);
  vLine(236, 20, 236);
  hLine(128, 20, 160);

  const rows: Buffer[] = [];
  for (let y = 0; y < SIZE; y += 1) {
    rows.push(Buffer.concat([Buffer.from([0]), pixels.subarray(y * SIZE, (y + 1) * SIZE)]));
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = crc32(body);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // profundidad de bits
  ihdr[9] = 0; // escala de grises
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const SCHEMA = {
  type: "object",
  properties: {
    walls: { type: "integer", minimum: 0, maximum: 50 },
    reading: { type: "string", maxLength: 200 },
  },
  required: ["walls", "reading"],
  additionalProperties: false,
};

async function main(): Promise<void> {
  const which = process.argv[2];
  let provider: AiProvider;
  if (which === "claude-cli") provider = createClaudeCliProvider();
  else if (which === "codex-cli") {
    provider = createCodexCliProvider({
      allowToolsForSyntheticOnly: process.env.AI_ALLOW_TOOLS_FOR_SYNTHETIC_ONLY === "1",
    });
  } else {
    throw new Error("Uso: live-check.ts claude-cli | codex-cli");
  }

  const rows: CallRecord[] = [];
  const metered = createMeteredAi({
    provider,
    prices: ANTHROPIC_PRICES,
    sink: { record: (row) => void rows.push(row) },
  });
  try {
    const response = await metered.generateObject(
      {
        model: "claude-haiku-5-5",
        system: "Eres un intérprete de croquis de cocinas. Responde solo con la herramienta.",
        prompt:
          "La imagen es un croquis sintético de planta. Cuenta los muros rectos (líneas negras) y resume qué ves en una frase.",
        image: { mediaType: "image/png", base64: syntheticPlanPng().toString("base64") },
        schema: SCHEMA,
        toolName: "propose_interpretation",
        maxTokens: 512,
      },
      { orgId: "org-sintetica", projectId: null, purpose: "interpret" },
    );
    console.log(
      JSON.stringify(
        {
          provider: response.provider,
          billing: response.billing,
          fallbackFrom: response.fallbackFrom ?? null,
          validated_output: response.output,
          matches_known_walls: (response.output as { walls: number }).walls === KNOWN_WALLS,
          usage: response.usage,
          ledger_row: rows.map(
            ({ provider: p, usd, ok, billing, fallbackFrom, inputTokens, outputTokens }) => ({
              provider: p,
              usd,
              ok,
              billing,
              fallbackFrom,
              inputTokens,
              outputTokens,
            }),
          ),
        },
        null,
        2,
      ),
    );
  } catch (error) {
    const code = error instanceof AiError ? error.code : "ERROR";
    console.log(
      JSON.stringify(
        {
          ok: false,
          code,
          ledger_row: rows.map((row) => ({
            provider: row.provider,
            ok: row.ok,
            errorCode: row.errorCode,
          })),
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}

await main();
