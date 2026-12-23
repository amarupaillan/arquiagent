"use client";

import { type PointerEvent, useEffect, useRef } from "react";

import type { Box, Point } from "../geometry";
import { ArrowIcon, TurnIcon } from "../icons";
import { lassoOf } from "../../../lib/ink/lasso";
import { along, gapText, turned } from "./hand";
import { HANDLE_PX, layoutOf, type Project } from "./layout";
import { track, watchPen } from "./track";
import type { Carry } from "./use-carry";
import type { Mover } from "./use-mover";

/** Cuánto se corre en la planta un lugar de la pieza cuando la mano va de un punto a otro. */
export type Slide = (at: Point & { z: number }, from: Point, to: Point) => Point | null;

interface MoveLayerProps {
  mover: Mover;
  carry: Carry;
  project: Project;
  slide: Slide;
  /** Lo que ocupa en la pantalla una pieza que se ve con su alto: las manillas van por fuera. */
  boxOf?: ((id: string) => Box | null) | undefined;
  /** Figura de lo elegido en la pantalla, para tomarla directo. Sin ella, la toma otro (la maqueta). */
  body?: readonly (readonly Point[])[] | undefined;
  /** Un toque sobre la pieza, sin correrla. */
  onTap?: ((at: Point) => void) | undefined;
  /**
   * El lápiz partió de aquí y dio una vuelta completa: no arrastró la pieza, rodeó algo. En px de la
   * capa. La pieza vuelve a su lugar.
   */
  onLasso?: ((loop: readonly Point[]) => void) | undefined;
  /** Lo que va quedando, dibujado encima. */
  shapes?: readonly (readonly Point[])[] | undefined;
  /** Se está usando una manilla: lo de abajo no se mueve con el resto de la mano. */
  onUse?: ((on: boolean) => void) | undefined;
}

const text = (shape: readonly Point[]): string =>
  shape.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

/**
 * Lo que rodea a la pieza elegida: flechas para correrla en un solo sentido, una manilla para girarla y
 * la distancia a lo que tiene a cada lado. Igual en el plano y en la maqueta. Todo lo que se hace aquí
 * también se puede hacer con los botones de la tarjeta, que es por donde pasa el teclado.
 */
