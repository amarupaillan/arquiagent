import { AiError, CostLedgerError, type ImageInput } from "@arquiagent/ai-adapter";
import {
  Dimension,
  Equipment,
  Note,
  Opening,
  Soffit,
  Underlay,
  Wall,
} from "@arquiagent/ops-schema";
import { emptyDoc, type Doc } from "@arquiagent/plan-core";
import { z } from "zod";

import { gate, type AuthPort } from "../auth.ts";
import { parseProjectId } from "../project-id.ts";
import { jsonError, readCapped } from "../http.ts";
import { type InterpretDeps, interpretIntent } from "./pipeline.ts";

const coord = z.number().finite().min(-1_000_000).max(1_000_000);

const StrokeBody = z.object({
  id: z.string().min(1).max(64),
  points: z
    .array(z.object({ x: coord, y: coord }))
    .min(2)
    .max(5000),
});

/** Documento completo del plano: cada colección es opcional y por defecto vacía. */
const DocBody = z.object({
  walls: z.record(z.string(), Wall).default({}),
  openings: z.record(z.string(), Opening).default({}),
  soffits: z.record(z.string(), Soffit).default({}),
  equipment: z.record(z.string(), Equipment).default({}),
  dimensions: z.record(z.string(), Dimension).default({}),
  notes: z.record(z.string(), Note).default({}),
  underlays: z.record(z.string(), Underlay).default({}),
});

const MAX_IMAGE_BASE64 = 2_800_000;
/** Tope del cuerpo JSON (imagen base64 incluida). */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * Cuerpo de la intención. No hay `org_id`: la organización sale de la sesión. Cualquier
 * campo extra se descarta (zod strip por defecto).
 */
export const InterpretBody = z.object({
  doc: DocBody.optional(),
  strokes: z.array(StrokeBody).min(1).max(50),
  image_png_base64: z.string().max(MAX_IMAGE_BASE64).optional(),
  transcript: z.string().max(500).optional(),
  selected_id: z.string().max(64).optional(),
  recent_intents: z.array(z.string().max(300)).max(5).default([]),
  catalog_names: z.array(z.string().max(120)).max(50).default([]),
});

/**
 * Handler de `POST /api/interpret`. Orden: control de acceso (falla cerrado), validación,
 * interpretación. Recibe trazos en mm y devuelve propuesta, pregunta o nota; no aplica
 * cambios al plano.
 */
export async function handleInterpret(
  request: Request,
  deps: InterpretDeps | null,
  auth: AuthPort | null,
): Promise<Response> {
  // 1) Control de acceso ANTES de leer el cuerpo: el proyecto viene de la query o de un header.
  const url = new URL(request.url);
  const projectId = parseProjectId(
    url.searchParams.get("project_id") ?? request.headers.get("x-project-id"),
  );
  if (!projectId) {
    return jsonError(400, "BAD_REQUEST", "project_id es obligatorio y debe ser un UUID.");
  }
  const access = await gate(auth, request, projectId);
  if (!access.ok) return access.response;

  // 2) Cuerpo con tope de bytes (sin confiar en Content-Length) y luego JSON.
  const raw = await readCapped(request.body, MAX_BODY_BYTES);
  if (raw === null) {
    return jsonError(413, "TOO_LARGE", "La intención supera el tamaño permitido.");
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return jsonError(400, "BAD_REQUEST", "El cuerpo debe ser JSON.");
  }
  const parsed = InterpretBody.safeParse(json);
  if (!parsed.success) {
    return jsonError(400, "BAD_REQUEST", "La intención no es válida.");
  }
  const body = parsed.data;
  if (!deps) {
    return jsonError(
      503,
      "NOT_CONFIGURED",
      "La interpretación con IA no está configurada (falta ANTHROPIC_API_KEY).",
    );
  }
  const image: ImageInput | undefined = body.image_png_base64
    ? { mediaType: "image/png", base64: body.image_png_base64 }
    : undefined;
  const doc: Doc = { ...emptyDoc(), ...(body.doc ?? {}) } as Doc;

  try {
    const result = await interpretIntent(
      {
        doc,
        strokes: body.strokes,
        transcript: body.transcript ?? null,
        selectedId: body.selected_id ?? null,
        recentIntents: body.recent_intents,
        catalogNames: body.catalog_names,
        image,
      },
      deps,
      { orgId: access.scope.orgId, projectId, purpose: "interpret" },
    );
    return Response.json({
      intent_id: result.intentId,
      proposal_id: result.proposalId,
      status: result.status,
      ops: result.ops,
      question: result.question,
      reading: result.reading,
      confidence: result.confidence,
      adjust_error: result.adjustError,
      shapes: result.shapes.map((shape) => ({ stroke_id: shape.strokeId, kind: shape.kind })),
      warnings: result.warnings,
      model: {
        name: result.model.name,
        attempts: result.model.attempts,
        latency_ms: result.model.latencyMs,
        cost_usd: result.model.costUsd,
        input_tokens: result.model.inputTokens,
        output_tokens: result.model.outputTokens,
      },
    });
  } catch (error) {
    if (error instanceof CostLedgerError) {
      // No se guardó ni aplicó nada. El costo del intento queda pendiente de registro.
      return Response.json(
        {
          error: {
            code: "COST_LEDGER_FAILED",
            message: "No se pudo registrar el costo. La propuesta no se guardó; intenta de nuevo.",
            original_code: error.originalCode,
          },
        },
        { status: 500 },
      );
    }
    if (error instanceof AiError && error.code === "PRICE_UNKNOWN") {
      return jsonError(500, "PRICE_UNKNOWN", "Falta el precio de un modelo configurado.");
    }
    if (error instanceof AiError && error.code === "NOT_CONFIGURED") {
      return jsonError(503, "NOT_CONFIGURED", "La interpretación con IA no está configurada.");
    }
    return jsonError(
      502,
      "INTERPRET_UNAVAILABLE",
      "El proveedor de IA no respondió. Intenta de nuevo.",
    );
  }
}
