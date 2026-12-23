import type { View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InHand } from "../../components/plan/move/use-mover.ts";
import type { ScenePlace } from "../../components/plan/scene-pane.tsx";
import { kitchen, SCENE_VIEW } from "../understand/fixture.ts";
import { does, mount, planOf, press, replied, routerRefresh, seen, server, stub } from "./desk.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));
vi.mock("../../components/plan/desk-header.tsx", () => ({ DeskHeader: stub("header") }));
vi.mock("../../components/plan/export-button.tsx", () => ({ ExportButton: () => null }));
vi.mock("../../components/plan/action-bar.tsx", () => ({
  ActionBar: stub("bar", (props) => [props.talk, props.pencil]),
  BarButton: () => null,
}));
vi.mock("../../components/plan/voice/talk-button.tsx", () => ({ TalkButton: stub("talk") }));
vi.mock("../../components/plan/chat-panel.tsx", () => ({
  ChatPanel: stub("chat"),
  Progress: () => null,
}));
vi.mock("../../components/plan/side-panel.tsx", () => ({ SidePanel: stub("panel") }));
vi.mock("../../components/plan/history.tsx", () => ({ History: () => null }));
vi.mock("../../components/plan/review-panel.tsx", () => ({ ReviewPanel: () => null }));
vi.mock("../../components/plan/scene-pane.tsx", () => ({
  ScenePane: stub("pane", (props) => (props.children as (pick: unknown) => ReactNode)(() => null)),
}));
vi.mock("../../components/plan/ink/ink-layer.tsx", () => ({ InkLayer: () => null }));
vi.mock("../../components/plan/sheet.tsx", () => ({
  Sheet: stub("sheet", (props) =>
    props.photoOnly
      ? null
      : ((props.scene as ReactNode) ?? (props.children as (zoom: unknown) => ReactNode)({})),
  ),
}));
vi.mock("../../components/plan/plan-canvas.tsx", () => ({
  PlanCanvas: stub("canvas", () => null),
}));
vi.mock("../../components/library/library-panel.tsx", () => ({ LibraryPanel: stub("shelf") }));
vi.mock("../../components/plan/piece-cards.tsx", () => ({ PieceCards: () => null }));

const doc = kitchen() as unknown as Doc;
const quiet = { estado: () => ({ marker: "k0", job: null }), versiones: () => ({ versions: [] }) };
let place: ScenePlace;
const scene = (given: ScenePlace): ReactNode => {
  place = given;
  given.handle.current = {
    pointAt: () => null,
    view: () => SCENE_VIEW as View,
    products: () => [],
    reveal: () => undefined,
  };
  return null;
};

let close: (() => Promise<void>) | null = null;
const open = async (mode: "plano" | "maqueta" | "render", plan = planOf(doc)) => {
  const desk = await mount(plan, scene);
  close = desk.close;
  if (mode !== "plano") await does(() => seen.header!.onSpace(mode));
  return desk;
};
afterEach(async () => {
  await close?.();
  close = null;
  vi.unstubAllGlobals();
});
const say = (said: string) => does(() => seen.talk!.onText(said));
const mode = (): unknown => seen.header!.space;
const answers = (): string[] =>
  (seen.chat!.asides as Array<{ answer: string }>).map((item) => item.answer);
const escalates = () => ({ kind: "escalate", reason: "ai_unavailable" });

describe("rodear en la maqueta", () => {
  it("lo rodeado queda elegido, citado en el chat, y va con lo que diga", async () => {
    const calls = server({ ...quiet, orden: escalates });
    await open("maqueta");
    await does(() => place.onLasso(["e2", "e3"]));
    expect(place.marked).toEqual(["e2", "e3"]);
    expect(mode()).toBe("maqueta");
    expect(seen.chat!.about).toMatchObject([{ id: "e2" }, { id: "e3" }]);
    await say("hazlas más bajas");
    expect(calls.find(({ path }) => path === "orden")?.body.selected).toEqual(["e2", "e3"]);
  });

  it("«en acero inoxidable» es para todo lo rodeado", async () => {
    const calls = server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
    });
    await open("maqueta");
    await does(() => place.onLasso(["e2", "e3"]));
    await say("en acero negro");
    expect(calls.map((call) => call.path)).toEqual(["cambio"]);
    const steel = { material: "acero-negro" };
    expect(place.proposal?.finishes).toMatchObject({ e2: steel, e3: steel });
  });

  it("rodear una sola la elige igual que tocarla", async () => {
    server(quiet);
    await open("maqueta");
    await does(() => place.onLasso(["e2"]));
    expect(place.selected).toBe("e2");
    expect(seen.panel!.tab).toBe("propiedades");
  });
});

