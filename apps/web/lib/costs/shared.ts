import { join } from "node:path";

import {
  AiError,
  type AiProvider,
  ANTHROPIC_PRICES,
  type CallMeta,
  createMeteredAi,
  estimateUsd,
  type ModelPrice,
  type ObjectRequest,
  type ObjectResponse,
  type PriceTable,
} from "@arquiagent/ai-adapter";
import { z } from "zod";

import { appendJsonLine, orgFileName, readJsonLines } from "../jsonl.ts";
import { type CostLedgerRow, type CostLedgerWriter, llmLedgerSink } from "./ledger.ts";

/**
 * Registro de costos de todo el proceso y tope diario por organización (AGENTS.md: todo lo que paga
 * una API pasa por el registro y respeta el tope). Cada llamada aparta su costo antes de salir, así
 * muchas a la vez tampoco pasan el tope.
 *
 * El tope se mide a precio de API aunque se use la suscripción, que se anota en USD 0: también tiene
 * un límite de uso, y es el mismo gasto si algún día se cambia de proveedor.
 */
export interface SharedCosts extends CostLedgerWriter {
  /** USD de hoy (día de Chile), a precio de API. */
  spentToday(orgId: string): Promise<number>;
  /** Aparta un costo. null: con eso se pasaría del tope. La función devuelta lo suelta. */
  reserve(orgId: string, usd: number, limitUsd: number): Promise<(() => void) | null>;
  reserved(orgId: string): number;
}

/** USD 5 al día son 150 al mes, dentro del presupuesto de CONTEXT.md. */
export const DEFAULT_DAILY_LIMIT_USD = 5;

type Env = Readonly<Record<string, string | undefined>>;

export function dailyLimitUsd(env: Env = process.env): number {
  const raw = env.AI_DAILY_LIMIT_USD?.trim();
  if (!raw) return DEFAULT_DAILY_LIMIT_USD;
  const value = Number(raw);
  if (Number.isFinite(value) && value >= 0) return value;
  console.error(JSON.stringify({ event: "ai_daily_limit_invalid" }));
  return DEFAULT_DAILY_LIMIT_USD;
}

/**
 * Se llegó al tope del día. La llamada no salió. Usa `NOT_CONFIGURED` porque así el lector de
 * croquis muestra este mensaje tal cual y nadie reintenta.
 */
export class DailyLimitError extends AiError {
  constructor() {
    super(
      "NOT_CONFIGURED",
      "Hoy ya se llegó al tope de gasto en IA. Mañana vuelve a funcionar. Las órdenes simples, como «50 a la derecha», se pueden seguir usando.",
    );
    this.name = "DailyLimitError";
  }
}

const Row = z.object({
  request_id: z.string(),
  org_id: z.string(),
  ref: z.string(),
  usd: z.number(),
  at: z.string(),
});
const Ref = z.object({
  model: z.string(),
  input_tokens: z.number(),
  output_tokens: z.number(),
});

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" });

interface Today {
  day: string;
  usd: number;
  ids: Set<string>;
  reserved: number;
}

export function createSharedCosts({
  dir,
  now = () => new Date(),
}: { dir?: string | undefined; now?: () => Date } = {}): SharedCosts {
  const fileOf = (orgId: string): string | null =>
    dir ? join(dir, "costs", orgFileName(orgId)) : null;
  const orgs = new Map<string, Promise<Today>>();
  let queue: Promise<void> = Promise.resolve();

  const count = (today: Today, row: Pick<CostLedgerRow, "request_id" | "ref" | "usd" | "at">) => {
    if (today.ids.has(row.request_id) || DAY.format(new Date(row.at)) !== today.day) return;
    today.ids.add(row.request_id);
    today.usd += apiUsd(row);
  };
  const load = async (orgId: string): Promise<Today> => {
    const today: Today = { day: DAY.format(now()), usd: 0, ids: new Set(), reserved: 0 };
    const file = fileOf(orgId);
    if (!file) return today;
    const { values, broken } = await readJsonLines(file);
    let unreadable = broken;
    for (const value of values) {
      const row = Row.safeParse(value);
      if (row.success && !Number.isNaN(Date.parse(row.data.at))) count(today, row.data);
      else unreadable += 1;
    }
    if (unreadable > 0) {
      console.error(JSON.stringify({ event: "costs_unreadable", lines: unreadable }));
    }
    return today;
  };
  const todayOf = async (orgId: string): Promise<Today> => {
    let loading = orgs.get(orgId);
    if (!loading) {
      loading = load(orgId);
      orgs.set(orgId, loading);
      // Si el disco falla, el próximo intento vuelve a leer: nunca se da el gasto por cero.
      loading.catch(() => orgs.delete(orgId));
    }
    const today = await loading;
    const day = DAY.format(now());
    if (today.day !== day) Object.assign(today, { day, usd: 0, ids: new Set() });
    known.set(orgId, today);
    return today;
  };
  const known = new Map<string, Today>();

  return {
    async insert(row) {
      const today = await todayOf(row.org_id);
      if (today.ids.has(row.request_id)) return;
      const file = fileOf(row.org_id);
      if (file) {
        const done = queue.then(() => appendJsonLine(file, row));
        queue = done.catch(() => undefined);
        await done;
      }
      count(today, row);
    },
    async spentToday(orgId) {
      return (await todayOf(orgId)).usd;
    },
    async reserve(orgId, usd, limitUsd) {
      const today = await todayOf(orgId);
      // Desde aquí no hay esperas: dos llamadas a la vez no ven el mismo saldo.
      if (today.usd + today.reserved + usd > limitUsd) return null;
      today.reserved += usd;
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        today.reserved = Math.max(0, today.reserved - usd);
        if (today.reserved < 1e-9) today.reserved = 0;
      };
    },
    reserved: (orgId) => known.get(orgId)?.reserved ?? 0,
  };
}

