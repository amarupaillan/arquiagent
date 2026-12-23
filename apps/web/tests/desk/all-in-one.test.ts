import type { View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ScenePlace } from "../../components/plan/scene-pane.tsx";
import { kitchen, SCENE_VIEW } from "../understand/fixture.ts";
import { does, mount, planOf, routerRefresh, seen, server, stub } from "./desk.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));
vi.mock("../../components/plan/desk-header.tsx", () => ({ DeskHeader: stub("header") }));
vi.mock("../../components/plan/export-button.tsx", () => ({ ExportButton: () => null }));
vi.mock("../../components/plan/action-bar.tsx", () => ({
  ActionBar: stub("bar", (props) => props.talk as ReactNode),
  BarButton: () => null,
}));
vi.mock("../../components/plan/left-bar/left-bar.tsx", () => ({ LeftBar: stub("left") }));
vi.mock("../../components/plan/voice/talk-button.tsx", () => ({ TalkButton: stub("talk") }));
vi.mock("../../components/plan/chat-panel.tsx", () => ({
  ChatPanel: stub("chat"),
  Progress: () => null,
}));
vi.mock("../../components/plan/side-panel.tsx", () => ({ SidePanel: stub("panel") }));
vi.mock("../../components/plan/history.tsx", () => ({ History: () => null }));
vi.mock("../../components/plan/review-panel.tsx", () => ({ ReviewPanel: () => null }));
vi.mock("../../components/plan/scene-pane.tsx", () => ({
  ScenePane: stub("pane", (props) => [
    (props.children as (pick: unknown) => ReactNode)(props.onPick),
    (props.floating as (place: unknown) => ReactNode)({ frame: {}, boxOf: () => null }),
  ]),
}));
vi.mock("../../components/plan/ink/ink-layer.tsx", () => ({ InkLayer: () => null }));
vi.mock("../../components/plan/sheet.tsx", () => ({
  Sheet: stub("sheet", (props) => {
    const plan = (props.children as (zoom: unknown) => ReactNode)({});
    const together = props.together as ((a: ReactNode, b: ReactNode) => ReactNode) | undefined;
    return together ? together(plan, props.scene) : ((props.scene as ReactNode) ?? plan);
  }),
}));
vi.mock("../../components/plan/plan-canvas.tsx", () => ({
  PlanCanvas: stub("canvas", (props) =>
    (props.floating as (place: unknown) => ReactNode)({ frame: {}, boxOf: () => null }),
  ),
}));
vi.mock("../../components/plan/all-in-one/all-in-one.tsx", () => ({
  AllInOne: stub("all", (props) => [
    props.plan,
    props.scene,
    props.sketch,
    (props.render as () => ReactNode)(),
  ]),
}));
vi.mock("../../components/plan/all-in-one/sketch-pane.tsx", () => ({ SketchPane: stub("sketch") }));
vi.mock("../../components/plan/all-in-one/last-render-pane.tsx", () => ({
  LastRenderPane: stub("last"),
}));
vi.mock("../../components/library/library-panel.tsx", () => ({ LibraryPanel: stub("shelf") }));
let cards = 0;
vi.mock("../../components/plan/piece-cards.tsx", () => ({
  PieceCards: () => {
    cards += 1;
    return null;
  },
}));

const doc = kitchen() as unknown as Doc;
const quiet = { estado: () => ({ marker: "k0", job: null }), versiones: () => ({ versions: [] }) };
let place: ScenePlace;
const scene = (given: ScenePlace): ReactNode => {
  place = given;
  given.handle.current = {
    pointAt: () => null,
    view: () => SCENE_VIEW as View,
    undo: () => false,
    say: (said) => (said.includes("azulejo") ? "Puse azulejo blanco." : null),
  };
  return null;
};
let close: (() => Promise<void>) | null = null;
const open = async () => {
  const desk = await mount(planOf(doc), scene);
  close = desk.close;
  await does(() => seen.header!.onSpace("todo"));
  return desk;
};
afterEach(async () => {
  await close?.();
  close = null;
  vi.unstubAllGlobals();
});
const proposed = () => ({ kind: "proposed", said: "Listo.", seen: "r2|n1" });

describe("todo junto", () => {
  it("elegir una pieza en el plano la marca en los tres", async () => {
    server(quiet);
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    expect(seen.canvas!.selected).toBe("v1");
    expect(place.selected).toBe("v1");
    expect(seen.sketch!.held).toEqual(["v1"]);
    expect(seen.last!.held).toEqual(["v1"]);
  });

  it("elegirla en la maqueta la marca en los tres, y los botones salen una sola vez, ahí", async () => {
    server(quiet);
    await open();
    await does(() => seen.all!.onFront("maqueta"));
    await does(() => place.onPick("v1"));
    expect(seen.canvas!.selected).toBe("v1");
    expect(seen.sketch!.held).toEqual(["v1"]);
    cards = 0;
    await does(() => seen.canvas!.onPick("w1"));
    const once = cards;
    expect(once).toBeGreaterThan(0);
    expect(seen.pane!.floating({ frame: {}, boxOf: () => null })).not.toBeNull();
    expect(seen.canvas!.floating({ frame: {}, boxOf: () => null })).toBeNull();
  });

  it("«a la derecha» es la del dibujo que tocó último", async () => {
    const calls = server({ ...quiet, orden: proposed });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.talk!.onText("córrela 20 a la derecha"));
    expect(calls[0]!.body.view.kind).toBe("plan");
    await close!();
    const again = server({ ...quiet, orden: proposed });
    await open();
    await does(() => seen.all!.onFront("maqueta"));
    await does(() => place.onPick("v1"));
    await does(() => seen.talk!.onText("córrela 20 a la derecha"));
    expect(again[0]!.body.view.kind).toBe("scene");
  });

  it("una terminación la atiende la maqueta aunque haya tocado el plano", async () => {
    const calls = server(quiet);
    await open();
    await does(() => seen.talk!.onText("los muros con azulejo blanco"));
    expect(calls).toEqual([]);
    expect(seen.chat!.asides).toMatchObject([{ answer: "Puse azulejo blanco." }]);
  });

  it("el lápiz sigue disponible, y al volver al plano lo elegido se mantiene", async () => {
    server(quiet);
    await open();
    expect(seen.left!.pencil).not.toBeNull();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.header!.onSpace("plano"));
    expect(seen.canvas!.selected).toBe("v1");
    expect(seen.sheet!.together).toBeUndefined();
  });

  it("el panel parte recogido para dejar espacio, y se puede abrir", async () => {
    server(quiet);
    await open();
    expect(seen.panel!.state).toBe("closed");
    await does(() => seen.header!.onPanel());
    expect(seen.panel!.state).toBe("open");
  });
});
