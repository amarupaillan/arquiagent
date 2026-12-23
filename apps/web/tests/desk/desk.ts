import type { Doc } from "@arquiagent/plan-core";
import { act, type ComponentProps, createElement, type ReactElement, type ReactNode } from "react";
import { beforeAll, vi } from "vitest";

import type { PlanMessage } from "../../lib/plans/state.ts";
import type { Workspace, WorkspacePlan } from "../../components/plan/workspace.tsx";
import type { SceneHandle } from "../../components/plan/scene-pane.tsx";
import { fakeDom } from "./fake-dom.ts";

type Props = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Lo último que la mesa le pasó a cada pieza de la pantalla. */
export const seen: Record<string, Props> = {};
export const routerRefresh = vi.fn();

/** Reemplazo de una pieza de la pantalla: anota lo que recibe y dibuja a sus hijos. */
export const stub =
  (name: string, inside: (props: Props) => ReactNode = (props) => props.children as ReactNode) =>
  (props: Props): ReactNode => {
    seen[name] = props;
    return inside(props);
  };

export const replied = (id: string, said: string): PlanMessage => ({
  id: `m-${id}`,
  said,
  hasPhoto: false,
  about: [],
  at: "2026-12-22T12:00:00Z",
  reply: {
    id,
    understood: said,
    details: { measurements: [], assumptions: [], questions: [], warnings: [], lessons: [] },
    outcome: "accepted",
  },
});

export function planOf(doc: Doc, more: Partial<WorkspacePlan> = {}): WorkspacePlan {
  return {
    id: "p",
    name: "Cocina",
    version: 2,
    doc,
    base: doc,
    pendingId: null,
    canUndo: true,
    seen: "r2|",
    messages: [replied("a1", "croquis")],
    versions: [version("r2", 2, true), version("r1", 1, false)],
    job: null,
    marker: "k0",
    ...more,
  };
}
const version = (id: string, seq: number, current: boolean) => ({
  id,
  seq,
  said: "",
  did: `Versión ${seq}`,
  kind: "change" as const,
  copyOf: null,
  standing: true,
  current,
});

/** Una maqueta de mentira: no contesta nada, salvo lo que se le ponga. */
export const sceneHandle = (more: Partial<SceneHandle> = {}): SceneHandle => ({
  view: () => null,
  say: () => null,
  put: (_ops, said) => ({ ok: true, said }),
  yes: () => null,
  context: () => ({ finishes: {}, space: "r1", last: null }),
  home: () => undefined,
  undo: () => false,
  pointAt: () => null,
  ...more,
});

type Handler = (body: Props) => unknown;
/** Respuestas del servidor por el final de la dirección. Una promesa que no termina es la espera. */
export function server(routes: Record<string, Handler>): Array<{ path: string; body: Props }> {
  const calls: Array<{ path: string; body: Props }> = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const name = path.split("?")[0]?.split("/").at(-1) ?? "";
    const sent = init?.body;
    const body: Props =
      typeof sent === "string"
        ? (JSON.parse(sent) as Props)
        : sent instanceof FormData
          ? { ...Object.fromEntries(sent), about: sent.getAll("about") }
          : {};
    if (name !== "estado" && name !== "versiones") calls.push({ path: name, body });
    const handler = routes[name];
    if (!handler)
      return Response.json({ error: { code: "NONE", message: `sin ${name}` } }, { status: 500 });
    const reply = await handler(body);
    return reply instanceof Response ? reply : Response.json(reply);
  });
  return calls;
}
export const refused = (code: string, message: string): Response =>
  Response.json({ error: { code, message } }, { status: 409 });

// Cargar la mesa entera demora varios segundos con el equipo ocupado. Fuera de la primera prueba, que
// si no se pasa de tiempo y deja a las siguientes esperando.
beforeAll(async () => {
  fakeDom();
  await import("react-dom/client");
  await import("../../components/plan/workspace.tsx");
}, 60_000);

/** Monta la mesa de verdad. `show` hace llegar otro plano del servidor. */
export async function mount(
  plan: WorkspacePlan,
  scene?: ComponentProps<typeof Workspace>["scene"],
) {
  for (const name of Object.keys(seen)) delete seen[name];
  const container = fakeDom();
  const { createRoot } = await import("react-dom/client");
  const { Workspace } = await import("../../components/plan/workspace.tsx");
  const root = createRoot(container);
  const show = (next: WorkspacePlan) =>
    act(async () => {
      root.render(
        createElement(Workspace, {
          plan: next,
          learned: [],
          lesson: null,
          canDraw: true,
          remember: async () => null,
          ...(scene ? { scene } : {}),
        }),
      );
    });
  await show(plan);
  return { show, close: () => act(async () => root.unmount()) };
}

/** Aprieta una tecla. */
export const press = (key: string): void =>
  (window as unknown as { press: (key: string) => void }).press(key);

/** Hace algo en la pantalla y espera a que todo lo que se pueda resolver se resuelva. */
export const does = (what: () => unknown): Promise<void> =>
  act(async () => {
    what();
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });

/** Busca en lo que la mesa armó (sin montar) la primera pieza que cumpla. */
export function find(node: unknown, match: (item: ReactElement<Props>) => boolean): Props | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = find(item, match);
      if (found) return found;
    }
    return null;
  }
  if (typeof node !== "object" || node === null || !("props" in node)) return null;
  const item = node as ReactElement<Props>;
  if (match(item)) return item.props;
  return find(item.props.children, match);
}
/** Todo el texto y las propiedades de texto de algo que la mesa armó. */
export const textOf = (node: unknown): string =>
  typeof node === "string" || typeof node === "number"
    ? String(node)
    : Array.isArray(node)
      ? node.map(textOf).join("")
      : typeof node === "object" && node !== null && "props" in node
        ? [
            (node as ReactElement<Props>).props.text,
            (node as ReactElement<Props>).props.said,
            textOf((node as ReactElement<Props>).props.children),
          ]
            .filter(Boolean)
            .join(" ")
        : "";
