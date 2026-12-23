"use client";

import type { Doc } from "@arquiagent/plan-core";
import { emptyScene, type SceneDoc } from "@arquiagent/scene-core";
import { createViewer, type ScreenBox, type Viewer } from "@arquiagent/scene-view";
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import type { Entry, Scenes } from "../../lib/compare/comparison";
import { colourNumber, LOOK } from "../../lib/compare/kinds";
import type { Side } from "../../lib/compare/marks";
import { hasPieces } from "../../lib/compare/pieces";
import { useModels } from "../scene/use-models";
import { Button } from "../ui/button";

export interface ScenePairHandle {
  /** Lo que se está viendo, como fotos JPEG con sus números, y de qué es cada una. */
  pictures: () => Array<{ of: Side | "both"; jpeg: string }>;
}

interface Version {
  doc: Doc;
  name: string;
}
interface Badge {
  n: number;
  kind: Entry["kind"];
  id: string;
  x: number;
  y: number;
}

const NO_FINISHES = emptyScene("plan");
const BADGE_PX = 11;
/** Ancho de cada foto del PDF: nítida en media hoja y liviana. */
const PHOTO_PX = 1500;

/**
 * Las dos maquetas mirando desde el mismo lugar: al girar una, gira la otra. Encimadas es una sola: la
 * nueva, con lo que se quitó o se movió dibujado tenue donde estaba.
 */
