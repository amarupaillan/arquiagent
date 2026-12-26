import type { QuoteFormat } from "../quote/file";

export const servicesHref = (planId: string, version: string, format: QuoteFormat): string =>
  `/api/planos/${planId}/instalaciones?version=${version}&formato=${format}`;