describe("el chat según el modo", () => {
  it("un muro pedido en la maqueta va al servidor con la vista 3D y queda propuesto en el plano", async () => {
    const calls = server({
      ...quiet,
      orden: () => ({ kind: "proposed", said: "Agregué un muro.", seen: "r2|n1" }),
    });
    const desk = await open("maqueta");
    await say("agrega un muro a 1,50 del de la derecha");
    expect(calls).toMatchObject([
      {
        path: "orden",
        body: { said: "agrega un muro a 1,50 del de la derecha", view: { kind: "scene" } },
      },
    ]);
    const walled = structuredClone(doc);
    walled.walls.w9 = { ...walled.walls.w2!, id: "w9", kind: "new" } as never;
    const more = { base: doc, pendingId: "n1", seen: "r2|n1" };
    await desk.show(planOf(walled, more));
    // El mismo plano en los tres modos.
    expect(place.proposal?.walls).toHaveProperty("w9");
    await does(() => seen.header!.onSpace("plano"));
    expect((seen.canvas!.plan.doc as Doc).walls).toHaveProperty("w9");
  });

  it.each(["plano", "maqueta"] as const)(
    "«renderiza» en %s abre el render, sin pasar por quien lee el plano",
    async (from) => {
      const calls = server(quiet);
      await open(from);
      await say("renderiza");
      expect(mode()).toBe("render");
      expect(place).toMatchObject({ mode: "render", revision: "r2", photoAsked: false });
      expect(calls).toEqual([]);
      expect(answers().join()).toContain("Este es el render");
    },
  );

  it("«saca una foto» en la maqueta abre el render y la pide una sola vez", async () => {
    server(quiet);
    await open("maqueta");
    await say("saca una foto");
    expect(place).toMatchObject({ mode: "render", photoAsked: true });
    await does(() => place.onPhotoAnswer("Sacando la foto."));
    expect(answers()).toEqual(["Sacando la foto."]);
    await does(() => seen.header!.onSpace("plano"));
    await does(() => seen.header!.onSpace("render"));
    expect(place.photoAsked).toBe(false);
  });

  it("con un cambio sin aceptar no saca la foto, y lo dice", async () => {
    server(quiet);
    await open("maqueta", planOf(doc, { base: doc, pendingId: "n1", seen: "r2|n1" }));
    await say("saca una foto");
    expect(place.photoAsked).toBe(false);
    expect(answers().join()).toContain("aceptar o deshacer");
  });

  it("una terminación queda propuesta en el plano, sin IA", async () => {
    const calls = server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
    });
    await open("maqueta");
    await say("los muros con cerámica blanca");
    expect(calls.map((call) => call.path)).toEqual(["cambio"]);
    expect(place.proposal?.finishes).toMatchObject({ "*:walls": { material: "ceramica" } });
  });

  it.each(["maqueta", "render"] as const)(
    "en %s, lo que no es del plano no llega a quien lee el plano",
    async (space) => {
      const calls = server({ ...quiet, orden: escalates });
      await open(space);
      await say("que se vea más acogedor");
      expect(calls.map((call) => call.path)).toEqual(["orden"]);
      expect(answers().join()).toContain(space === "maqueta" ? "En la maqueta" : "En el render");
    },
  );

  it("en el plano sigue leyéndolo quien lee el plano", async () => {
    const calls = server({ ...quiet, orden: escalates, mensajes: () => ({ ok: true }) });
    await open("plano");
    await say("que se vea más acogedor");
    expect(calls.map((call) => call.path)).toEqual(["orden", "mensajes"]);
  });

  it("con una pregunta del plano abierta, la maqueta sigue atendiendo lo suyo", async () => {
    const asked = replied("a1", "croquis");
    asked.reply!.details.questions = [{ text: "¿Qué recinto es?", options: [] }] as never;
    asked.reply!.outcome = "proposed" as never;
    const calls = server({ ...quiet, mensajes: () => ({ ok: true }) });
    await open("maqueta", planOf(doc, { messages: [asked] }));
    await say("que se vea más acogedor todo");
    expect(calls).toEqual([]);
    expect(answers().join()).toContain("En la maqueta");
    // Algo corto todavía puede ser la respuesta.
    await say("la cocina");
    expect(calls.map((call) => call.path)).toEqual(["mensajes"]);
    await say("quiero ver el render");
    expect(mode()).toBe("render");
  });

  it("con una pregunta abierta, un muro pedido en la maqueta va con la vista 3D", async () => {
    const asked = replied("a1", "croquis");
    asked.reply!.details.questions = [{ text: "¿Qué recinto es?", options: [] }] as never;
    const calls = server({
      ...quiet,
      orden: () => ({ kind: "proposed", said: "Agregué un muro.", seen: "r2|n1" }),
    });
    await open("maqueta", planOf(doc, { messages: [asked] }));
    await say("agrega un muro a 1,50 del de la derecha");
    expect(calls).toMatchObject([{ path: "orden", body: { view: { kind: "scene" } } }]);
  });

  it("con una pregunta abierta y una pieza elegida, «córrela» va con la vista 3D", async () => {
    const asked = replied("a1", "croquis");
    asked.reply!.details.questions = [{ text: "¿Qué recinto es?", options: [] }] as never;
    const calls = server({
      ...quiet,
      orden: () => ({ kind: "proposed", said: "Corrí la ventana.", seen: "r2|n1" }),
    });
    await open("plano", planOf(doc, { messages: [asked] }));
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.header!.onSpace("maqueta"));
    await say("córrela 20 a la derecha");
    expect(calls).toMatchObject([
      { path: "orden", body: { selected: ["v1"], view: { kind: "scene" } } },
    ]);
  });

  it("pedir una foto que nombra una terminación no la cambia", async () => {
    const calls = server(quiet);
    await open("maqueta");
    await say("saca una foto del piso de porcelanato");
    expect(calls).toEqual([]);
    expect(place.proposal).toBeNull();
    expect(place).toMatchObject({ mode: "render", photoAsked: true });
  });

  it("en el render, hablar del render no saca una foto", async () => {
    server({ ...quiet, orden: escalates });
    await open("render");
    await say("el render se ve muy oscuro");
    expect(place.photoAsked).toBe(false);
    expect(answers().join()).toContain("En el render");
    await say("renderiza");
    expect(place.photoAsked).toBe(true);
  });

  it("al pasar al render nada queda elegido: una tecla no mueve lo que no se ve", async () => {
    server(quiet);
    await open("plano");
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.header!.onSpace("maqueta"));
    expect(place.selected).toBe("v1");
    await does(() => seen.header!.onSpace("render"));
    expect(place.selected).toBeNull();
  });
});

