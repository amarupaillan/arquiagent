"use client";

import Image from "next/image";
import { useMemo, useState } from "react";

import { Button } from "../../ui/button";
import { boxOf, type Point } from "../geometry";
import type { CanvasPlan } from "../plan-canvas";
import { describePiece, piecesOf } from "../pieces";
import { useZoom, ZoomControls, ZoomPane } from "../zoom-pane";
import { EmptyPane, PaneNote } from "./pane";
import { cornersToMatch, type Four, matchOf, savedMatch, saveMatch, toPhoto } from "./sketch-match";

/** El croquis, con lo elegido marcado encima si ya se calzó con el plano. */
export function SketchPane({
  photo,
  plan,
  held,
  onAdd,
}: {
  photo: string | null;
  plan: CanvasPlan;
  held: readonly string[];
  /** null: solo puede mirar. */
  onAdd: (() => void) | null;
}) {
  if (photo === null) {
    return (
      <EmptyPane
        text="Este plano no tiene croquis. Mande la foto por el Asistente, con el botón de la cámara."
        action={onAdd ? { label: "Abrir el Asistente", run: onAdd } : null}
      />
    );
  }
  // Otra foto es otro calce.
  return <Sketch key={photo} photo={photo} plan={plan} held={held} />;
}

function Sketch({
  photo,
  plan,
  held,
}: {
  photo: string;
  plan: CanvasPlan;
  held: readonly string[];
}) {
  const zoom = useZoom();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [match, setMatch] = useState(() => savedMatch(photo));
  /** Las esquinas que ya tocó, mientras lo está calzando. */
  const [taps, setTaps] = useState<readonly Point[] | null>(null);
  const [crossed, setCrossed] = useState(false);
  const [broken, setBroken] = useState(false);
  const [corners, setCorners] = useState<Four | null>(null);

  const shapes = useMemo(() => {
    const place = match && toPhoto(match);
    if (!place || held.length === 0) return [];
    return piecesOf(plan.doc, plan.drawing)
      .filter((piece) => held.includes(piece.id))
      .flatMap((piece) => piece.shapes.map((shape) => shape.map(place)))
      .filter((shape): shape is Point[] => shape.every((p) => p !== null));
  }, [match, held, plan]);

  const start = (): void => {
    setCorners(cornersToMatch(plan.drawing));
    setTaps([]);
    setCrossed(false);
  };
  const tap = (at: Point): void => {
    if (!taps || !corners) return;
    const next = [...taps, at];
    if (next.length < 4) return setTaps(next);
    const made = matchOf(corners, next as unknown as Four);
    if (!made) {
      setCrossed(true);
      return setTaps([]);
    }
    saveMatch(photo, made);
    setMatch(made);
    setTaps(null);
  };

  if (broken) return <EmptyPane text="No pude abrir la foto del croquis." action={null} />;
  const first = held[0];
  const name = first === undefined ? null : (describePiece(plan.doc, first)?.name ?? null);
  // Grosor y puntos parejos en la pantalla, sin importar el tamaño de la foto.
  const px = size ? Math.max(size.w, size.h) / 400 / zoom.zoom : 1;

  return (
    <div className="flex h-full flex-col">
      <div className="relative min-h-0 flex-1">
        <ZoomPane label="Croquis" attach={zoom.frame} zoom={zoom.zoom}>
          <Image
            src={photo}
            alt="Foto del croquis"
            unoptimized
            fill
            sizes="50vw"
            className="object-contain p-2"
            onError={() => setBroken(true)}
            onLoad={(event) => {
              const { naturalWidth: w, naturalHeight: h } = event.currentTarget;
              if (w > 0 && h > 0) setSize({ w, h });
            }}
          />
          {size ? (
            <svg
              viewBox={`0 0 ${size.w} ${size.h}`}
              aria-hidden="true"
              className={`absolute inset-0 h-full w-full p-2 ${taps ? "cursor-crosshair" : "pointer-events-none"}`}
              onClick={(event) => {
                const lens = event.currentTarget.getScreenCTM();
                if (!lens) return;
                const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(
                  lens.inverse(),
                );
                const [x, y] = [at.x / size.w, at.y / size.h];
                if (x >= 0 && x <= 1 && y >= 0 && y <= 1) tap({ x, y });
              }}
            >
              {taps ? <rect width={size.w} height={size.h} fill="transparent" /> : null}
              {taps === null
                ? shapes.map((shape, index) => (
                    <polygon
                      key={index}
                      points={shape.map((p) => `${p.x * size.w},${p.y * size.h}`).join(" ")}
                      fill="var(--pencil)"
                      fillOpacity={0.18}
                      stroke="var(--pencil)"
                      strokeWidth={px * 2}
                      strokeLinejoin="round"
                    />
                  ))
                : taps.map((p, index) => (
                    <circle
                      key={index}
                      cx={p.x * size.w}
                      cy={p.y * size.h}
                      r={px * 5}
                      fill="var(--pencil)"
                      stroke="white"
                      strokeWidth={px * 1.5}
                    />
                  ))}
            </svg>
          ) : null}
        </ZoomPane>
        <div className="absolute top-2 right-2">
          <ZoomControls label="Croquis" zoom={zoom} />
        </div>
      </div>
      {taps && corners ? (
        <PaneNote>
          <CornerKey corners={corners} plan={plan} now={taps.length} />
          <span className="min-w-32 flex-1">
            {crossed ? "Esas marcas no calzan con el plano. Empiece de nuevo: " : ""}
            {crossed ? "toque" : "Toque"} en el croquis la esquina marcada ({taps.length + 1} de 4).
          </span>
          <Button type="button" variant="ghost" onClick={() => setTaps(null)}>
            Cancelar
          </Button>
        </PaneNote>
      ) : taps ? (
        <PaneNote>
          <span className="flex-1">Este plano todavía no tiene un recinto cerrado que calzar.</span>
          <Button type="button" variant="ghost" onClick={() => setTaps(null)}>
            Cerrar
          </Button>
        </PaneNote>
      ) : (
        <PaneNote>
          <span className="min-w-32 flex-1">
            {match === null
              ? name
                ? `${name}: para marcarla aquí, calce el croquis con el plano.`
                : "Cálcelo una vez, y lo que elija se marca también aquí."
              : name === null
                ? "Lo que elija se marca aquí, aproximado."
                : shapes.length > 0
                  ? `${name}, aproximado.`
                  : `${name} no cae dentro de esta foto.`}
          </span>
          <Button type="button" variant={match ? "ghost" : "outline"} onClick={start}>
            {match ? "Calzar de nuevo" : "Calzar con el plano"}
          </Button>
        </PaneNote>
      )}
    </div>
  );
}

/** Un plano chico que muestra cuál es la esquina que hay que buscar en el papel. */
function CornerKey({ corners, plan, now }: { corners: Four; plan: CanvasPlan; now: number }) {
  const rooms = plan.drawing.rooms.map((room) => room.polygon);
  const box = boxOf(rooms.flat());
  const side = Math.max(box.x1 - box.x0, box.y1 - box.y0) || 1;
  const pad = side * 0.12;
  const corner = corners[now] ?? corners[0];
  return (
    <svg
      role="img"
      aria-label="Esquina que hay que tocar"
      viewBox={`${box.x0 - pad} ${box.y0 - pad} ${box.x1 - box.x0 + pad * 2} ${box.y1 - box.y0 + pad * 2}`}
      className="h-12 w-16 shrink-0"
    >
      {rooms.map((room, index) => (
        <polygon
          key={index}
          points={room.map((p) => `${p.x},${p.y}`).join(" ")}
          fill="white"
          stroke="var(--ink)"
          strokeWidth={side / 45}
        />
      ))}
      <circle cx={corner.x} cy={corner.y} r={side / 12} fill="var(--redline)" />
    </svg>
  );
}
