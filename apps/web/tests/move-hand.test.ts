import { type Doc, gapsOf, holdOf } from "@arquiagent/plan-core";
import { describe, expect, it, vi } from "vitest";

import { along, atGap, carriedTo, mayTake, turned } from "../components/plan/move/hand";
import { track, watchPen } from "../components/plan/move/track";
import { kitchen } from "./stub-resolve";

describe("llevar una pieza con la mano", () => {
  const doc: Doc = kitchen();

  it("la orden parte del centro y lleva el giro que tenía", () => {
    const hold = holdOf(doc, "e1")!;
    expect(carriedTo(hold, { x: 100.004, y: -50 }, true)).toEqual({
      verb: "move_to",
      id: "e1",
      at: { x: 1400, y: 300 },
      rotation: 0,
    });
    expect(carriedTo(hold, { x: 0, y: 0 }, false)).toMatchObject({ magnet: false });
    expect(carriedTo(holdOf(doc, "w1")!, { x: 0, y: 0 }, true)).not.toHaveProperty("rotation");
  });

  it("a mano se corre en milímetros enteros; lo que ya traía no se redondea", () => {
    const hold = { ...holdOf(doc, "e1")!, at: { x: 10.25, y: 20 } };
    expect(carriedTo(hold, { x: 100.37, y: -0.4 }, false)).toMatchObject({
      at: { x: 110.25, y: 20 },
    });
  });

  it("una flecha solo corre por su eje", () => {
    expect(along({ x: 120, y: 80 }, { x: -1, y: 0 })).toEqual({ x: 120, y: 0 });
  });

  it("gira con el reloj, de a 15 con imán y de a 1 sin él, por el lado corto", () => {
    const at = (deg: number) => ({
      x: 500 + 300 * Math.cos((deg * Math.PI) / 180),
      y: 500 + 300 * Math.sin((deg * Math.PI) / 180),
    });
    const center = { x: 500, y: 500 };
    expect(turned(center, at(0), at(47), true)).toBe(45);
    expect(turned(center, at(0), at(47), false)).toBe(47);
    expect(turned(center, at(170), at(-160), true)).toBe(30);
    expect(turned(center, at(10), at(12), true)).toBe(0);
  });

  it("escribir la distancia deja esa, exacta", () => {
    const gap = gapsOf(doc, "e2").find(({ dir }) => dir.x === 1)!;
    const command = atGap(doc, "e2", gap, 120)!;
    expect(command).toMatchObject({
      at: { x: 4000 + gap.mm - 120, y: 400 },
      magnet: false,
    });
  });

  it("el dedo solo toma lo elegido; lápiz y mouse, cualquier equipo; un muro, solo elegido", () => {
    const may = (id: string, pointer: string, selected: string | null = null): boolean =>
      mayTake(doc, id, { selected, pointer });
    expect(may("e1", "touch")).toBe(false);
    expect(may("e1", "touch", "e1")).toBe(true);
    expect(may("e1", "pen")).toBe(true);
    expect(may("e1", "mouse", "e2")).toBe(true);
    expect(may("w1", "pen")).toBe(false);
    expect(may("w1", "touch", "w1")).toBe(true);
    expect(may("p1", "mouse")).toBe(false);
    expect(may("no-esta", "pen", "no-esta")).toBe(false);
  });
});

