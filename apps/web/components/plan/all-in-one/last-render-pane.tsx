"use client";

import type { Doc } from "@arquiagent/plan-core";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";

import type { SavedPhoto } from "../../../lib/photos/types";
import { when } from "../../../lib/plans/when";
import { listPhotos, photoUrl } from "../../scene/photos";
import { describePiece } from "../pieces";
import { pieceInPhoto } from "./last-render";
import { EmptyPane, PaneNote } from "./pane";

type Loaded = { kind: "loading" } | { kind: "ready"; photo: SavedPhoto | null };

/** La última foto guardada del render, con lo elegido marcado y de qué versión es. */
export function LastRenderPane({
  planId,
  revision,
  version,
  held,
  docOf,
  onRender,
}: {
  planId: string;
  /** La versión guardada de ahora. */
  revision: string | null;
  version: number;
  held: readonly string[];
  /** El plano de una versión guardada. null: todavía no llega. */
  docOf: (revision: string) => Doc | null;
  onRender: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  useEffect(() => {
    let gone = false;
    void listPhotos(planId).then((photos) => {
      if (!gone) setLoaded({ kind: "ready", photo: photos[0] ?? null });
    });
    return () => {
      gone = true;
    };
  }, [planId]);
  const photo = loaded.kind === "ready" ? loaded.photo : null;
  const doc = photo ? docOf(photo.revision) : null;

  const boxes = useMemo(
    () =>
      photo && doc
        ? held.flatMap((id) => {
            const box = pieceInPhoto(doc, id, photo);
            return box ? [{ id, box }] : [];
          })
        : [],
    [photo, doc, held],
  );

  if (loaded.kind === "loading")
    return <EmptyPane text="Buscando el último render…" action={null} />;
  if (photo === null) {
    return (
      <EmptyPane
        text="Todavía no hay un render guardado. Se hace en Render, con el botón Foto."
        action={{ label: "Ir al Render", run: onRender }}
      />
    );
  }
  const old = photo.revision !== revision;
  const first = held[0];
  const piece = first !== undefined && doc ? describePiece(doc, first) : null;
  const where =
    first === undefined || doc === null
      ? null
      : piece === null
        ? "Lo que eligió no estaba en esa versión."
        : boxes.length === 0
          ? `${piece.name}: no sale en esta foto.`
          : null;
  return (
    <div className="flex h-full flex-col">
      <div className="relative min-h-0 flex-1">
        <Image
          src={photoUrl(planId, photo.id)}
          alt={`Render de la versión ${photo.version}`}
          unoptimized
          fill
          sizes="50vw"
          className="object-contain p-2"
        />
        <svg
          viewBox={`0 0 ${photo.width} ${photo.height}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full p-2"
        >
          {boxes.map(({ id, box }) => (
            <rect
              key={id}
              x={box.x0 * photo.width}
              y={box.y0 * photo.height}
              width={(box.x1 - box.x0) * photo.width}
              height={(box.y1 - box.y0) * photo.height}
              rx={photo.width / 200}
              fill="var(--pencil)"
              fillOpacity={0.1}
              stroke="var(--pencil)"
              strokeWidth={photo.width / 220}
            />
          ))}
        </svg>
      </div>
      <PaneNote>
        <span className="py-2 pr-2">
          {old ? (
            <strong className="text-doubt font-semibold">
              Es de la versión {photo.version}. El plano va en la {version}.
            </strong>
          ) : (
            `Versión ${photo.version}, la de ahora.`
          )}{" "}
          <span className="text-ink-soft">{when(photo.at, new Date())}</span>
          {where ? <span> · {where}</span> : null}
        </span>
      </PaneNote>
    </div>
  );
}
