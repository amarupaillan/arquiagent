import type { Command, View } from "@arquiagent/plan-contract";
import { apply, type Doc } from "@arquiagent/plan-core";
import { colourNamed } from "@arquiagent/scene-core";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ScenePlace } from "../../components/plan/scene-pane.tsx";
import { GENERIC } from "../../lib/library/kinds.ts";
import type { Product } from "../../lib/library/types.ts";
import { kitchen, SCENE_VIEW } from "../understand/fixture.ts";
import {
  does,
  find,
  mount,
  planOf,
  replied,
  routerRefresh,
  seen,
  server,
  stub,
  textOf,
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
  Sheet: stub(
    "sheet",
    (props) => (props.scene as ReactNode) ?? (props.children as (zoom: unknown) => ReactNode)({}),
  ),
}));
vi.mock("../../components/plan/plan-canvas.tsx", () => ({
  PlanCanvas: stub("canvas", () => null),
}));
vi.mock("../../components/library/library-panel.tsx", () => ({ LibraryPanel: stub("shelf") }));
vi.mock("../../components/plan/piece-cards.tsx", () => ({ PieceCards: () => null }));

const doc = (): Doc => kitchen() as unknown as Doc;
const TILE = { w: 200, h: 200 };
const hex = (name: string): string => colourNamed(name)!.hex;
const FLOOR = Object.keys(kitchen().spaces)[0]!;

let place: ScenePlace;
let touched: object | null = null;
let products: Product[] = [];
let revealed = 0;
const scene = (given: ScenePlace): ReactNode => {
  place = given;
  given.handle.current = {
    pointAt: () => null,
    products: () => products,
    reveal: () => (revealed += 1),
    view: () => ({ ...SCENE_VIEW, ...(touched ? { hit: touched } : {}) }) as View,
  };
  return null;
};

/** Una mesa con un servidor que guarda lo propuesto y lo aceptado, como el de verdad. */
async function desk(
  start: Doc = doc(),
  terminacion: () => unknown = () => ({ kind: "unavailable" }),
  parts?: (said: string) => object,
) {
  let base = start;
  let pending: { doc: Doc; said: string; command: Command } | null = null;
  let turn = 0;
  const messages = [replied("a0", "croquis")];
  const calls = server({
    estado: () => ({ marker: "k0", job: null }),
    versiones: () => ({ versions: [] }),
    terminacion,
    orden: ({ said }) =>
      pending && /^ok/i.test(said as string)
        ? { kind: "control", action: "accept", correction_id: null }
        : (parts?.(said as string) ?? {
            kind: "escalate",
            reason: "ai_unavailable",
            correction_id: null,
          }),
    cambio: ({ command, said }) => {
      if (pending) base = pending.doc;
      const applied = apply(base, (command as Extract<Command, { verb: "raw" }>).ops);
      if (!applied.ok) throw new Error(applied.error.message);
      turn += 1;
      pending = { doc: applied.value, said: said as string, command: command as Command };
      return { kind: "proposed", said: "", seen: `r${turn}|n${turn}` };
    },
    decidir: () => {
      if (pending) base = pending.doc;
      pending = null;
      return { seen: `r${turn}|` };
    },
  });
  const mounted = await mount(planOf(base), scene);
  /** Llega la página nueva del servidor. */
  const arrive = async (): Promise<void> => {
    const known = messages.at(-1)?.reply?.id;
    if (pending && known !== `n${turn}`) {
      const message = replied(`n${turn}`, pending.said);
      message.reply!.details.order = {
        commands: [pending.command],
        view: SCENE_VIEW,
        source: "button",
      } as never;
      message.reply!.understood = place.proposal ? "Terminación propuesta." : "";
      messages.push(message);
    }
    await mounted.show(
      planOf(pending?.doc ?? base, {
        base,
        pendingId: pending ? `n${turn}` : null,
        seen: turn === 0 ? "r2|" : `r${turn}|${pending ? `n${turn}` : ""}`,
        messages: [...messages],
      }),
    );
  };
  await does(() => seen.header!.onSpace("maqueta"));
  const say = async (said: string): Promise<void> => {
    await does(() => seen.talk!.onText(said));
    await arrive();
  };
  return { say, arrive, calls, close: mounted.close, saved: () => base };
}

let opened: Awaited<ReturnType<typeof desk>> | null = null;
const open = async (...args: Parameters<typeof desk>) => (opened = await desk(...args));
afterEach(async () => {
  await opened?.close();
  opened = null;
  touched = null;
  products = [];
  revealed = 0;
  vi.unstubAllGlobals();
});

type Aside = { said: string; answer: string; options: Array<{ label: string }> };
const last = (): Aside => (seen.chat!.asides as Aside[]).at(-1)!;
const strip = (): string => textOf(seen.sheet!.footer);
const finishes = (): Record<string, unknown> | undefined =>
  (place.proposal ?? place.plan).finishes as Record<string, unknown> | undefined;

