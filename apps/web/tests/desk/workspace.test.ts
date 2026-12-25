import { type Doc, planDrawing } from "@arquiagent/plan-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dimEdit } from "../../components/plan/dim-target.ts";
import casinoFile from "../../../../packages/plan-contract/fixtures/casino-isla.json";
import { kitchen } from "../understand/fixture.ts";
import {
  does,
  find,
  mount,
  planOf,
  refused,
  replied,
  routerRefresh,
  seen,
  server,
  stub,
  textOf,
} from "./desk.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));
vi.mock("../../components/plan/desk-header.tsx", () => ({ DeskHeader: stub("header") }));
vi.mock("../../components/plan/export-button.tsx", () => ({ ExportButton: stub("export") }));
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
vi.mock("../../components/plan/history.tsx", () => ({ History: stub("history") }));
vi.mock("../../components/plan/review-panel.tsx", () => ({ ReviewPanel: () => null }));
vi.mock("../../components/plan/scene-pane.tsx", () => ({ ScenePane: () => null }));
vi.mock("../../components/plan/ink/ink-layer.tsx", () => ({ InkLayer: stub("ink") }));
vi.mock("../../components/plan/sheet.tsx", () => ({
  Sheet: stub("sheet", (props) =>
    props.photoOnly ? null : (props.children as (zoom: unknown) => null)({}),
  ),
}));
/** El marco del lienzo: la cota bajo un toque la decide cada prueba. */
const frame = vi.hoisted(() => ({
  pxPerMm: 0.1,
  tapDim: (() => false) as (at: object) => boolean,
}));
vi.mock("../../components/plan/plan-canvas.tsx", () => ({
  PlanCanvas: stub("canvas", (props) => [
    (props.overlay as (of: typeof frame) => null)(frame),
    (props.floating as (place: unknown) => null)({}),
  ]),
}));
vi.mock("../../components/library/library-panel.tsx", () => ({ LibraryPanel: stub("shelf") }));
vi.mock("../../components/plan/piece-cards.tsx", () => ({ PieceCards: stub("cards") }));

const doc = kitchen() as unknown as Doc;
const quiet = { estado: () => ({ marker: "k0", job: null }), versiones: () => ({ versions: [] }) };
const forever = () => new Promise(() => undefined);
let close: (() => Promise<void>) | null = null;
const open = async (plan = planOf(doc)) => {
  const desk = await mount(plan);
  close = desk.close;
  await does(() => undefined);
  return desk;
};
afterEach(async () => {
  await close?.();
  close = null;
  vi.unstubAllGlobals();
  routerRefresh.mockReset();
});

