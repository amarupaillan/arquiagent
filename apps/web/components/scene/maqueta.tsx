"use client";

import type { Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import { type Phase, type SceneDoc, sceneOf, type SolidWarning } from "@arquiagent/scene-core";
import {
  createViewer,
  type Enclosed,
  type Models,
  type ScreenBox,
  type Viewer,
} from "@arquiagent/scene-view";
import { type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

import { MoveLayer } from "../plan/move/move-layer";
import { useCarry } from "../plan/move/use-carry";
import { layeredDoc } from "../plan/left-bar/layers";
import type { Live, Mover } from "../plan/move/use-mover";
import { lassoOf } from "../../lib/ink/lasso";
import { Button } from "../ui/button";

/** Lo que la pantalla le puede pedir a la maqueta. */
export interface MaquetaHandle {
  /** Desde dónde está mirando la persona, para resolver "a la derecha". */
  view: () => View | null;
  home: () => void;
  enter: (spaceId?: string) => void;
  showCeiling: (on: boolean) => void;
  /** Dónde se ve una pieza, en píxeles de la maqueta, o null si queda fuera de la vista. */
  boxOf: (id: string) => ScreenBox | null;
  /** El punto del piso que se ve ahí, en mm del plano. null: fuera de la maqueta o sobre el horizonte. */
  pointAt: (clientX: number, clientY: number) => { x: number; y: number } | null;
}

interface Props {
  plan: PlanDoc;
  /** Las terminaciones, si no son las del plano: una foto de antes las trae aparte. */
  scene?: SceneDoc | undefined;
  /** Los 3D de la librería, por producto. */
  models?: Models | null | undefined;
  phase?: Phase | undefined;
  selectedId: string | null;
  /** Lo elegido, cuando son varias. */
  marked?: readonly string[] | undefined;
  /** El mouse también dibuja, y nada se arrastra. El lápiz dibuja siempre. */
  drawing?: boolean | undefined;
  /** Rodeó algo. Sin ids: ahí no había nada, o no cerró la vuelta. */
  onLasso?: ((found: Enclosed) => void) | undefined;
  onSelect: (id: string | null, hit?: Hit) => void;
  /** El plano como quedaría. Se ve en azul, encima, hasta que se acepta. */
  proposal?: PlanDoc | null | undefined;
  /** Para tomar las piezas con la mano. null: solo se miran. */
  mover?: Mover | null | undefined;
  /** Piezas escondidas: tampoco aparecen mientras se arrastra otra. */
  gone?: ReadonlySet<string> | undefined;
  /** Lo que ocuparía en el piso algo que ahí no cabe, mm. Se marca en rojo. */
  misfit?: readonly { x: number; y: number }[] | null | undefined;
  /** Lo que la maqueta tuvo que suponer o no pudo dibujar, en palabras, cada vez que se dibuja. */
  onWarnings?: ((warnings: readonly SolidWarning[]) => void) | undefined;
  /** Se muestra o se esconde el techo, también solo al entrar y al salir. */
  onCeiling?: ((shown: boolean) => void) | undefined;
  ref?: Ref<MaquetaHandle>;
}

const ALL_SEEN: ReadonlySet<string> = new Set();
/** Muestra encima cómo quedaría, con sus terminaciones, o lo saca. */
const offer = (viewer: Viewer, proposal: PlanDoc | null | undefined): void => {
  if (proposal) viewer.propose(proposal, sceneOf(proposal));
  else viewer.propose(undefined);
};
const NONE: readonly string[] = [];

/** El plano, levantado. Se crea una vez y después solo recibe cambios. */
export function Maqueta({
  plan,
  scene,
  models,
  phase = "design",
  selectedId,
  marked = NONE,
  drawing = false,
  onLasso,
  onSelect,
  proposal,
  mover = null,
  misfit,
  gone = ALL_SEEN,
  onWarnings,
  onCeiling,
  ref,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [failed, setFailed] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const select = useRef(onSelect);
  const warn = useRef(onWarnings);
  const roof = useRef(onCeiling);
  /** Cada vez que la vista cambia, lo que va encima se vuelve a ubicar. */
  const [, setDrawn] = useState(0);
  const show = useCallback(
    (live: Live | null): void => {
      if (live) return void viewer?.propose(layeredDoc(live.doc, gone), sceneOf(live.doc));
      viewer?.dropCarry();
      if (viewer) offer(viewer, proposal);
    },
    [viewer, proposal, gone],
  );
  const carry = useCarry(mover, show);
  /** Lo que va destacado, en una palabra: la lista llega nueva cada vez, y lo mismo no se redibuja. */
  const shownAs = marked.length > 1 ? marked.join("\n") : (selectedId ?? "");
  const hand = useRef({ mover, carry, drawing, onLasso });
  const ink = useRef<SVGPolylineElement>(null);
  useEffect(() => {
    select.current = onSelect;
    warn.current = onWarnings;
    roof.current = onCeiling;
    hand.current = { mover, carry, drawing, onLasso };
  });

  useEffect(() => {
    const container = frame.current;
    if (!container) return;
    let made: Viewer | null = null;
    let gone = false;
    import("three")
      .then((three) => {
        if (gone) return;
        made = createViewer({
          three,
          container,
          // El fondo con grano de la mesa se ve detrás.
          seeThrough: true,
          onPick: (hit) => select.current(hit?.entity_id ?? null, hit),
          onStopped: setStopped,
          mayCarry: (hit, pointer) =>
            !hand.current.drawing && (hand.current.mover?.can(hit.entity_id, pointer) ?? false),
          mayDraw: (pointer) => pointer === "mouse" && hand.current.drawing,
          // Sin pasar por el estado de React: la tinta no puede esperar a que se redibuje la página.
          onInk: (path) =>
            ink.current?.setAttribute("points", path.map((p) => `${p.x},${p.y}`).join(" ")),
          onStroke: (path, held) => {
            const { onLasso } = hand.current;
            const loop = onLasso ? lassoOf(path, held) : null;
            if (held && !loop) return false;
            onLasso?.(loop && made ? made.enclosed(loop) : { ids: [] });
            return true;
          },
          onCarry: (now) => {
            const { carry } = hand.current;
            if (now.kind === "move") {
              if (carry.holding() || carry.take(now.entity)) carry.to(now.by);
            } else if (now.kind === "cancel") carry.cancel();
            else {
              carry.drop();
              select.current(now.entity);
            }
          },
          onView: () => {
            if (made) roof.current?.(made.ceilingShown);
            if (hand.current.mover?.hold || hand.current.carry.holding()) setDrawn((n) => n + 1);
          },
        });
        setViewer(made);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      made?.dispose();
      setViewer(null);
    };
  }, [attempt]);

  useEffect(() => {
    if (viewer) {
      const warnings = viewer.show(plan, scene ?? sceneOf(plan), { phase });
      warn.current?.(warnings);
    }
  }, [viewer, plan, scene, phase]);
  useEffect(() => {
    if (models) viewer?.useModels(models);
  }, [viewer, models]);
  // Después de `show`, que borra la propuesta anterior.
  useEffect(() => {
    if (viewer) offer(viewer, proposal);
  }, [viewer, proposal, plan, phase]);
  useEffect(() => {
    viewer?.select(shownAs === "" ? undefined : shownAs.split("\n"));
  }, [viewer, shownAs]);

  useImperativeHandle(
    ref,
    () => ({
      view: () => viewer?.view() ?? null,
      home: () => viewer?.home(),
      enter: (spaceId) => viewer?.enter(spaceId),
      showCeiling: (on) => viewer?.showCeiling(on),
      boxOf: (id) => viewer?.boxOf(id) ?? null,
      pointAt: (x, y) => {
        const box = frame.current?.getBoundingClientRect();
        if (!box || x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
        return viewer?.floorAt(x - box.left, y - box.top) ?? null;
      },
    }),
    [viewer],
  );

  return (
    <div className="relative h-full min-h-0 w-full">
      <div
        ref={frame}
        className={`absolute inset-0 ${drawing ? "cursor-crosshair" : ""}`}
        role="img"
        aria-label="Maqueta 3D del plano"
      />
      {viewer && mover ? (
        <MoveLayer
          mover={mover}
          carry={carry}
          project={(p, z) => viewer.toScreen({ ...p, z })}
          slide={(at, from, to) => viewer.slide(at, from, to)}
          boxOf={(id) => {
            const seen = viewer.boxOf(id);
            return (
              seen && {
                x0: seen.left,
                y0: seen.top,
                x1: seen.left + seen.width,
                y1: seen.top + seen.height,
              }
            );
          }}
          onUse={(on) => viewer.rest(on)}
          onLasso={(loop) => onLasso?.(viewer.enclosed(loop))}
        />
      ) : null}
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full">
        <polyline
          ref={ink}
          fill="none"
          stroke="var(--redline)"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {viewer && misfit ? (
        <MisfitMark points={misfit.map((p) => viewer.toScreen({ ...p, z: 0 }))} />
      ) : null}
      {failed ? (
        <p role="alert" className="absolute inset-x-4 top-4 text-center">
          Este equipo no pudo abrir la maqueta. El plano sigue funcionando igual.
        </p>
      ) : null}
      {stopped ? (
        <div
          role="alert"
          className="bg-paper absolute inset-0 grid place-content-center justify-items-center gap-4 text-center"
        >
          <p>La maqueta se detuvo.</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setStopped(false);
              setAttempt((n) => n + 1);
            }}
          >
            Abrirla de nuevo
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function MisfitMark({ points }: { points: readonly ({ x: number; y: number } | null)[] }) {
  // Con una punta detrás de la persona no hay figura que mostrar.
  if (points.some((p) => p === null)) return null;
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
      <polygon
        points={points.map((p) => `${p?.x},${p?.y}`).join(" ")}
        fill="var(--redline)"
        fillOpacity={0.25}
        stroke="var(--redline)"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
    </svg>
  );
}
