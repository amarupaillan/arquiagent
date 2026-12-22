/**
 * Precios por millón de tokens (USD). Cada entrada guarda su fuente y la fecha
 * de verificación. Un modelo sin precio no se llama (falla cerrado: PRICE_UNKNOWN).
 */
export interface ModelPrice {
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
  source: string;
  verifiedOn: string;
}

export type PriceTable = Readonly<Record<string, ModelPrice>>;

const ANTHROPIC_PRICING_URL = "https://platform.claude.com/docs/en/about-claude/pricing";

/** Precios de Anthropic (prompts hasta 100.000 tokens para Haiku 5.5), verificados 2026-12-09. */
export const ANTHROPIC_PRICES: PriceTable = {
  "claude-haiku-5-5": {
    inputUsdPerMTok: 0.1,
    outputUsdPerMTok: 0.5,
    source: ANTHROPIC_PRICING_URL,
    verifiedOn: "2026-12-09",
  },
  "claude-sonnet-5-5": {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 10,
    source: ANTHROPIC_PRICING_URL,
    verifiedOn: "2026-12-09",
  },
  "claude-opus-5-5": {
    inputUsdPerMTok: 4,
    outputUsdPerMTok: 20,
    source: ANTHROPIC_PRICING_URL,
    verifiedOn: "2026-12-09",
  },
  "claude-sonnet-5-6": {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 10,
    source: ANTHROPIC_PRICING_URL,
    verifiedOn: "2026-12-22",
  },
  "claude-opus-5-6": {
    inputUsdPerMTok: 4,
    outputUsdPerMTok: 20,
    source: ANTHROPIC_PRICING_URL,
    verifiedOn: "2026-12-22",
  },
};

/** Costo estimado en USD de una llamada según tokens y precio. Redondeado a 6 decimales. */
export function estimateUsd(
  price: ModelPrice,
  tokens: { inputTokens: number; outputTokens: number },
): number {
  const raw =
    (tokens.inputTokens * price.inputUsdPerMTok + tokens.outputTokens * price.outputUsdPerMTok) /
    1_000_000;
  return Math.round(raw * 1e6) / 1e6;
}