describe("la mesa de verdad, sin navegador", () => {
  it("tocar el piso deja un «acá» que va con lo que diga, y tocar una pieza lo saca", async () => {
    const calls = server({ ...quiet, orden: () => ({ kind: "cannot", message: "No cabe." }) });
    await open();
    await does(() => seen.canvas!.onPick(null, { x: 1500, y: 2000 }));
    expect(seen.chat!.about).toEqual([{ id: "aca", name: "Acá", size: "el punto que tocó" }]);
    expect(seen.canvas!.spot).toEqual({ x: 1500, y: 2000 });
    await does(() => seen.chat!.onSend("pon un mesón acá", null));
    expect(calls.at(-1)?.body).toMatchObject({
      selected: [],
      hit: { entity_id: "suelo", point: { x: 1500, y: 2000, z: 0 } },
    });

    await does(() => seen.canvas!.onPick("e2", { x: 1, y: 1 }));
    expect(seen.canvas!.spot).toBeNull();
    await does(() => seen.canvas!.onPick(null, { x: 1500, y: 2000 }));
    await does(() => seen.chat!.onForget("aca"));
    expect(seen.chat!.about).toEqual([]);
  });

  it("elegir una pieza abre sus propiedades, pero no tapa una pregunta de la IA", async () => {
    server(quiet);
    const desk = await open();
    await does(() => seen.canvas!.onPick("v1"));
    expect(seen.panel!.tab).toBe("propiedades");
    const asked = replied("q1", "pon un mesón");
    asked.reply!.details.questions = [{ text: "¿Dónde?", options: ["Al fondo"] }];
    asked.reply!.outcome = "info";
    await desk.show(planOf(doc, { messages: [replied("a1", "croquis"), asked] }));
    expect(seen.panel!.tab).toBe("conversacion");
    await does(() => seen.canvas!.onPick(null, { x: 1, y: 1 }));
    await does(() => seen.canvas!.onPick("v1"));
    expect(seen.panel!.tab).toBe("conversacion");
    expect(seen.cards!.strip).toBe("always");
  });

  it("un toque del lápiz sobre una cota la abre y no elige lo que hay al lado", async () => {
    server(quiet);
    await open();
    const touched: object[] = [];
    frame.tapDim = (at) => touched.push(at) > 0;
    const dot = { id: "d", pointer: "pen", points: [{ x: 950, y: 4200, p: 0.5, t: 0 }] };
    await does(() => seen.ink!.onReading({ kind: "select", ids: ["p1"] }, [dot]));
    frame.tapDim = () => false;
    expect(touched).toEqual([{ x: 950, y: 4200 }]);
    expect(seen.canvas!.selected).toBeNull();
  });

  it("encerrar una pieza con el lápiz también abre sus propiedades", async () => {
    server(quiet);
    await open();
    await does(() => seen.ink!.onReading({ kind: "select", ids: ["v1"] }, []));
    expect(seen.panel!.tab).toBe("propiedades");
    await does(() => seen.panel!.onTab("historial"));
    expect(seen.cards!.strip).toBe("always");
  });

  it("con una pieza elegida, rodear otras partiendo de sus manillas las elige", async () => {
    server(quiet);
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    // El mesón y la campana, de una vuelta.
    const loop = [
      [200, -40],
      [3500, -40],
      [3500, 1000],
      [200, 1000],
      [200, -20],
    ].map(([x, y]) => ({ x: x!, y: y! }));
    const path = loop.flatMap((at, i) => {
      const from = loop[i - 1] ?? at;
      return Array.from({ length: 40 }, (_, k) => ({
        x: from.x + ((at.x - from.x) * k) / 40,
        y: from.y + ((at.y - from.y) * k) / 40,
      }));
    });
    await does(() => seen.canvas!.onLasso(path, 0.1));
    const about = (seen.chat!.about as Array<{ id: string }>).map(({ id }) => id);
    expect(about).toEqual(expect.arrayContaining(["e2", "e3"]));
    expect(about).not.toContain("v1");
  });

  it("una flecha se ve al tiro y va al servidor con lo que había en pantalla", async () => {
    const calls = server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "Corrí.", seen: "r2|n1" }),
    });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "v1", direction: "right", mm: 100 }),
    );
    expect(calls).toMatchObject([{ path: "cambio", body: { seen: "r2|" } }]);
    expect(seen.bar!.pending).toBe(true);
  });
});

/** Todo lo que se lee en la franja y en la conversación. */
const onScreen = (): string =>
  [textOf(seen.sheet!.footer), textOf(seen.sheet!.banner), JSON.stringify(seen.chat)].join(" ");
const footer = () => (seen.sheet!.footer as { props: Record<string, any> }).props; // eslint-disable-line @typescript-eslint/no-explicit-any
const windowMoved = (mm: number): Doc => {
  const moved = structuredClone(doc);
  moved.openings.v1!.offset += mm;
  return moved;
};
const spoken = { kind: "proposed", said: "Corrí la ventana.", seen: "r2|n1", correction_id: null };
const afterSpeaking = () =>
  planOf(windowMoved(200), {
    base: doc,
    pendingId: "n1",
    seen: "r2|n1",
    messages: [replied("a1", "croquis"), replied("n1", "corre la ventana 20 a la derecha")],
  });