describe("seguir al dedo", () => {
  const event = (name: string, id: number, x = 0, type = "touch") =>
    Object.assign(new Event(name, { cancelable: true, bubbles: true }), {
      pointerId: id,
      pointerType: type,
      clientX: x,
      clientY: 0,
    });
  const follow = (type: string) => {
    const view = new EventTarget();
    const hooks = {
      onStart: vi.fn(),
      onMove: vi.fn(),
      onDrop: vi.fn(),
      onCancel: vi.fn(),
      onTap: vi.fn(),
      onEnd: vi.fn(),
    };
    track({ pointerId: 1, pointerType: type, clientX: 0, clientY: 0 }, hooks, view);
    return { hooks, send: (e: Event) => view.dispatchEvent(e) };
  };

  it("un temblor es un toque; correr y levantar, soltar", () => {
    const tap = follow("touch");
    tap.send(event("pointermove", 1, 4));
    tap.send(event("pointerup", 1, 4));
    expect(tap.hooks.onTap).toHaveBeenCalledOnce();
    expect(tap.hooks.onStart).not.toHaveBeenCalled();
    const drag = follow("touch");
    drag.send(event("pointermove", 1, 30));
    drag.send(event("pointermove", 2, 90));
    drag.send(event("pointerup", 1, 30));
    drag.send(event("pointermove", 1, 60));
    expect(drag.hooks.onMove.mock.calls).toEqual([[{ x: 30, y: 0 }]]);
    expect(drag.hooks.onDrop).toHaveBeenCalledOnce();
  });

  it("un segundo dedo cancela; con el lápiz es la mano apoyada y no llega a nada", () => {
    const finger = follow("touch");
    finger.send(event("pointermove", 1, 30));
    const second = event("pointerdown", 2, 200);
    const stopped = vi.spyOn(second, "stopPropagation");
    finger.send(second);
    expect(stopped).toHaveBeenCalled();
    finger.send(event("pointerup", 1, 30));
    expect(finger.hooks.onCancel).toHaveBeenCalledOnce();
    expect(finger.hooks.onDrop).not.toHaveBeenCalled();
    const pen = follow("pen");
    pen.send(event("pointermove", 1, 30, "pen"));
    pen.send(event("pointerdown", 2, 200));
    const palm = event("touchmove", 2, 210);
    pen.send(palm);
    expect(palm.defaultPrevented).toBe(true);
    pen.send(event("pointerup", 1, 30, "pen"));
    expect(pen.hooks.onDrop).toHaveBeenCalledOnce();
    expect(pen.hooks.onCancel).not.toHaveBeenCalled();
  });

  it("siempre avisa que terminó, aunque se corte antes de correr", () => {
    const cut = [event("pointerdown", 2, 200), event("pointercancel", 1), event("pointerup", 1)];
    for (const last of cut) {
      const { hooks, send } = follow("touch");
      send(last);
      expect(hooks.onEnd).toHaveBeenCalledOnce();
      expect(hooks.onCancel).not.toHaveBeenCalled();
    }
  });

  it("el lápiz le quita la manilla a la mano apoyada, y llega a lo que toca", () => {
    const { hooks, send } = follow("touch");
    const pen = event("pointerdown", 2, 200, "pen");
    const stopped = vi.spyOn(pen, "stopPropagation");
    send(pen);
    expect(hooks.onEnd).toHaveBeenCalledOnce();
    expect(stopped).not.toHaveBeenCalled();
  });

  it("con el lápiz abajo, y un momento después, un dedo es la mano apoyada", () => {
    const view = new EventTarget();
    const palm = watchPen(view);
    const at = (pointerType: string, timeStamp: number) => ({ pointerType, timeStamp });
    const pen = (name: string, time: number) => {
      const sent = event(name, 1, 0, "pen");
      Object.defineProperty(sent, "timeStamp", { value: time });
      view.dispatchEvent(sent);
    };
    expect(palm.isPalm(at("touch", 0))).toBe(false);
    pen("pointerdown", 100);
    expect(palm.isPalm(at("touch", 5000))).toBe(true);
    expect(palm.isPalm(at("pen", 5000))).toBe(false);
    pen("pointerup", 6000);
    expect(palm.isPalm(at("touch", 6200))).toBe(true);
    expect(palm.isPalm(at("touch", 6600))).toBe(false);
    palm.stop();
  });

  it("si el sistema se lleva el dedo, no se suelta nada", () => {
    const { hooks, send } = follow("touch");
    send(event("pointermove", 1, 30));
    send(event("pointercancel", 1, 30));
    expect(hooks.onCancel).toHaveBeenCalledOnce();
    expect(hooks.onDrop).not.toHaveBeenCalled();
  });
});