/** Lo que costó una fila a precio de API, aunque la haya pagado la suscripción. */
function apiUsd(row: Pick<CostLedgerRow, "ref" | "usd">): number {
  if (row.usd > 0) return row.usd;
  try {
    const ref = Ref.safeParse(JSON.parse(row.ref));
    if (!ref.success) return row.usd;
    const { model, input_tokens, output_tokens } = ref.data;
    return estimateUsd(priceOf(model, ANTHROPIC_PRICES), {
      inputTokens: input_tokens,
      outputTokens: output_tokens,
    });
  } catch {
    return row.usd;
  }
}

/** Un modelo sin precio cuenta como el más caro. */
function priceOf(model: string, prices: PriceTable): ModelPrice {
  const known = prices[model];
  if (known) return known;
  return Object.values(prices).reduce((worst, price) =>
    price.outputUsdPerMTok > worst.outputUsdPerMTok ? price : worst,
  );
}

/** La CLI agrega sus propias instrucciones al pedido, y una foto pesa. */
const EXTRA_TOKENS = 10_000;
const CHARS_PER_TOKEN = 3;

const worstCase = (request: ObjectRequest, prices: PriceTable): number =>
  estimateUsd(priceOf(request.model, prices), {
    inputTokens:
      Math.ceil((request.system.length + request.prompt.length) / CHARS_PER_TOKEN) + EXTRA_TOKENS,
    outputTokens: request.maxTokens,
  });

/** Lo más rápido que escribe un modelo: en pocos segundos no alcanza a gastar el máximo. */
const TOKENS_PER_SECOND = 150;
const atMost = (request: ObjectRequest, prices: PriceTable, seconds: number): number =>
  worstCase(
    { ...request, maxTokens: Math.min(request.maxTokens, Math.ceil(seconds * TOKENS_PER_SECOND)) },
    prices,
  );

const mayHaveSpent = (error: unknown): boolean =>
  !(error instanceof AiError) ||
  (error.usage === undefined &&
    !["NOT_CONFIGURED", "USAGE_LIMIT", "COST_LEDGER_FAILED"].includes(error.code));

/** Un proveedor que anota cada llamada y no sale si se pasaría del tope del día. */
export function limitedAi({
  provider,
  meta,
  costs = sharedCosts(),
  limitUsd = dailyLimitUsd(),
  prices = ANTHROPIC_PRICES,
}: {
  provider: AiProvider;
  meta: CallMeta;
  costs?: SharedCosts;
  limitUsd?: number;
  prices?: PriceTable;
}): { generateObject(request: ObjectRequest): Promise<ObjectResponse> } {
  const metered = createMeteredAi({ provider, prices, sink: llmLedgerSink(costs) });
  return {
    async generateObject(request) {
      const release = await costs.reserve(meta.orgId, worstCase(request, prices), limitUsd);
      if (!release) throw new DailyLimitError();
      const started = Date.now();
      try {
        return await metered.generateObject(request, meta);
      } catch (error) {
        // Se cortó sin decir cuánto gastó: queda apartado, lo que resta del día, lo que pudo costar.
        if (mayHaveSpent(error)) {
          const guess = atMost(request, prices, (Date.now() - started) / 1000);
          await costs.reserve(meta.orgId, guess, Number.POSITIVE_INFINITY);
        }
        throw error;
      } finally {
        release();
      }
    },
  };
}

// En el build de producción las rutas pueden cargar copias distintas del módulo.
const KEY = Symbol.for("arquiagent.costs");

/** El registro de este proceso: en `ARQUIAGENT_DATA_DIR` si está, o en memoria. */
export function sharedCosts(env: Env = process.env): SharedCosts {
  const shared = globalThis as Record<symbol, unknown>;
  shared[KEY] ??= createSharedCosts({ dir: env.ARQUIAGENT_DATA_DIR || undefined });
  return shared[KEY] as SharedCosts;
}