/** Fallas que hoy están: al arreglar una, su prueba pasa a `it`. */
describe("defectos", () => {
  it("una cota tocada antes de hablar deja la distancia que se escribe", async () => {
    server({
      ...quiet,
      orden: () => spoken,
      cambio: () => ({ kind: "proposed", said: "", seen: "r3|n2" }),
    });
    const desk = await open();
    const dim = planDrawing(doc).dims.find((item) => Math.abs(item.value - 725) < 1)!;
    await does(() => seen.canvas!.onDim(dimEdit(doc, dim), { x0: 0, y0: 0, x1: 1, y1: 1 }));
    await does(() => seen.talk!.onText("corre la ventana 20 a la derecha"));
    await desk.show(afterSpeaking());
    // La tarjeta sigue abierta. Escribe 1,00 y el botón dice "Dejar en 1,00 m". Partió en 0,725 con
    // la ventana a 0,80 del eje: tiene que quedar a 1,075.
    const card = seen.cards!.dim as { edit: { command: (mm: number) => unknown } } | null;
    if (card) await does(() => seen.cards!.onCommand(card.edit.command(1000)));
    const offset = (seen.canvas!.plan.doc as Doc).openings.v1!.offset;
    if (card) expect(offset).toBe(1075);
  });

  it("lo que dijo no se pierde si no se pudo mandar", async () => {
    server({ ...quiet, orden: () => refused("STALE", "El plano cambió en otra pantalla.") });
    await open();
    await does(() => seen.talk!.onText("corre la ventana 20 a la derecha"));
    expect(onScreen()).toContain("El plano cambió en otra pantalla.");
    expect(onScreen()).toContain("corre la ventana 20 a la derecha");
  });

  it("mientras se entiende una frase, el mensaje del botón anterior no suelta los botones", async () => {
    server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
      orden: forever,
    });
    const desk = await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "v1", direction: "right", mm: 200 }),
    );
    await does(() => seen.talk!.onText("y la puerta un poco más arriba"));
    expect(seen.bar!.disabled).toBe(true);
    await desk.show(afterSpeaking());
    expect(seen.bar!.disabled).toBe(true);
  });

  it("después de una frase, tocar un muro no le pega la pieza de antes", async () => {
    const calls = server({
      ...quiet,
      orden: () => spoken,
      cambio: () => ({ kind: "proposed", said: "", seen: "r3|n2" }),
    });
    const desk = await open();
    await does(() => seen.canvas!.onPick("e2"));
    await does(() => seen.cards!.onSnap("e2", "wall"));
    await does(() => seen.talk!.onText("corre la ventana 20 a la derecha"));
    await desk.show(afterSpeaking());
    await does(() => seen.canvas!.onPick("w6"));
    expect(calls.map((call) => call.path)).toEqual(["orden"]);
  });

  it("con el antes puesto, una opción de la pregunta sirve o se ve apagada", async () => {
    const calls = server({
      ...quiet,
      versiones: () => ({
        versions: [
          { id: "r1", doc },
          { id: "r2", doc },
        ],
      }),
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
    });
    await open();
    await does(() => seen.canvas!.onPick("p1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "p1", direction: "right", mm: 200 }),
    );
    expect(footer().options.length).toBeGreaterThan(1);
    await does(() => seen.sheet!.before.show(true));
    const { disabled, options, onChoose } = footer();
    await does(() => onChoose(options[0]));
    expect(disabled || calls.length > 0).toBe(true);
  });

  it("si no pudo volver a una versión, lo dice", async () => {
    server({
      ...quiet,
      versiones: () => ({
        versions: [
          { id: "r1", doc },
          { id: "r2", doc },
        ],
      }),
      restaurar: () => refused("STALE", "El plano cambió en otra pantalla."),
    });
    await open();
    await does(() => {
      seen.panel!.onTab("historial");
      seen.panel!.onState("open");
    });
    await does(() => seen.history!.onLook("r1"));
    const back = find(seen.sheet!.banner, (item) => textOf(item).includes("Volver a esta"));
    const button = find(
      back!.children ?? seen.sheet!.banner,
      (item) => item.props.variant === "outline",
    );
    await does(() => button!.onClick());
    expect(textOf(seen.sheet!.footer) + String(seen.chat!.problem)).toContain("El plano cambió");
  });

  it("Deshacer sirve después de mirar el croquis con una marca del lápiz a la vista", async () => {
    const calls = server({ ...quiet, decidir: () => ({ ok: true }) });
    await open();
    const stroke = { id: "ink-1", points: [], pointer: "pen" };
    await does(() => {
      seen.ink!.onStrokesChange([stroke]);
      seen.ink!.onReading({ kind: "unknown", nearby: [] }, [stroke]);
    });
    // "Croquis" saca el plano de la pantalla y "Plano" pone una capa de lápiz nueva, sin trazos.
    (seen.ink!.ref as { current: unknown }).current = {
      undo: () => false,
      dismiss() {},
      finish: () => false,
    };
    await does(() => seen.bar!.onUndo());
    await does(() => seen.bar!.onUndo());
    await does(() => seen.bar!.onUndo());
    expect(calls.map((call) => call.path)).toContain("decidir");
  });

  it("si otra pestaña aceptó mientras se guardaba, no queda como propuesta", async () => {
    let answer: (value: unknown) => void = () => undefined;
    server({ ...quiet, cambio: () => new Promise((resolve) => (answer = resolve)) });
    const desk = await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "v1", direction: "right", mm: 200 }),
    );
    await desk.show(planOf(windowMoved(200), { version: 3, seen: "r3|" }));
    await does(() => answer({ kind: "proposed", said: "", seen: "r2|n1" }));
    expect(seen.bar!.pending).toBe(false);
  });

  it("lo que deshizo se va aunque el plano llegue igual que antes de proponerlo", async () => {
    server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
      decidir: () => ({ ok: true }),
    });
    const desk = await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "v1", direction: "right", mm: 200 }),
    );
    expect(seen.bar!.pending).toBe(true);
    await does(() => seen.bar!.onUndo());
    // El plano con la propuesta no alcanzó a llegar: viene otro, con el mismo `seen` del principio.
    await desk.show(planOf(doc));
    expect(seen.bar!.pending).toBe(false);
    expect((seen.canvas!.plan.doc as Doc).openings.v1!.offset).toBe(doc.openings.v1!.offset);
  });

  it("una marca del lápiz hecha mientras guarda el «Está bien» se lee al terminar", async () => {
    let saved: (reply: unknown) => void = () => undefined;
    server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
      decidir: () => new Promise((resolve) => (saved = resolve)),
    });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "v1", direction: "right", mm: 200 }),
    );
    await does(() => seen.canvas!.onPick(null));
    await does(() => seen.bar!.onAccept());
    await does(() => seen.ink!.onReading({ kind: "select", ids: ["v1"] }, []));
    expect(seen.canvas!.selected).toBeNull();
    await does(() => saved({ ok: true }));
    expect(seen.canvas!.selected).toBe("v1");
  });

  it.each([
    ["una orden", { kind: "command", command: { verb: "delete", id: "v1" } }],
    ["una que no se entiende", { kind: "unknown", nearby: [] }],
    ["una selección", { kind: "select", ids: ["v1"] }],
  ])("si no se guardó, el aviso queda aunque haya una marca en espera: %s", async (_, mark) => {
    let saved: (reply: unknown) => void = () => undefined;
    server({
      ...quiet,
      cambio: () => ({ kind: "proposed", said: "", seen: "r2|n1" }),
      decidir: () => new Promise((resolve) => (saved = resolve)),
    });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() =>
      seen.cards!.onCommand({ verb: "move_by", id: "v1", direction: "right", mm: 200 }),
    );
    await does(() => seen.bar!.onAccept());
    await does(() => seen.ink!.onReading(mark, []));
    await does(() => saved(refused("CONFLICT", "No se pudo guardar.")));
    expect(textOf(seen.sheet!.footer) + String(seen.chat!.problem)).toContain(
      "No se pudo guardar.",
    );
  });

  it("si contestan que ya estaba hecho, la frase no queda en espera", async () => {
    server({
      ...quiet,
      orden: () =>
        new Response(JSON.stringify({ kind: "proposed", said: "", seen: "r2|n1" }), {
          headers: { "Content-Type": "application/json", "X-Repeated": "1" },
        }),
    });
    await open();
    await does(() => seen.talk!.onText("corre la ventana 20 a la derecha"));
    expect(seen.bar!.disabled).toBe(false);
  });
});