export function MoveLayer(props: MoveLayerProps) {
  const { mover, carry, project, slide } = props;
  const root = useRef<HTMLDivElement>(null);
  const pen = useRef<ReturnType<typeof watchPen> | null>(null);
  useEffect(() => {
    const watching = watchPen();
    pen.current = watching;
    return watching.stop;
  }, []);
  const { live } = carry;
  const hold = live?.hold ?? mover.hold;
  if (!hold) return null;
  const { arrows, knob, rulers, center } = layoutOf(
    hold,
    live?.gaps ?? mover.gaps,
    project,
    props.boxOf?.(hold.id) ?? null,
  );

  const press = (
    event: PointerEvent<Element>,
    follow: (from: Point, to: Point) => void,
    onTap?: (at: Point) => void,
  ): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const box = root.current?.getBoundingClientRect();
    if (!box) return;
    event.preventDefault();
    event.stopPropagation();
    if (pen.current?.isPalm(event.nativeEvent)) return;
    const place = (x: number, y: number): Point => ({ x: x - box.left, y: y - box.top });
    const from = place(event.clientX, event.clientY);
    let taken = false;
    const { onLasso } = props;
    const path = [from];
    props.onUse?.(true);
    track(event.nativeEvent, {
      onStart: () => {
        taken = carry.take(hold.id);
      },
      onMove: (at) => {
        const to = place(at.x, at.y);
        path.push(to);
        if (taken) follow(from, to);
      },
      onDrop: () => {
        const loop = onLasso && event.pointerType === "pen" ? lassoOf(path, true) : null;
        if (loop) {
          if (taken) carry.cancel();
          onLasso?.(loop);
        } else if (taken) carry.drop();
      },
      onCancel: () => {
        if (taken) carry.cancel();
      },
      onTap: () => onTap?.(from),
      onEnd: () => props.onUse?.(false),
    });
  };
  const push =
    (grip: Point, dir?: Point) =>
    (from: Point, to: Point): void => {
      const by = slide({ ...grip, z: hold.z }, from, to);
      if (by) carry.to(dir ? along(by, dir) : by);
    };
  const spin =
    (grip: Point) =>
    (from: Point, to: Point): void => {
      const by = slide({ ...grip, z: hold.z }, from, to);
      if (!by) return;
      carry.turn(turned(hold.at, grip, { x: grip.x + by.x, y: grip.y + by.y }, mover.magnet));
    };

  const wrong = live?.problem != null;
  const colour = wrong ? "var(--redline)" : "var(--pencil)";
  return (
    <div
      ref={root}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none"
    >
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        {props.shapes?.map((shape, index) => (
          <polygon
            key={index}
            points={text(shape)}
            fill={colour}
            fillOpacity={0.18}
            stroke={colour}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        ))}
        {rulers.map(({ gap, a, b }) => (
          <g key={`${gap.dir.x} ${gap.dir.y}`} stroke="var(--gauge)" strokeWidth={1.2}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeDasharray="4 3" />
            <circle cx={b.x} cy={b.y} r={3} fill="var(--gauge)" stroke="none" />
          </g>
        ))}
        {props.body?.map((shape, index) => (
          <polygon
            key={index}
            points={text(shape)}
            fill="transparent"
            stroke="transparent"
            strokeWidth={24}
            className="pointer-events-auto cursor-move touch-none"
            onPointerDown={(event) => press(event, push(hold.at), props.onTap)}
          />
        ))}
      </svg>
      {rulers.map(({ gap, label }) => (
        <button
          key={`${gap.dir.x} ${gap.dir.y}`}
          type="button"
          aria-label={`Distancia: ${gapText(gap)}. Cambiar`}
          // Cerca del borde se corre hacia adentro: el número se lee entero.
          style={{ left: `clamp(2rem, ${label.x}px, calc(100% - 2rem))`, top: label.y }}
          onClick={() => mover.onGap(gap)}
          className={`absolute flex h-11 -translate-x-1/2 -translate-y-1/2 items-center ${live ? "" : "pointer-events-auto"}`}
        >
          <span className="rounded-[5px] bg-[var(--gauge)] px-1.5 text-sm leading-[1.35rem] font-medium whitespace-nowrap text-white tabular-nums">
            {gapText(gap)}
          </span>
        </button>
      ))}
      <div aria-hidden="true">
        {arrows.map(({ dir, grip, at, turn }, index) => (
          <Handle key={index} at={at} onPress={(event) => press(event, push(grip, dir))}>
            <ArrowIcon turn={turn} />
          </Handle>
        ))}
        {knob ? (
          <Handle at={knob.at} onPress={(event) => press(event, spin(knob.grip))}>
            <TurnIcon />
          </Handle>
        ) : null}
      </div>
      {live && center ? (
        <p
          role="status"
          style={{ left: center.x, top: center.y }}
          className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-[5px] px-2 text-sm leading-6 font-medium whitespace-nowrap text-white ${wrong ? "bg-redline" : "bg-pencil"} ${wrong || turning(live, mover) ? "" : "hidden"}`}
        >
          {wrong ? "Ahí no cabe" : `${Math.round(live.hold.rotation ?? 0)}°`}
        </p>
      ) : null}
    </div>
  );
}

/** Al girar se dice en cuántos grados va. */
const turning = (live: NonNullable<Carry["live"]>, mover: Mover): boolean =>
  live.hold.rotation !== undefined &&
  mover.hold?.id === live.id &&
  mover.hold.rotation !== live.hold.rotation;

function Handle({
  at,
  onPress,
  children,
}: {
  at: Point;
  onPress: (event: PointerEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}) {
  return (
    <div
      onPointerDown={onPress}
      style={{ left: at.x, top: at.y, width: HANDLE_PX, height: HANDLE_PX }}
      className="pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
    >
      <span className="border-pencil text-pencil flex size-8 items-center justify-center rounded-full border-[1.7px] bg-white [&_svg]:size-4!">
        {children}
      </span>
    </div>
  );
}
