import type { Doc } from "@arquiagent/plan-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { kitchen } from "../understand/fixture.ts";
import {
  does,
  find,
  mount,
  planOf,
  refused,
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
  ActionBar: stub("bar", (props) => props.talk),
}));
vi.mock("../../components/plan/voice/talk-button.tsx", () => ({ TalkButton: stub("talk") }));
vi.mock("../../components/plan/left-bar/left-bar.tsx", () => ({ LeftBar: () => null }));
vi.mock("../../components/plan/chat-panel.tsx", () => ({
  ChatPanel: stub("chat"),
  Progress: () => null,
}));
vi.mock("../../components/plan/side-panel.tsx", () => ({ SidePanel: stub("panel") }));
vi.mock("../../components/plan/history.tsx", () => ({ History: () => null }));
vi.mock("../../components/plan/properties.tsx", () => ({ Properties: () => null }));
vi.mock("../../components/plan/ink/ink-layer.tsx", () => ({ InkLayer: () => null }));
vi.mock("../../components/plan/sheet.tsx", () => ({ Sheet: stub("sheet", () => null) }));

vi.mock("../../components/library/library-panel.tsx", () => ({ LibraryPanel: () => null }));
vi.mock("../../components/plan/all-in-one/sketch-pane.tsx", () => ({ SketchPane: () => null }));

const doc = kitchen() as unknown as Doc;
const quiet = { estado: () => ({ marker: "k0", job: null }), versiones: () => ({ versions: [] }) };
let close: (() => Promise<void>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
  vi.unstubAllGlobals();
});
const open = async (plan = planOf(doc)) => {
  const desk = await mount(plan);
  close = desk.close;
  return desk;
};
const meta = (): string => (seen.header!.meta as string[]).join(" · ");

describe("aceptar", () => {
  const moved = structuredClone(doc);
  moved.equipment.e2!.position.x += 200;
  const proposal = () => planOf(moved, { base: doc, pendingId: "n1", seen: "r2|n1" });

  it("no dice que quedó guardado hasta que el servidor lo confirma", async () => {
    let answer = (_reply: unknown): void => undefined;
    server({ ...quiet, decidir: () => new Promise((resolve) => (answer = resolve)) });
    const desk = await open(proposal());
    expect(meta()).toContain("Propuesta");
    await does(() => seen.bar!.onAccept());
    expect(meta()).toContain("Guardando…");
    expect(meta()).not.toContain("Borrador");
    await does(() => answer({ ok: true }));
    await desk.show(planOf(moved, { version: 3, seen: "r3|" }));
    expect(meta()).toContain("Borrador");
  });

  it("si no se guardó, vuelve a ser una propuesta y lo dice", async () => {
    server({ ...quiet, decidir: () => refused("NOPE", "No se pudo guardar.") });
    await open(proposal());
    await does(() => seen.bar!.onAccept());
    expect(meta()).toContain("Propuesta");
    expect(textOf(seen.sheet!.footer) + String(seen.chat!.problem)).toContain("No se pudo guardar");
  });

  it("recargar mientras se guarda pregunta antes, y después ya no", async () => {
    let answer = (_reply: unknown): void => undefined;
    server({ ...quiet, decidir: () => new Promise((resolve) => (answer = resolve)) });
    const leaving = (calls: unknown[][]) => calls.filter(([name]) => name === "beforeunload");
    const desk = await open(proposal());
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    expect(leaving(added.mock.calls)).toEqual([]);
    await does(() => seen.bar!.onAccept());
    expect(leaving(added.mock.calls)).toHaveLength(1);
    await does(() => answer({ ok: true }));
    await desk.show(planOf(moved, { version: 3, seen: "r3|" }));
    expect(leaving(removed.mock.calls)).toHaveLength(1);
  });
});

describe("una pregunta sale en un solo lugar", () => {
  const asks = () => ({
    kind: "question",
    text: "¿Hacia dónde?",
    options: [
      { label: "A la derecha", command: { verb: "move_by", id: "e2", direction: "right", mm: 50 } },
      {
        label: "A la izquierda",
        command: { verb: "move_by", id: "e2", direction: "left", mm: 50 },
      },
    ],
  });
  const onPlan = () =>
    find(seen.sheet!.footer, ({ props }) => Array.isArray(props.options))?.text ?? null;
  const ask = async () => {
    server({ ...quiet, orden: asks });
    await open();
    await does(() => seen.talk!.onText("corre el mesón"));
  };

  it("con el Asistente a la vista, solo ahí", async () => {
    await ask();
    expect(seen.chat!.open).not.toBeNull();
    expect(onPlan()).toBeNull();
    await does(() => seen.chat!.onDismiss());
    expect(seen.chat!.open).toBeNull();
  });

  it("con el panel recogido o en otra pestaña, solo sobre el plano", async () => {
    await ask();
    await does(() => seen.panel!.onState("closed"));
    expect(onPlan()).toBe("¿Hacia dónde?");
    await does(() => seen.panel!.onState("open"));
    expect(onPlan()).toBeNull();
    await does(() => seen.panel!.onTab("propiedades"));
    expect(onPlan()).toBe("¿Hacia dónde?");
  });
});
