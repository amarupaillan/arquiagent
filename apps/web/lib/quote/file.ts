export const QUOTE_TYPES = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;
export type QuoteFormat = keyof typeof QUOTE_TYPES;

export const quoteHref = (
  planId: string,
  version: string,
  against: string | null,
  format: QuoteFormat,
): string =>
  `/api/planos/${planId}/cotizacion?version=${version}${against ? `&contra=${against}` : ""}&formato=${format}`;