describe("la conversación del 22 de diciembre, en la maqueta", () => {
  it("cada frase hace lo que se quiso decir, y nunca queda sin respuesta", async () => {
    touched = { entity_id: FLOOR, point: { x: 1500, y: 1500, z: 0 } };
    const { say, calls, saved } = await open();

    await say("Gris claro, pero con palmetas de 20x20");
    expect(finishes()).toEqual({
      [`${FLOOR}:floor`]: { material: "porcelanato", color: hex("gris claro"), tile: TILE },
    });

    await say("No aparece");
    expect(revealed).toBe(1);
    expect(last().answer).toContain("propuesto");
    expect(last().answer).not.toContain("No le entendí");

    await say("Puedes poner un pavimento porcelanato gris oscuro con palmeta 20x20.");
    expect(finishes()?.[`${FLOOR}:floor`]).toEqual({
      material: "porcelanato",
      color: hex("gris oscuro"),
      tile: TILE,
    });

    // Ya era 20 × 20: se dice, en vez de preguntar "¿Cuál de estas?".
    await say("No, que sea el formato 20x20");
    expect(last().answer).toContain("Ya está así");

    await say("Ok");
    expect(calls.at(-1)?.path).toBe("decidir");
    expect(saved().finishes?.[`${FLOOR}:floor`]).toMatchObject({ tile: TILE });
    expect(calls.filter(({ path }) => path === "terminacion")).toEqual([]);

    // Sin nada pendiente, otro "Ok" tampoco es un error.
    await say("Ok");
    expect(last().answer).toContain("está todo guardado");
  });

  it("«No, que sea el formato 20x20» cambia el tamaño de lo último y conserva lo demás", async () => {
    const { say } = await open();
    await say("piso de porcelanato gris oscuro");
    expect(finishes()?.["*:floor"]).toEqual({ material: "porcelanato", color: hex("gris oscuro") });
    await say("No, que sea el formato 20x20");
    expect(finishes()?.["*:floor"]).toEqual({
      material: "porcelanato",
      color: hex("gris oscuro"),
      tile: TILE,
    });
  });
});

describe("preguntar", () => {
  it("las opciones se ven en la franja y en el chat, y «Ok» las vuelve a mostrar", async () => {
    const { say, calls } = await open();
    await say("Gris claro, pero con palmetas de 20x20");
    expect(last().options.map(({ label }) => label)).toEqual(["En el piso", "En los muros"]);
    expect(seen.chat!.open).not.toBeNull();
    expect(
      find(seen.sheet!.footer, ({ props }) => Array.isArray(props.options))?.options,
    ).toHaveLength(2);

    await say("Ok");
    expect(last().answer).toContain("¿Cuál prefiere?");
    expect(last().options).toHaveLength(2);
    expect(calls).toEqual([]);

    await does(() => seen.chat!.onChoose(0));
    expect(finishes()?.["*:floor"]).toMatchObject({ material: "porcelanato", tile: TILE });
  });

  it("se contesta también con palabras", async () => {
    const { say } = await open();
    await say("palmetas de 20x20 gris claro");
    await say("la primera");
    expect(finishes()?.["*:floor"]).toMatchObject({ tile: TILE });
  });
});

describe("lo que las reglas no entienden completo", () => {
  it("pasa a la IA con la conversación, y se propone lo que ella lee", async () => {
    const finish = { material: "porcelanato-pulido", tile: TILE };
    const { say, calls } = await open(doc(), () => ({
      kind: "ops",
      ops: [{ op: "finish.set", target: "*:floor", finish }],
      said: "",
    }));
    await say("piso de porcelanato gris oscuro");
    await say("piso de porcelanato 20x20 tipo mantequilla");
    const asked = calls.find(({ path }) => path === "terminacion")!.body;
    expect(asked).toMatchObject({ last: ["*:floor"] });
    expect(asked.turns.at(-1).said).toBe("piso de porcelanato gris oscuro");
    expect(finishes()?.["*:floor"]).toEqual(finish);
  });

  it("sin IA dice qué no entendió y ofrece lo demás: nunca lo pone en silencio", async () => {
    const { say } = await open();
    await say("piso de porcelanato 20x20 tipo mantequilla");
    expect(place.proposal).toBeNull();
    expect(last().answer).toContain("«mantequilla»");
    expect(last().options).toHaveLength(1);
    await say("Ok");
    expect(finishes()?.["*:floor"]).toMatchObject({ material: "porcelanato", tile: TILE });
  });

  it("si no se pudo poner, lo dice en la franja", async () => {
    const { say, calls } = await open(doc(), () => {
      throw new Error("caída");
    });
    await say("piso de porcelanato 20x20 tipo mantequilla").catch(() => undefined);
    // Un segundo después lo pide de nuevo sola. Sin esperarla, ese pedido cae en otra prueba.
    const asked = () => calls.filter(({ path }) => path === "terminacion");
    await vi.waitFor(() => expect(asked()).toHaveLength(2), 10_000);
    await does(() => undefined);
    expect(place.proposal).toBeNull();
    expect(strip() + String(seen.chat!.problem)).toContain("No hay conexión");
  });
});