export function ScenePair({
  before,
  after,
  scenes,
  entries,
  over,
  ref,
}: {
  before: Version;
  after: Version;
  scenes: Scenes;
  entries: readonly Entry[];
  over: boolean;
  ref?: Ref<ScenePairHandle>;
}) {
  const library = useModels(before.doc, after.doc);
  const viewers = useRef<Record<Side, Viewer | null>>({ before: null, after: null });
  const shots = useRef<Record<Side, (() => string | null) | null>>({ before: null, after: null });
  const both = hasPieces(before.doc) && hasPieces(after.doc);
  useImperativeHandle(ref, () => ({
    pictures: () =>
      (["before", "after"] as const).flatMap((side) => {
        const jpeg = shots.current[side]?.() ?? null;
        return jpeg === null ? [] : [{ of: over && both ? ("both" as const) : side, jpeg }];
      }),
  }));
  const pane = (side: Side, past: Doc | null) => {
    const version = side === "before" ? before : after;
    return (
      <Pane
        key={side}
        doc={version.doc}
        scene={scenes[side] ?? NO_FINISHES}
        models={library.models}
        past={past}
        entries={entries}
        side={side}
        label={
          past
            ? `Maqueta de la ${after.name}, con lo que cambió desde la ${before.name}`
            : `Maqueta de la ${version.name}`
        }
        onReady={(viewer, shot) => {
          viewers.current[side] = viewer;
          shots.current[side] = shot;
          const other = viewers.current[side === "before" ? "after" : "before"];
          if (viewer && other) viewer.follow(other);
        }}
        onView={() => {
          const mine = viewers.current[side];
          const other = viewers.current[side === "before" ? "after" : "before"];
          if (mine && other) other.follow(mine);
        }}
      />
    );
  };
  const move = (act: (viewer: Viewer) => void): void => {
    const first = viewers.current.after ?? viewers.current.before;
    if (first) act(first);
  };
  return (
    <div className="space-y-2">
      <div className={over && both ? "" : "grid gap-3 sm:grid-cols-2"}>
        {(over && both ? (["after"] as const) : (["before", "after"] as const)).map((side) => {
          const version = side === "before" ? before : after;
          return (
            <figure key={side} className="bg-sheet shadow-card min-w-0 overflow-hidden rounded-xl">
              <figcaption className="px-4 pt-3 pb-1 font-medium">
                {over && both
                  ? `${after.name}. Lo tenue es cómo estaba en la ${before.name.toLowerCase()}`
                  : version.name}
              </figcaption>
              <div className={over && both ? "h-[min(34rem,65vh)]" : "h-[min(24rem,50vh)]"}>
                {hasPieces(version.doc) ? (
                  pane(side, over && both ? before.doc : null)
                ) : (
                  <p className="text-ink-soft grid h-full place-content-center">En blanco</p>
                )}
              </div>
            </figure>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => move((viewer) => viewer.home())}>
          Ver entera
        </Button>
        <Button type="button" variant="outline" onClick={() => move((viewer) => viewer.enter())}>
          Entrar
        </Button>
        <p className="text-ink-soft min-w-48 flex-1">
          Gírela con un dedo. El PDF lleva la vista que tenga aquí.
        </p>
      </div>
    </div>
  );
}

function Pane({
  doc,
  scene,
  models,
  past,
  entries,
  side,
  label,
  onReady,
  onView,
}: {
  doc: Doc;
  scene: SceneDoc;
  models: ReturnType<typeof useModels>["models"];
  /** La versión anterior, para dibujar encima lo que se quitó o se movió. */
  past: Doc | null;
  entries: readonly Entry[];
  side: Side;
  label: string;
  onReady: (viewer: Viewer | null, shot: (() => string | null) | null) => void;
  onView: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [state, setState] = useState<"ok" | "failed" | "stopped">("ok");
  const [attempt, setAttempt] = useState(0);
  const [badges, setBadges] = useState<Badge[]>([]);
  // Los cielos y los recintos enteros taparían la maqueta: se cuentan en la lista.
  const { marks, gone } = useMemo(() => {
    const on = (version: Doc, from: Side) =>
      entries.flatMap(({ n, kind, ...ids }) =>
        ids[from]
          .filter(
            (id) => !Object.hasOwn(version.spaces, id) && !Object.hasOwn(version.ceilings, id),
          )
          .map((id) => ({ n, kind, id })),
      );
    const gone = past
      ? on(past, "before").filter(({ kind }) => kind === "removed" || kind === "moved")
      : [];
    // El número de lo movido va donde quedó; el de lo quitado, donde estaba.
    return { marks: [...on(doc, side), ...gone.filter(({ kind }) => kind === "removed")], gone };
  }, [entries, side, doc, past]);
  const latest = useRef({ onReady, onView, marks });
  useEffect(() => {
    latest.current = { onReady, onView, marks };
  });

  useEffect(() => {
    const container = frame.current;
    if (!container) return;
    let made: Viewer | null = null;
    let gone = false;
    const place = (): Badge[] =>
      made === null ? [] : latest.current.marks.flatMap((mark) => badgeOf(made as Viewer, mark));
    import("three")
      .then((three) => {
        if (gone) return;
        made = createViewer({
          three,
          container,
          seeThrough: true,
          onStopped: (stopped) => setState(stopped ? "stopped" : "ok"),
          onView: () => {
            latest.current.onView();
            setBadges(place());
          },
        });
        setViewer(made);
        latest.current.onReady(made, () => photoOf(made as Viewer, container, place()));
      })
      .catch(() => {
        if (!gone) setState("failed");
      });
    return () => {
      gone = true;
      latest.current.onReady(null, null);
      made?.dispose();
      setViewer(null);
    };
  }, [attempt]);

  useEffect(() => {
    viewer?.show(doc, scene);
    viewer?.echo(past ?? undefined, coloursOf(gone));
  }, [viewer, doc, scene, past, gone]);
  useEffect(() => {
    if (models) viewer?.useModels(models);
  }, [viewer, models]);
  useEffect(() => {
    viewer?.highlight(coloursOf(marks));
  }, [viewer, marks]);

  return (
    <div className="relative h-full">
      <div ref={frame} role="img" aria-label={label} className="absolute inset-0" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {badges.map(({ n, kind, id, x, y }) => (
          <span
            key={`${n} ${id}`}
            className="absolute grid size-5.5 -translate-1/2 place-items-center rounded-full border border-white text-xs font-semibold text-white"
            style={{ left: x, top: y, background: LOOK[kind].colour }}
          >
            {n}
          </span>
        ))}
      </div>
      {state === "ok" ? null : (
        <div
          role="alert"
          className="bg-paper absolute inset-0 grid place-content-center justify-items-center gap-3 p-4 text-center"
        >
          <p>
            {state === "failed"
              ? "No pude abrir la maqueta. El plano y la lista siguen sirviendo."
              : "La maqueta se detuvo."}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setState("ok");
              setAttempt((n) => n + 1);
            }}
          >
            Volver a intentar
          </Button>
        </div>
      )}
    </div>
  );
}

const coloursOf = (marks: ReadonlyArray<Pick<Badge, "kind" | "id">>): Map<string, number> =>
  new Map(marks.map(({ id, kind }) => [id, colourNumber(kind)]));

/** Al medio de lo que se ve de la pieza. Nada si está fuera de la vista. */
function badgeOf(viewer: Viewer, mark: Pick<Badge, "n" | "kind" | "id">): Badge[] {
  const box: ScreenBox | null = viewer.boxOf(mark.id);
  return box === null
    ? []
    : [{ ...mark, x: box.left + box.width / 2, y: box.top + box.height / 2 }];
}

/** Foto con fondo blanco y los números puestos. null: este navegador no la pudo hacer. */
function photoOf(viewer: Viewer, container: HTMLElement, badges: readonly Badge[]): string | null {
  const canvas = container.querySelector("canvas");
  const { clientWidth: wide, clientHeight: high } = container;
  if (!canvas || wide === 0 || high === 0) return null;
  // La dibuja de nuevo: lo pintado en la pantalla se borra al terminar cada cuadro.
  viewer.picture();
  const photo = document.createElement("canvas");
  const k = PHOTO_PX / wide;
  photo.width = PHOTO_PX;
  photo.height = Math.round(high * k);
  const pen = photo.getContext("2d");
  if (!pen) return null;
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, photo.width, photo.height);
  pen.drawImage(canvas, 0, 0, photo.width, photo.height);
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  for (const { n, kind, x, y } of badges) {
    pen.beginPath();
    pen.arc(x * k, y * k, BADGE_PX * k, 0, Math.PI * 2);
    pen.fillStyle = LOOK[kind].colour;
    pen.fill();
    pen.strokeStyle = "#ffffff";
    pen.lineWidth = k;
    pen.stroke();
    pen.fillStyle = "#ffffff";
    pen.font = `600 ${12 * k}px sans-serif`;
    pen.fillText(String(n), x * k, y * k);
  }
  const picture = photo.toDataURL("image/jpeg", 0.88);
  return picture.startsWith("data:image/jpeg") ? picture : null;
}
