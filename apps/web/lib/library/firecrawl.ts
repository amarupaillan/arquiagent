import { randomUUID } from "node:crypto";

import { z } from "zod";

import { dailyLimitUsd, type SharedCosts, sharedCosts } from "../costs/shared.ts";
import type { Page } from "./page.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface WebResult {
  url: string;
  title: string;
  /** Lo que el sitio dice de esa página, si se sabe. */
  about?: string;
}
/** Lo que el buscador necesita de internet. En la demostración es de mentira. */
export interface Web {
  search(query: string): Promise<WebResult[]>;
  /** Páginas de un sitio que hablan de algo, sin abrirlas. */
  pages(site: string, words: string): Promise<WebResult[]>;
  read(url: string): Promise<Page>;
}

/** Por qué no se pudo buscar en internet. */
export class WebError extends Error {
  /** `not_connected`: esto necesita un servicio que no está conectado. */
  readonly reason: "limit" | "failed" | "not_connected";
  constructor(reason: WebError["reason"]) {
    super(reason);
    this.name = "WebError";
    this.reason = reason;
  }
}

const API = "https://api.firecrawl.dev/v2";
const RESULTS = 10;
/** Cobra lo mismo por una dirección que por cien, y un sitio las repite en cada idioma. */
const PAGES = 100;
/** Lo más que cobra cada pedido con estas opciones, para apartarlo antes de salir. */
const MAX_CREDITS = { search: 2, scrape: 2, map: 1 } as const;
/** USD por crédito en el plan más caro por unidad. Se ajusta con FIRECRAWL_USD_PER_CREDIT. */
const USD_PER_CREDIT = 0.006;
const TIMEOUT_MS = 45_000;
/** El plan deja unas pocas consultas por minuto: al pasarse, se espera lo que pide y se sigue. */
const TRIES = 4;
const MAX_WAIT_S = 30;
const Busy = z.object({ retry_after_seconds: z.number().positive() });

async function waitOf(response: Response): Promise<number> {
  const body = Busy.safeParse(await response.json().catch(() => null));
  const seconds = body.success
    ? body.data.retry_after_seconds
    : Number(response.headers.get("retry-after")) || 5;
  // Un poco más, y no todas a la vez.
  return Math.min(seconds, MAX_WAIT_S) * 1000 + 500 + Math.random() * 1000;
}
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

const Found = z.object({
  data: z.object({
    web: z
      .array(
        z.object({
          url: z.string(),
          title: z.string().nullish(),
          description: z.string().nullish(),
        }),
      )
      .default([]),
  }),
  creditsUsed: z.number().nonnegative().optional(),
});
const Mapped = z.object({
  links: z
    .array(
      z.object({ url: z.string(), title: z.string().nullish(), description: z.string().nullish() }),
    )
    .default([]),
  creditsUsed: z.number().nonnegative().optional(),
});
const text = z
  .union([z.string(), z.array(z.string()).transform((list) => list[0] ?? "")])
  .nullish()
  .catch(null);
const Scraped = z.object({
  data: z.object({
    markdown: z.string().default(""),
    metadata: z
      .object({
        title: text,
        ogImage: text,
        "og:image": text,
        url: text,
        statusCode: z.number().optional().catch(undefined),
        creditsUsed: z.number().nonnegative().optional().catch(undefined),
      })
      .default({ title: null, ogImage: null, "og:image": null, url: null }),
  }),
});

/** Firecrawl con la clave de `FIRECRAWL_API_KEY`. null: falta la clave. */
export function firecrawl(
  orgId: string,
  env: Env = process.env,
  deps: { fetch?: typeof fetch; costs?: SharedCosts; wait?: (ms: number) => Promise<void> } = {},
): Web | null {
  const key = env.FIRECRAWL_API_KEY?.trim();
  if (!key) return null;
  const send = deps.fetch ?? fetch;
  const wait = deps.wait ?? pause;
  const costs = deps.costs ?? sharedCosts();
  const price = Number(env.FIRECRAWL_USD_PER_CREDIT || USD_PER_CREDIT);
  const usdPerCredit = Number.isFinite(price) && price >= 0 ? price : USD_PER_CREDIT;

  const call = async <T>(
    kind: keyof typeof MAX_CREDITS,
    body: object,
    read: (raw: unknown) => { value: T; credits: number | undefined },
  ): Promise<T> => {
    const worst = MAX_CREDITS[kind] * usdPerCredit;
    const release = await costs.reserve(orgId, worst, dailyLimitUsd(env));
    if (!release) throw new WebError("limit");
    let credits: number = MAX_CREDITS[kind];
    let ok = false;
    try {
      const ask = (): Promise<Response> =>
        send(`${API}/${kind}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      let response = await ask();
      for (let i = 1; i < TRIES && response.status === 429; i++) {
        await wait(await waitOf(response));
        response = await ask();
      }
      // Un pedido rechazado no se cobra.
      if (!response.ok) credits = 0;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = read(await response.json());
      credits = result.credits ?? credits;
      ok = true;
      return result.value;
    } catch (error) {
      const why = error instanceof Error ? error.message.slice(0, 60) : "desconocido";
      console.error(JSON.stringify({ event: "library_web_failed", kind, why }));
      throw new WebError("failed");
    } finally {
      // Sin respuesta no se sabe si cobró: se anota lo peor.
      await costs.insert({
        request_id: randomUUID(),
        org_id: orgId,
        project_id: null,
        source: "scrape",
        provider: "firecrawl",
        ref: JSON.stringify({ purpose: kind, credits, ok }),
        usd: credits * usdPerCredit,
        at: new Date().toISOString(),
      });
      release();
    }
  };

  return {
    search: (query) =>
      call("search", { query, limit: RESULTS, sources: ["web"] }, (raw) => {
        const { data, creditsUsed } = Found.parse(raw);
        const value = data.web.map(({ url, title, description }) => ({
          url,
          title: title ?? "",
          ...(description ? { about: description } : {}),
        }));
        return { value, credits: creditsUsed };
      }),
    pages: (site, words) =>
      call("map", { url: `https://${site}`, search: words, limit: PAGES }, (raw) => {
        const { links, creditsUsed } = Mapped.parse(raw);
        const value = links.map(({ url, title, description }) => ({
          url,
          title: title ?? "",
          about: description ?? "",
        }));
        return { value, credits: creditsUsed };
      }),
    read: (url) =>
      // Sin lector de PDF: cobra por hoja, y un manual tiene cientos.
      call("scrape", { url, formats: ["markdown"], onlyMainContent: false, parsers: [] }, (raw) => {
        const { markdown, metadata } = Scraped.parse(raw).data;
        // "Página no encontrada" también trae título: no es un producto.
        if ((metadata.statusCode ?? 200) >= 400) throw new Error("la página no está");
        const image = metadata.ogImage || metadata["og:image"] || null;
        const value = { markdown, title: metadata.title || null, image, url: metadata.url || null };
        return { value, credits: metadata.creditsUsed };
      }),
  };
}