describe("lo que encontró la revisión independiente", () => {
  const zones = () => Object.values((place.proposal ?? place.plan).zones ?? {});

  it("después de una zona, «no, azul» y «saque la zona» son sobre ella", async () => {
    const { say } = await open();
    await say("epóxico rojo alrededor del mesón");
    expect(zones()).toHaveLength(1);
    await say("no, azul");
    expect(zones()).toMatchObject([{ finish: { material: "epoxico", color: hex("azul") } }]);
    expect(finishes()?.["*:floor"]).toBeUndefined();
    await say("saque la zona");
    expect(zones()).toEqual([]);
  });

  it("«Gracias» no aprueba, y una orden que empieza por «no» se hace", async () => {
    const { say, calls } = await open();
    await say("piso de porcelanato gris oscuro");
    await say("Gracias");
    expect(calls.some(({ path }) => path === "decidir")).toBe(false);
    expect(last().answer).toContain("Está propuesto");
    await say("no cambia el piso, ponga cerámica roja en el piso");
    expect(revealed).toBe(0);
  });

  it("preguntar de qué es el piso no lo cambia", async () => {
    const { say } = await open();
    await say("¿el piso es de porcelanato?");
    expect(place.proposal).toBeNull();
  });
});

describe("equipos de marca", () => {
  const branded = (): Doc => {
    const plan = doc();
    plan.equipment.e2 = {
      ...plan.equipment.e2!,
      catalog_id: "11111111-1111-4111-8111-111111111111",
    };
    return plan;
  };
  const product = (): Product => ({
    ...GENERIC[0]!,
    id: "11111111-1111-4111-8111-111111111111",
    tag: "certified",
    brand: "Rational",
    generic: false,
    model3d: { url: "/x", format: "glb", ready: true, bounds: null },
  });

  it("no cambia el material: lo dice y ofrece otro modelo o una copia propia", async () => {
    products = [product()];
    const { say, calls } = await open(branded());
    await say("el mesón de cobre");
    expect(calls).toEqual([]);
    expect(place.proposal).toBeNull();
    expect(last().answer).toBe("«mesón» es un producto de marca y no se modifica.");
    expect(strip()).toContain("no se modifica");
    expect(last().options.map(({ label }) => label)).toEqual([
      "Elegir otro modelo",
      "Hacer una copia propia editable",
    ]);

    await does(() => seen.chat!.onChoose(1));
    const copy = place.proposal!.equipment.e2!;
    expect(copy.catalog_id).toBeUndefined();
    expect(copy.provisional).toBe(true);
    expect(copy.position).toEqual(kitchen().equipment.e2!.position);
    expect(finishes()).toEqual({ e2: { material: "cobre" } });
  });

  it("un archivo 3D de uso libre cambia entero, y si se pide una parte lo pregunta", async () => {
    const source = { site: "polyhaven.com", url: "https://polyhaven.com/a/x" };
    products = [{ ...product(), tag: "file", brand: null, source }];
    const { say } = await open(branded());
    await say("la cubierta del mesón de cobre");
    expect(place.proposal).toBeNull();
    expect(last().answer).toContain("de una sola pieza");
    await say("Ok");
    expect(finishes()).toEqual({ e2: { material: "cobre" } });
  });

  it("el piso y los muros de ese recinto se cambian igual", async () => {
    products = [product()];
    const { say } = await open(branded());
    await say("piso epóxico gris");
    expect(finishes()?.["*:floor"]).toMatchObject({ material: "epoxico" });
  });
});

describe("terminaciones y partes, en la misma conversación", () => {
  const unavailable = () => ({ kind: "unavailable" });
  const which = {
    kind: "question",
    text: "¿Qué repisa?",
    options: [
      { label: "La de abajo", command: { verb: "raw", ops: [] } },
      {
        label: "El mesón",
        command: {
          verb: "raw",
          ops: [{ op: "finish.set", target: "e2", finish: { material: "cobre" } }],
        },
      },
    ],
    correction_id: null,
  };

  it("un material claro se pone al tiro; cómo está armada la pieza lo lee la IA", async () => {
    const { say, calls } = await open(doc(), unavailable, () => which);
    await say("el mesón de cobre");
    expect(finishes()).toEqual({ e2: { material: "cobre" } });
    expect(calls.filter(({ path }) => path === "orden")).toEqual([]);

    await say("la repisa del mesón que sea rejilla");
    expect(calls.at(-1)).toMatchObject({
      path: "orden",
      body: { said: "la repisa del mesón que sea rejilla", recent: [{ ids: [] }] },
    });
  });

  it("lo que pregunta la IA de las partes se elige también en la conversación", async () => {
    const { say } = await open(doc(), unavailable, () => which);
    await say("la repisa del mesón que sea rejilla");
    expect(last().answer).toBe("¿Qué repisa?");
    expect(last().options.map(({ label }) => label)).toEqual(["La de abajo", "El mesón"]);
    await does(() => seen.chat!.onChoose(1));
    expect(finishes()).toEqual({ e2: { material: "cobre" } });
  });
});
