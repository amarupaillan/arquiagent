import { join } from "node:path";

import { z } from "zod";

import { appendJsonLine, readJsonLines } from "../jsonl.ts";

/**
 * Lo que se gasta en la nube por los renders y su tope del mes (AGENTS.md: todo lo que lance una GPU
 * pasa por un registro y respeta un tope). Es uno solo para toda la app: se paga con una sola cuenta.
 *
 * Antes de mandar un render se anota lo más que puede costar, y al terminar se cambia por lo que
 * costó. Si la app se apaga entremedio queda anotado lo más caro: el error es siempre para el lado de
 * no gastar.
 */
export interface RenderBudget {
  /** USD de este mes (mes de Chile), con lo apartado. */
  spent(): Promise<number>;
  /** false: con eso se podría pasar el tope, y no quedó anotado. */
  reserve(entry: BudgetEntry): Promise<boolean>;
  settle(entry: BudgetEntry): Promise<void>;
}

export interface BudgetEntry {
  job: string;
  org: string;
  plan: string;
  usd: number;
}

export const DEFAULT_CAP_USD = 10;

export function monthlyCapUsd(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env.RENDER_MONTHLY_CAP_USD?.trim();
  if (!raw) return DEFAULT_CAP_USD;
  const value = Number(raw);
  if (Number.isFinite(value) && value >= 0) return value;
  // Un tope mal escrito no abre la llave: queda el normal.
  console.error(JSON.stringify({ event: "render_cap_invalid" }));
  return DEFAULT_CAP_USD;
}

const Line = z.object({
  job: z.string(),
  usd: z.number().min(0),
  at: z.string().refine((at) => !Number.isNaN(Date.parse(at))),
  kind: z.enum(["reserve", "settle"]),
});
const MONTH = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
});

export function createRenderBudget(
  root: string,
  capUsd: number,
  now: () => Date = () => new Date(),
): RenderBudget {
  const file = join(root, "costs", "renders.jsonl");
  const spent = async (): Promise<number> => {
    const { values, broken } = await readJsonLines(file);
    const month = MONTH.format(now());
    const jobs = new Map<string, { usd: number; month: string }>();
    let unreadable = broken;
    for (const value of values) {
      const line = Line.safeParse(value);
      if (!line.success) {
        unreadable += 1;
        continue;
      }
      const { job, usd, at } = line.data;
      // Cuenta en el mes en que se mandó, aunque termine en el otro.
      jobs.set(job, { usd, month: jobs.get(job)?.month ?? MONTH.format(new Date(at)) });
    }
    if (unreadable > 0) {
      console.error(JSON.stringify({ event: "render_costs_unreadable", lines: unreadable }));
    }
    return [...jobs.values()].reduce((sum, j) => sum + (j.month === month ? j.usd : 0), 0);
  };
  const write = (kind: "reserve" | "settle", entry: BudgetEntry): Promise<void> =>
    appendJsonLine(file, { kind, at: now().toISOString(), ...entry });
  return {
    spent: () => inTurn(spent),
    reserve: (entry) =>
      inTurn(async () => {
        if (entry.usd > 0 && (await spent()) + entry.usd > capUsd + 1e-9) return false;
        await write("reserve", entry);
        return true;
      }),
    settle: (entry) => inTurn(() => write("settle", entry)),
  };
}

const KEY = Symbol.for("arquiagent.renders.budget");
/** De a uno en todo el proceso: dos pedidos a la vez no ven el mismo saldo. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const shared = globalThis as Record<symbol, unknown>;
  const before = (shared[KEY] as Promise<unknown> | undefined) ?? Promise.resolve();
  const next = before.then(work, work);
  shared[KEY] = next.catch(() => undefined);
  return next;
}
