import { type Doc } from "@arquiagent/plan-core";
import { type ComponentProps, createElement, act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Workspace } from "../../components/plan/workspace.tsx";
import { GENERIC } from "../../lib/library/kinds.ts";
import type { Product } from "../../lib/library/types.ts";
import {
  does,
  find,
  mount,
  planOf,
  press,
  refused,
  routerRefresh,
  seen,
  server,
  stub,
  textOf,
} from "../desk/desk.ts";
import { fakeDom } from "../desk/fake-dom.ts";
import { kitchen } from "../understand/fixture.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));
vi.mock("../../components/plan/desk-header.tsx", () => ({ DeskHeader: stub("header") }));
vi.mock("../../components/plan/export-button.tsx", () => ({ ExportButton: stub("export") }));
vi.mock("../../components/plan/left-bar/left-bar.tsx", () => ({ LeftBar: stub("left") }));
vi.mock("../../components/plan/action-bar.tsx", () => ({
  ActionBar: stub("bar"),
  BarButton: () => null,
}));
vi.mock("../../components/plan/voice/talk-button.tsx", () => ({ TalkButton: stub("talk") }));
vi.mock("../../components/plan/chat-panel.tsx", () => ({
  ChatPanel: stub("chat"),
  Progress: () => null,
}));
vi.mock("../../components/plan/side-panel.tsx", () => ({ SidePanel: () => null }));
vi.mock("../../components/plan/scene-pane.tsx", () => ({ ScenePane: () => null }));
vi.mock("../../components/plan/ink/ink-layer.tsx", () => ({ InkLayer: () => null }));
vi.mock("../../components/plan/sheet.tsx", () => ({
  Sheet: stub("sheet", (props) => (props.children as (zoom: unknown) => null)({})),
}));
/** El plano de mentira: un píxel es un milímetro y a la izquierda del cero no hay plano. */
vi.mock("../../components/plan/plan-canvas.tsx", () => ({
  PlanCanvas: stub("canvas", (props) => {
    props.handle.current = {
      pointAt: (x: number, y: number) => (x < 0 ? null : { x, y }),
    };
    return null;
  }),
}));
vi.mock("../../components/plan/place/place-layer.tsx", () => ({ PlaceLayer: stub("layer") }));
vi.mock("../../components/library/library-panel.tsx", () => ({ LibraryPanel: stub("shelf") }));

const doc = kitchen() as unknown as Doc;
const oven: Product = {
  ...GENERIC.find((item) => item.id === "base:combi_oven")!,
  id: "11111111-1111-4111-8111-111111111111",
  name: "Horno combi",
  brand: "Unox",
  model: "XEVC",
  generic: false,
  dims: { w: 600, d: 600, h: 843 },
};
const FREE = { x: 2000, y: 1500 };
const quiet = { estado: () => ({ marker: "k0", job: null }), versiones: () => ({ versions: [] }) };

let close: (() => Promise<void>) | null = null;
const open = async (more: Partial<ComponentProps<typeof Workspace>> = {}) => {
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  if (Object.keys(more).length === 0) {
    const desk = await mount(planOf(doc));
    close = desk.close;
  } else {
    for (const name of Object.keys(seen)) delete seen[name];
    const container = fakeDom();
    const { createRoot } = await import("react-dom/client");
    const { Workspace } = await import("../../components/plan/workspace.tsx");
    const root = createRoot(container);
    await act(async () =>
      root.render(
        createElement(Workspace, {
          plan: planOf(doc),
          learned: [],
          lesson: null,
          canDraw: true,
          remember: async () => null,
          ...more,
        }),
      ),
    );
    close = () => act(async () => root.unmount());
  }
  await does(() => undefined);
};
const shelf = () =>
  does(() => seen.left!.onSection(seen.left!.section === "equipos" ? null : "equipos"));
const banner = (): string => textOf(seen.sheet!.banner);
afterEach(async () => {
  await close?.();
  close = null;
  vi.unstubAllGlobals();
  routerRefresh.mockReset();
});