describe("mover con la mano", () => {
  const moved = () => ({ kind: "proposed", said: "Moví el mesón.", seen: "r2|n1" });
  const drag = async (id: string, by: { x: number; y: number }) => {
    let live: unknown;
    let done: boolean | undefined;
    let held: InHand;
    await does(() => {
      const hand = (held = place.mover.take(id, () => undefined)!);
      live = hand.to({ x: by.x / 2, y: by.y / 2 });
      live = hand.to(by);
    });
    await does(() => {
      done = held.drop();
    });
    return { live: live as { doc: Doc; problem: string | null }, done };
  };

  it("lo que se ve al arrastrar es lo que se propone, en una sola orden, y vale en los tres modos", async () => {
    const calls = server({ ...quiet, cambio: moved });
    await open("maqueta");
    const [id, piece] = Object.entries(doc.equipment)[0]!;
    const { live, done } = await drag(id, { x: 300, y: 900 });
    expect(done).toBe(true);
    expect(live.doc.equipment[id]!.position).not.toEqual(piece.position);
    expect(place.proposal!.equipment[id]).toEqual(live.doc.equipment[id]);
    expect(calls.map(({ path }) => path)).toEqual(["cambio"]);
    expect(calls[0]!.body).toMatchObject({ command: { verb: "move_to", id }, selected: [id] });
    await does(() => seen.header!.onSpace("plano"));
    expect((seen.canvas!.plan.doc as Doc).equipment[id]).toEqual(live.doc.equipment[id]);
  });

  it("soltada donde estaba no propone nada", async () => {
    const calls = server({ ...quiet, cambio: moved });
    await open("maqueta");
    const { done } = await drag(Object.keys(doc.equipment)[0]!, { x: 0, y: 0 });
    expect(done).toBe(false);
    expect(calls).toEqual([]);
    expect(place.proposal).toBeNull();
  });

  it("donde no cabe vuelve a su lugar y dice por qué, sin mandar nada", async () => {
    const calls = server({ ...quiet, cambio: moved });
    await open("maqueta");
    const [id, piece] = Object.entries(doc.equipment)[0]!;
    const [, other] = Object.entries(doc.equipment)[1]!;
    const by = {
      x: other.position.x - piece.position.x + 5,
      y: other.position.y - piece.position.y + 5,
    };
    await does(() => seen.canvas?.onPick?.(id));
    const { live, done } = await drag(id, by);
    expect(live.problem).not.toBeNull();
    expect(done).toBe(false);
    expect(calls).toEqual([]);
    expect(place.proposal).toBeNull();
    expect(JSON.stringify(seen.sheet!.footer.props)).toContain("chocar");
  });

  it("Escape con la pieza en la mano la devuelve, y mientras se guarda no se toma otra", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const calls = server({
      ...quiet,
      cambio: moved,
      decidir: () => new Promise((resolve) => (answer = resolve)),
    });
    await open("maqueta");
    const id = Object.keys(doc.equipment)[0]!;
    let back = 0;
    await does(() => place.mover.take(id, () => (back += 1))!.to({ x: 400, y: 900 }));
    await does(() => press("Escape"));
    expect(back).toBe(1);
    expect(calls).toEqual([]);
    await drag(id, { x: 300, y: 900 });
    await does(() => seen.bar!.onAccept());
    expect(place.mover.can(id, "pen")).toBe(false);
    expect(place.mover.take(id, () => undefined)).toBeNull();
    await does(() => answer({ seen: "r3|" }));
  });
});
