import type { View } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InHand } from "../../components/plan/move/use-mover.ts";
import type { SceneHandle, ScenePlace } from "../../components/plan/scene-pane.tsx";
import { kitchen, SCENE_VIEW } from "../understand/fixture.ts";
import {
  does,
  mount,
  planOf,
  press,
  replied,
  routerRefresh,
  sceneHandle,
  seen,
  server,
  stub,
} from "./desk.ts";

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
/** La única frase de la maqueta de mentira que es una terminación. */
const FINISH = "los muros con azulejo blanco";
let place: ScenePlace;
/** Lo que una prueba le cambia a la maqueta de mentira: se rehace en cada dibujo. */
let scenery: Partial<SceneHandle> = {};
const scene = (given: ScenePlace): ReactNode => {
  place = given;
  given.handle.current = sceneHandle({
    view: () => SCENE_VIEW as View,
    say: (said) => (said === FINISH ? "Puse azulejo blanco." : null),
    ...scenery,
  });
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
  scenery = {};
  vi.unstubAllGlobals();
});
const say = (said: string) => does(() => seen.talk!.onText(said));
const mode = (): unknown => seen.header!.space;
const answers = (): string[] =>
  (seen.chat!.asides as Array<{ answer: string }>).map((item) => item.answer);
const escalates = () => ({ kind: "escalate", reason: "ai_unavailable" });
const beige = [
  { op: "finish.set", target: "r1:floor", finish: { material: "porcelanato_beige_60x60" } },
];
const offers = () => ({
  kind: "ask",
  text: "¿Cuál de estos?",
  options: [
    { label: "Porcelanato beige en el piso", ops: beige },
    { label: "Ver el render", go: "render" },
  ],
});
/** La franja de abajo, con su pregunta y sus opciones. */
const strip = () => {
  const { props } = seen.sheet!.footer as { props: Record<string, unknown> };
  return props as {
    text: string;
    options: Array<{ label: string }>;
    onChoose: (option: unknown) => void;
  };
};
const choose = (at: number) => does(() => strip().onChoose(strip().options[at]));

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

  it("una terminación la contesta la maqueta y queda en la conversación", async () => {
    const calls = server(quiet);
    await open("maqueta");
    await say(FINISH);
    expect(calls).toEqual([]);
    expect(seen.chat!.asides).toMatchObject([{ said: FINISH, answer: "Puse azulejo blanco." }]);
  });

  it.each(["maqueta", "render"] as const)(
    "en %s, lo que no es del plano no llega a quien lee el plano: se busca cómo resolverlo",
    async (space) => {
      const calls = server({ ...quiet, orden: escalates, resolver: offers });
      await open(space);
      await say("que se vea más acogedor");
      expect(calls.map((call) => call.path)).toEqual(["orden", "resolver"]);
      expect(calls[1]!.body).toMatchObject({ mode: space, space: "r1", view: { kind: "scene" } });
      expect(answers()).toEqual(["¿Cuál de estos?"]);
      expect(strip().options).toHaveLength(2);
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
    const calls = server({ ...quiet, resolver: offers, mensajes: () => ({ ok: true }) });
    await open("maqueta", planOf(doc, { messages: [asked] }));
    await say("que se vea más acogedor todo");
    expect(calls.map((call) => call.path)).toEqual(["resolver"]);
    expect(answers()).toEqual(["¿Cuál de estos?"]);
    calls.length = 0;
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

  it("pedir una foto que nombra una terminación no la saca de la maqueta", async () => {
    server(quiet);
    await open("maqueta");
    let finishes = 0;
    place.handle.current!.say = () => {
      finishes += 1;
      return "Saqué esa terminación.";
    };
    await say("saca una foto del piso de porcelanato");
    expect(finishes).toBe(0);
    expect(place).toMatchObject({ mode: "render", photoAsked: true });
  });

  it("en el render, hablar del render no saca una foto", async () => {
    server({ ...quiet, orden: escalates, resolver: offers });
    await open("render");
    await say("el render se ve muy oscuro");
    expect(place.photoAsked).toBe(false);
    expect(answers()).toEqual(["¿Cuál de estos?"]);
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

describe("busca cómo resolverlo", () => {
  it("tocar una opción pone la terminación y la cuenta", async () => {
    server({ ...quiet, orden: escalates, resolver: offers });
    await open("maqueta");
    const put = vi.fn((_ops: unknown, said: string) => ({ ok: true, said }));
    scenery = { put };
    await say("que se vea más acogedor");
    await choose(0);
    expect(put).toHaveBeenCalledWith(beige, "Porcelanato beige en el piso");
    expect(answers().at(-1)).toBe("Porcelanato beige en el piso");
  });

  it("«Ok» no llama a nadie; con una sola opción la elige, con varias pide tocar", async () => {
    const calls = server({ ...quiet, orden: escalates, resolver: offers });
    await open("maqueta");
    await say("Ok");
    expect(calls).toEqual([]);
    expect(answers()).toEqual(["Perfecto, queda así."]);
    await say("que se vea más acogedor");
    await say("Ok");
    expect(answers().at(-1)).toContain("Toque una de las opciones");
    expect(strip().options).toHaveLength(2);
    scenery = { yes: () => "Cerámica blanca." };
    await does(() => (seen.sheet!.footer.props as { onClose: () => void }).onClose());
    await say("sí");
    expect(answers().at(-1)).toBe("Cerámica blanca.");
  });

  it("«No aparece» dice qué fue lo último y ofrece mostrarlo, sin llamar a nadie", async () => {
    const calls = server(quiet);
    scenery = {
      context: () => ({
        finishes: {},
        space: "r1",
        last: { said: "Azulejo en este muro.", piece: "w1" },
      }),
    };
    await open("maqueta");
    await say("No aparece");
    expect(calls).toEqual([]);
    expect(strip().text).toContain("Azulejo en este muro");
    expect(strip().options.map(({ label }) => label)).toEqual([
      "Marcar dónde está",
      "Ver todo",
      "Ver la lista de piezas",
    ]);
    await choose(0);
    expect(place.selected).toBe("w1");
  });

  it("si no cabe, pregunta con lo que se había intentado", async () => {
    const commands = [{ verb: "move_by", id: "v1", direction: "right", mm: 500 }];
    const calls = server({
      ...quiet,
      orden: () => ({ kind: "cannot", message: "No cabe.", commands }),
      resolver: () => ({
        kind: "ask",
        text: "No cabe. Lo más que cabe es 35 cm.",
        options: [{ label: "Correr 35", command: { ...commands[0], mm: 350 } }],
      }),
      cambio: () => ({ kind: "proposed", said: "Corrí.", seen: "r2|n1" }),
    });
    await open("plano");
    await say("corre la ventana 50 a la derecha");
    expect(calls[1]).toMatchObject({
      path: "resolver",
      body: { mode: "plano", why: "No cabe.", tried: commands },
    });
    expect(strip().options.map(({ label }) => label)).toEqual(["Correr 35", "Que lo vea la IA"]);
    await say("ok");
    expect(calls.at(-1)).toMatchObject({ path: "cambio", body: { command: { mm: 350 } } });
  });

  it("con el tope del día usado igual ofrece qué hacer", async () => {
    const limit = () =>
      Response.json({ error: { code: "AI_DAILY_LIMIT", message: "Tope." } }, { status: 429 });
    const calls = server({ ...quiet, orden: limit, resolver: offers });
    await open("maqueta");
    await say("otra onda");
    expect(calls.map(({ path }) => path)).toEqual(["orden", "resolver"]);
    expect(strip().options).toHaveLength(2);
  });

  it("dos cosas a la vez: pone la terminación y avisa que lo del plano falta aceptarlo", async () => {
    server({
      ...quiet,
      orden: escalates,
      resolver: () => ({
        kind: "done",
        ops: beige,
        said: "Corrí el mesón. Porcelanato beige.",
        differs: null,
        proposed: true,
      }),
    });
    await open("maqueta");
    await say("otra onda");
    expect(answers().at(-1)).toContain("falta aceptarlo");
  });

  it("si el servidor falla, no puso nada y la frase vuelve a la caja", async () => {
    server({ ...quiet, orden: escalates });
    await open("maqueta");
    const put = vi.fn();
    scenery = { put };
    await say("otra onda");
    expect(put).not.toHaveBeenCalled();
    expect(seen.chat!.unsent.text).toBe("otra onda");
  });

  it("con un cambio en azul, «ok» no pone la terminación que quedó ofrecida", async () => {
    server(quiet);
    const yes = vi.fn((sure: boolean) => (sure ? "La puse." : "Toque una."));
    scenery = { yes };
    await open("maqueta", planOf(doc, { pendingId: "n1", seen: "r2|n1" }));
    await say("ok");
    await say("gracias");
    expect(yes.mock.calls).toEqual([[false], [false]]);
  });

  it("una opción que se toca ya en el plano abre la maqueta y queda puesta", async () => {
    server({ ...quiet, orden: escalates, resolver: offers });
    await open("maqueta");
    await say("que se vea más acogedor");
    await does(() => (seen.header!.onSpace as (to: string) => void)("plano"));
    // Al salir de la maqueta de verdad, React la desarma y su mango queda en null.
    place.handle.current = null;
    await choose(0);
    expect(place).toMatchObject({
      mode: "maqueta",
      toSay: { ops: beige, said: "Porcelanato beige en el piso" },
    });
  });

  it("un color pedido en el plano se lleva a la maqueta, y ella lo atiende", async () => {
    const calls = server(quiet);
    await open("plano");
    await say(FINISH);
    expect(calls).toEqual([]);
    await choose(0);
    expect(place).toMatchObject({ mode: "maqueta", toSay: FINISH });
    await does(() => place.onSaid("Puse azulejo blanco."));
    expect(place.toSay).toBeNull();
    expect(answers().at(-1)).toBe("Puse azulejo blanco.");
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