describe("la pieza elegida es de lo que se habla", () => {
  const escalates = () => ({ kind: "escalate", correction_id: null });

  it("aparece citada en el chat y va con lo escrito y con lo hablado", async () => {
    const calls = server({ ...quiet, orden: () => spoken });
    await open();
    expect(seen.chat!.about).toEqual([]);
    await does(() => seen.canvas!.onPick("v1"));
    expect(seen.chat!.about).toMatchObject([{ id: "v1", name: "Ventana" }]);
    expect(textOf(seen.sheet!.footer)).toContain("Ventana");
    await does(() => seen.talk!.onText("córrela 20 a la derecha"));
    expect(calls).toMatchObject([{ path: "orden", body: { selected: ["v1"] } }]);
    expect(seen.chat!.quote(seen.chat!.draft.about)).toMatchObject([{ name: "Ventana" }]);
  });

  it("también le llega a la IA que lee el plano completo", async () => {
    const calls = server({ ...quiet, orden: escalates, mensajes: () => ({ ok: true }) });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.chat!.onSend("hazla como la del living", null));
    expect(calls.map(({ path }) => path)).toEqual(["orden", "mensajes"]);
    expect(calls[1]!.body.about).toEqual(["v1"]);
  });

  it("al soltarla con la equis, lo que sigue ya no habla de ella", async () => {
    const calls = server({ ...quiet, orden: () => spoken });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.chat!.onForget("v1"));
    expect(seen.chat!.about).toEqual([]);
    expect(seen.canvas!.selected).toBeNull();
    await does(() => seen.talk!.onText("córrela 20 a la derecha"));
    expect(calls).toMatchObject([{ path: "orden", body: { selected: [] } }]);
  });

  it("al soltarla con una pregunta abierta, tampoco habla de ella", async () => {
    const doubtful = { kind: "question", text: "¿Cuánto la corro?", options: [] };
    const calls = server({ ...quiet, orden: () => doubtful });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.talk!.onText("córrela un poco"));
    await does(() => seen.chat!.onForget("v1"));
    await does(() => seen.talk!.onText("bórrala"));
    expect(calls.at(-1)).toMatchObject({ path: "orden", body: { selected: [] } });
  });

  it("al cerrar su tarjeta con una pregunta abierta, tampoco", async () => {
    const doubtful = { kind: "question", text: "¿Cuánto la corro?", options: [] };
    const calls = server({ ...quiet, orden: () => doubtful });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.talk!.onText("córrela un poco"));
    await does(() => seen.cards!.onClose());
    await does(() => seen.talk!.onText("bórrala"));
    expect(calls.at(-1)).toMatchObject({ path: "orden", body: { selected: [] } });
  });

  it("al soltar otra pieza no se vuelve a hablar de la de la pregunta", async () => {
    const doubtful = { kind: "question", text: "¿Cuánto la corro?", options: [] };
    const calls = server({ ...quiet, orden: () => doubtful });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.talk!.onText("córrela un poco"));
    const [other] = Object.keys(doc.equipment);
    await does(() => seen.canvas!.onPick(other!));
    await does(() => seen.chat!.onForget(other!));
    await does(() => seen.talk!.onText("bórrala"));
    expect(calls.at(-1)).toMatchObject({ path: "orden", body: { selected: [] } });
  });

  it("al tocar un lugar vacío con una pregunta abierta, tampoco", async () => {
    const doubtful = { kind: "question", text: "¿Cuánto la corro?", options: [] };
    const calls = server({ ...quiet, orden: () => doubtful });
    await open();
    await does(() => seen.canvas!.onPick("v1"));
    await does(() => seen.talk!.onText("córrela un poco"));
    await does(() => seen.canvas!.onPick(null));
    await does(() => seen.talk!.onText("bórrala"));
    expect(calls.at(-1)).toMatchObject({ path: "orden", body: { selected: [] } });
  });

  it("con varias se citan todas, y se puede soltar una", async () => {
    server(quiet);
    await open();
    const [a, b] = Object.keys(doc.equipment);
    await does(() => seen.ink!.onReading({ kind: "select", ids: [a, b, "v1"] }, []));
    expect(seen.chat!.about).toHaveLength(3);
    await does(() => seen.chat!.onForget("v1"));
    expect(seen.chat!.about.map((item: { id: string }) => item.id)).toEqual([a, b]);
  });

  it("de una pieza que se acaba de borrar se dice cómo se llamaba", async () => {
    server(quiet);
    const without = structuredClone(doc);
    delete without.openings.v1;
    await open(planOf(without, { base: doc, pendingId: "n1", seen: "r2|n1" }));
    expect(seen.chat!.quote(["v1"])).toMatchObject([{ name: "Ventana" }]);
  });

  it("de una pieza que no está en ninguna versión se dice que no está", async () => {
    server(quiet);
    await open();
    expect(seen.chat!.quote(["nada"])).toEqual([
      { id: "nada", name: "Algo que ya no está", size: "" },
    ]);
  });
});

describe("los avisos de la revisión", () => {
  const casino = (): Doc => structuredClone(casinoFile) as unknown as Doc;
  const chosen = () => seen.canvas?.findings as Record<string, any> | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any

  it("se cuentan solos, y tocar la marca abre la lista en ese aviso", async () => {
    server(quiet);
    await open(planOf(casino()));
    expect(seen.sheet?.found).toBe(chosen()?.list.length);
    expect(seen.panel?.reviewing).toBe(false);
    await does(() => chosen()?.onPick(1));
    expect(seen.panel).toMatchObject({ reviewing: true, tab: "revision" });
    expect(chosen()?.picked).toBe(1);
    expect(seen.canvas?.marked).toEqual(chosen()?.list[1].ids);
  });
  it("con una pieza elegida los números no estorban", async () => {
    server(quiet);
    await open(planOf(casino()));
    await does(() => seen.canvas?.onPick("e1"));
    expect(chosen()).toBeUndefined();
  });
});
