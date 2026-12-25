"use client";

import type { Doc } from "@arquiagent/plan-core";
import Link from "next/link";
import { useMemo } from "react";

import type { PlanVersion } from "../../lib/plans/state";
import { Button } from "../ui/button";
import { drawingOf } from "./drawn";
import { planExtras } from "./extras";
import { PlanView } from "./plan-view";
import { firstSentence } from "./say";

export type VersionDocs =
  { kind: "loading" } | { kind: "ready"; docs: ReadonlyMap<string, Doc> } | { kind: "error" };

/** Todas las versiones, de la más nueva a la más antigua. Mirar una no cambia nada. */
export function History({
  planId,
  versions,
  docs,
  looking,
  onLook,
  onRetry,
}: {
  planId: string;
  versions: readonly PlanVersion[];
  docs: VersionDocs;
  looking: string | null;
  onLook: (id: string) => void;
  onRetry: () => void;
}) {
  if (versions.length <= 1) {
    return (
      <p className="text-ink-soft px-3.5 py-3">
        Todavía no hay cambios. Cada vez que acepte uno, queda aquí y puede volver a él.
      </p>
    );
  }
  const seqOf = (id: string | null): number | undefined =>
    versions.find((version) => version.id === id)?.seq;
  const current = versions.find((version) => version.current);
  const looked = versions.find((version) => version.id === looking);
  // Mirando una antigua, se compara esa con la de ahora.
  const pair =
    current && looked && looked !== current ? `?antes=${looked.id}&despues=${current.id}` : "";
  return (
    <div className="px-2 py-1">
      <Button asChild variant="outline" className="mx-1 mt-1 mb-2 w-[calc(100%-0.5rem)]">
        <Link href={`/planos/${planId}/comparar${pair}`}>
          {pair && looked
            ? `Comparar la versión ${looked.seq} con la de ahora`
            : "Comparar versiones"}
        </Link>
      </Button>
      {docs.kind === "error" ? (
        <div role="alert" className="bg-redline-soft mx-1 mb-3 rounded-xl p-4">
          <p>No pude traer los dibujos de las versiones.</p>
          <Button type="button" className="mt-3" onClick={onRetry}>
            Volver a intentar
          </Button>
        </div>
      ) : null}
      <ol className="space-y-1">
        {versions.map((version) => {
          const doc = docs.kind === "ready" ? docs.docs.get(version.id) : undefined;
          return (
            <li key={version.id}>
              <button
                type="button"
                aria-pressed={looking === version.id}
                aria-current={version.current ? "true" : undefined}
                disabled={!doc}
                onClick={() => onLook(version.id)}
                className={`flex w-full items-start gap-3 rounded-lg p-1.5 text-left ${
                  looking === version.id ? "bg-paper-deep" : "enabled:hover:bg-paper"
                }`}
              >
                <span className="lamina border-line bg-sheet block h-18 w-24 shrink-0 overflow-hidden rounded-lg border">
                  {doc ? (
                    <Thumbnail doc={doc} />
                  ) : docs.kind === "loading" ? (
                    <span className="bg-paper-deep block h-full w-full animate-pulse motion-reduce:animate-none" />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`line-clamp-2 leading-snug font-medium break-words ${
                      version.standing ? "" : "text-ink-soft line-through"
                    }`}
                  >
                    {titleOf(version, seqOf(version.copyOf))}
                  </span>
                  <span className="text-ink-soft mt-0.5 block text-base">
                    {version.current ? <strong className="text-ink">Ahora</strong> : null}
                    {version.current ? " · " : ""}
                    Versión {version.seq}
                    {version.at ? ` · ${timeOf(version.at)}` : ""}
                    {version.standing ? "" : " · Se deshizo"}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function titleOf(version: PlanVersion, copied: number | undefined): string {
  if (version.kind === "start") return "Hoja en blanco";
  if (version.kind === "undo") {
    return copied === undefined ? "Volvió atrás" : `Volvió a la versión ${copied}`;
  }
  return firstSentence(version.did) || version.said || "Cambio en el plano";
}

function Thumbnail({ doc }: { doc: Doc }) {
  const { drawing, extras } = useMemo(() => {
    const drawn = drawingOf(doc);
    return { drawing: drawn, extras: planExtras(doc, drawn) };
  }, [doc]);
  if (drawing.walls.length === 0 && drawing.equipment.length === 0) return null;
  return (
    <PlanView drawing={drawing} extras={extras} label="" small className="h-full w-full p-1" />
  );
}

/** "hoy, 19:40" o "11 dic, 19:40", siempre con la hora de Chile. */
export function timeOf(at: string): string {
  const date = new Date(at);
  const day = (value: Date): string =>
    new Intl.DateTimeFormat("es-CL", {
      day: "numeric",
      month: "short",
      timeZone: "America/Santiago",
    }).format(value);
  const time = new Intl.DateTimeFormat("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Santiago",
  }).format(date);
  return `${day(date) === day(new Date()) ? "hoy" : day(date)}, ${time}`;
}