describe("poner un equipo de la librería", () => {
  it("arrastrado se ve su sombra y al soltarlo queda propuesto, con el mismo id en el servidor", async () => {
    const calls = server({
      ...quiet,
      equipo: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
    });
    await open();
    expect(seen.shelf).toBeUndefined();
    await shelf();
    await does(() => {
      expect(seen.shelf!.onTake(oven)).toBe(true);
    });
    await does(() => seen.shelf!.onMove(oven, FREE));
    const { ghost } = seen.canvas!;
    expect(ghost.problem).toBeNull();
    expect(ghost.doc.equipment[ghost.id]).toMatchObject({ catalog_id: oven.id });
    expect(calls).toEqual([]);

    await does(() => seen.shelf!.onDrop(oven, FREE));
    expect(calls).toEqual([
      {
        path: "equipo",
        body: {
          product: oven.id,
          at: FREE,
          id: ghost.id,
          view: { kind: "plan", rotation_deg: 0 },
          selected: [],
          seen: "r2|",
        },
      },
    ]);
    expect(seen.canvas!.ghost).toBeNull();
    expect(seen.canvas!.selected).toBe(ghost.id);
    expect((seen.canvas!.plan.doc as Doc).equipment).toHaveProperty(ghost.id);
  });

  it("donde no cabe la sombra sigue al dedo y dice por qué, también si es el primer lugar", async () => {
    const calls = server(quiet);
    await open();
    await shelf();
    const taken = Object.values(doc.equipment)[0]!.position;
    const at = { x: taken.x + 350, y: taken.y + 350 };
    await does(() => seen.shelf!.onTake(oven));
    await does(() => seen.shelf!.onMove(oven, at));
    const { ghost } = seen.canvas!;
    expect(ghost.doc).toBeNull();
    expect(ghost.outline[0]).toEqual({ x: at.x - 300, y: at.y - 300 });
    expect(textOf(seen.sheet!.footer)).toContain(ghost.problem);
    await does(() => seen.shelf!.onDrop(oven, at));
    expect(calls).toEqual([]);
  });

  it("si se corta el plano a mitad de un arrastre, al soltar no pone nada", async () => {
    const calls = server({ ...quiet, decidir: () => new Promise(() => undefined) });
    await open();
    await shelf();
    const { onTake, onDrop } = seen.shelf!;
    await does(() => onTake(oven));
    await does(() => void seen.bar!.onUndo());
    await does(() => onDrop(oven, FREE));
    expect(calls.map((call) => call.path)).toEqual(["decidir"]);
  });

  it("soltado fuera del plano no pone nada", async () => {
    const calls = server(quiet);
    await open();
    await shelf();
    await does(() => seen.shelf!.onTake(oven));
    await does(() => seen.shelf!.onMove(oven, FREE));
    await does(() => seen.shelf!.onMove(oven, { x: -5, y: 10 }));
    expect(seen.canvas!.ghost).toBeNull();
    await does(() => seen.shelf!.onDrop(oven, { x: -5, y: 10 }));
    expect(calls).toEqual([]);
    expect(seen.shelf!.placing).toBeNull();
  });

  it("con un toque pregunta dónde va, y Escape lo suelta", async () => {
    const calls = server({
      ...quiet,
      equipo: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
    });
    await open();
    await shelf();
    await does(() => seen.shelf!.onPick(oven));
    expect(banner()).toContain("Toque dónde va: Horno combi Unox XEVC.");
    await does(() => press("Escape"));
    expect(banner()).toBe("");

    await does(() => seen.shelf!.onPick(oven));
    const { placing } = seen.layer!;
    await does(() => placing.drop(placing.product, FREE));
    expect(calls.map((call) => call.path)).toEqual(["equipo"]);
  });

  it("si el servidor no lo acepta, sale del plano y dice por qué", async () => {
    server({ ...quiet, equipo: () => refused("NO_SIZE", "Faltan sus medidas.") });
    await open();
    await shelf();
    await does(() => seen.shelf!.onTake(oven));
    await does(() => seen.shelf!.onDrop(oven, FREE));
    expect(seen.canvas!.plan.doc).toEqual(doc);
    expect(textOf(seen.sheet!.footer)).toContain("Faltan sus medidas.");
  });

  it("al venir de la ficha ya está listo para ponerlo, y «Al medio» lo pone sin apuntar", async () => {
    const calls = server({
      ...quiet,
      equipo: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
    });
    await open({ bring: oven });
    expect(banner()).toContain("Horno combi");
    const middle = find(seen.sheet!.banner, (item) => item.props.children === "Al medio");
    await does(() => middle!.onPress());
    expect(calls).toHaveLength(1);
  });

  it("si ya no está en la librería o no tiene medidas, lo dice y el plano se abre igual", async () => {
    server(quiet);
    await open({ bring: "gone" });
    expect(textOf(seen.sheet!.footer)).toContain("ya no está en la librería");
    await close?.();
    await open({ bring: { ...oven, dims: null } });
    expect(textOf(seen.sheet!.footer)).toContain("Faltan sus medidas");
  });

  it("quien solo mira no tiene la librería", async () => {
    server(quiet);
    await open({ canDraw: false });
    expect(seen.bar).toBeUndefined();
    expect(seen.shelf).toBeUndefined();
  });
});
