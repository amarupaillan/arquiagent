"use client";

import type { PlanDoc } from "@arquiagent/plan-contract";
import {
  lengthText,
  type Page,
  ownPieces,
  type SectionLine,
  wallViews,
} from "@arquiagent/scene-core/drawings";
import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";

import { type DrawingKind, drawingHref, pagesFor } from "../../lib/plans/drawing-pages";
import { BackIcon } from "../plan/icons";
import { useZoom, ZoomControls, ZoomPane } from "../plan/zoom-pane";
import { Button } from "../ui/button";
import { PageSvg } from "./page-svg";
import { SectionPicker } from "./section-picker";

const TABS: readonly (readonly [DrawingKind, string])[] = [
  ["elevaciones", "Elevaciones"],
  ["corte", "Cortes"],
  ["fabricacion", "Fabricación"],
];

interface Props {
  planId: string;
  name: string;
  versionId: string;
  version: number;
  date: string;
  doc: PlanDoc;
  /** Hay una propuesta en azul sin aceptar: aquí no sale. */
  pending: boolean;
  canDownload: boolean;
}

/** Las láminas de un plano: se elige una, se mira como va a salir y se baja. */
export function SheetsDesk(props: Props) {
  const { doc, planId, versionId } = props;
  const [kind, setKind] = useState<DrawingKind>("elevaciones");
  const [wall, setWall] = useState<string | null>(null);
  const [piece, setPiece] = useState<string | null>(null);
  const [line, setLine] = useState<SectionLine | null>(null);
  const zoom = useZoom();
  const walls = useMemo(() => wallViews(doc), [doc]);
  const pieces = useMemo(() => ownPieces(doc), [doc]);

  const cual =
    kind === "elevaciones"
      ? (wall ?? walls[0]?.id)
      : kind === "fabricacion"
        ? (piece ?? pieces[0]?.id)
        : undefined;
  const wanted = useDeferredValue(useMemo(() => ({ kind, cual, line }), [kind, cual, line]));
  const drawn = useMemo(() => draw(doc, wanted), [doc, wanted]);

  const keep = (next: SectionLine): void => {
    setLine(next);
    storeLine(planId, next);
  };
  const open = (next: DrawingKind): void => {
    setKind(next);
    if (next === "corte" && line === null) setLine(storedLine(planId));
  };
  const href = (format: "pdf" | "dxf", all = false): string =>
    drawingHref(planId, versionId, format, {
      tipo: kind,
      ...(all || cual === undefined ? {} : { cual }),
      ...(kind === "corte" && line ? { line } : {}),
    });
  const many = kind === "elevaciones" ? walls.length : kind === "fabricacion" ? pieces.length : 1;

  return (
    <main className="flex h-dvh flex-col overflow-hidden max-lg:h-auto max-lg:min-h-dvh max-lg:overflow-visible">
      <header className="glass z-20 flex min-h-15 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1 sm:px-3">
        <Link
          href={`/planos/${planId}`}
          className="text-ink-soft hover:bg-ink/6 hover:text-ink flex min-h-12 items-center gap-1 rounded-lg px-2 font-medium"
        >
          <BackIcon />
          Plano
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate leading-tight font-semibold">{props.name}</h1>
          <p className="text-ink-soft truncate text-sm leading-tight">
            {["Láminas", `Versión ${props.version}`, props.date].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div role="group" aria-label="Qué láminas" className="seg max-sm:order-last max-sm:w-full">
          {TABS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => open(value)}
              className="max-sm:flex-1"
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 max-lg:flex-col">
        <aside className="glass m-2 flex w-72 shrink-0 flex-col gap-3 overflow-y-auto rounded-xl p-3 max-lg:w-auto">
          {props.pending ? (
            <p className="bg-pencil-soft rounded-lg p-3">
              Hay una propuesta sin aceptar en el plano. Estas láminas son de lo ya aceptado.
            </p>
          ) : null}
          {kind === "elevaciones" ? (
            <Choices
              label="Muros"
              empty="No hay ningún recinto cerrado. Cierre los muros en el plano para ver sus elevaciones."
              current={cual}
              onPick={setWall}
              items={walls.map((view) => ({
                id: view.id,
                name: `Muro ${view.letter}`,
                about: [
                  view.space,
                  `${lengthText(Math.hypot(view.b.x - view.a.x, view.b.y - view.a.y), "m")} m`,
                ]
                  .filter(Boolean)
                  .join(" · "),
              }))}
            />
          ) : null}
          {kind === "fabricacion" ? (
            <Choices
              label="Muebles propios"
              empty="No hay mesones, mesas ni repisas propias en este plano. Los equipos de marca no llevan plano de fabricación."
              current={cual}
              onPick={setPiece}
              items={pieces.map((eq) => ({
                id: eq.id,
                name: eq.label,
                about: `${eq.footprint.w} × ${eq.footprint.d}${eq.height === undefined ? "" : ` × ${eq.height}`} mm`,
              }))}
            />
          ) : null}
          {kind === "corte" ? (
            <section aria-label="Línea del corte" className="flex flex-col gap-2">
              <p>
                Raye sobre el plano por dónde quiere cortar. Las flechas dicen hacia dónde se mira.
              </p>
              <SectionPicker doc={doc} line={line} onLine={keep} />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => keep(across(doc, "x"))}
                >
                  A lo ancho
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => keep(across(doc, "y"))}
                >
                  A lo alto
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={line === null}
                  onClick={() => line && keep({ ...line, flip: !line.flip })}
                >
                  Mirar al otro lado
                </Button>
              </div>
              <p className="text-ink-soft text-sm">
                La línea queda guardada solo en este equipo. El PDF y el DXF la llevan dibujada.
              </p>
            </section>
          ) : null}
        </aside>

        <section aria-label="Lámina" className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-13 shrink-0 flex-wrap items-center justify-end gap-2 px-2 pt-1.5">
            {props.canDownload && drawn.page ? (
              <>
                <FileLink href={href("pdf")}>Abrir PDF</FileLink>
                <FileLink href={href("dxf")}>Bajar DXF</FileLink>
                {many > 1 ? (
                  <>
                    <FileLink href={href("pdf", true)}>{`Las ${many} en un PDF`}</FileLink>
                    <FileLink href={href("dxf", true)}>{`Las ${many} en un DXF`}</FileLink>
                  </>
                ) : null}
              </>
            ) : null}
            <ZoomControls label="Lámina" zoom={zoom} />
          </div>
          <div className="relative m-2 min-h-0 flex-1 overflow-hidden rounded-xl max-lg:min-h-[70dvw]">
            {drawn.page ? (
              <ZoomPane label="Lámina" attach={zoom.frame} zoom={zoom.zoom}>
                <PageSvg page={drawn.page} className="h-full w-full" />
              </ZoomPane>
            ) : (
              <p className="text-ink-soft flex h-full items-center justify-center p-6 text-center text-lg">
                {drawn.message}
              </p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

function draw(
  doc: PlanDoc,
  { kind, cual, line }: { kind: DrawingKind; cual: string | undefined; line: SectionLine | null },
): { page: Page | null; message: string } {
  if (kind === "corte" && line === null) {
    return { page: null, message: "Raye en el plano la línea del corte." };
  }
  if (kind !== "corte" && cual === undefined) return { page: null, message: "Nada que mostrar." };
  try {
    const { flip, ...linea } = line ?? {};
    const page = pagesFor(doc, {
      tipo: kind,
      cual,
      ...(line ? { linea: linea as SectionLine } : {}),
      ...(flip ? { lado: "otro" as const } : {}),
    })[0];
    return page
      ? { page, message: "" }
      : { page: null, message: "Esa línea no pasa por ninguna parte del plano. Ráyela de nuevo." };
  } catch {
    return { page: null, message: "No pude dibujar esta lámina. Revise el plano." };
  }
}

function Choices(props: {
  label: string;
  empty: string;
  items: readonly { id: string; name: string; about: string }[];
  current: string | undefined;
  onPick: (id: string) => void;
}) {
  if (props.items.length === 0) return <p className="text-ink-soft">{props.empty}</p>;
  return (
    <ul aria-label={props.label} className="flex flex-col gap-1">
      {props.items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            aria-pressed={item.id === props.current}
            onClick={() => props.onPick(item.id)}
            className="hover:bg-ink/6 aria-pressed:bg-ink flex min-h-12 w-full flex-col justify-center rounded-lg px-3 py-1 text-left aria-pressed:text-on-ink"
          >
            <span className="font-medium">{item.name}</span>
            <span className="text-sm opacity-80">{item.about}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Enlace normal: el iPad abre o guarda el archivo como cualquier otro. */
function FileLink({ href, children }: { href: string; children: string }) {
  return (
    <Button asChild variant="outline" className="border-ink/14 px-3">
      <a href={href} target="_blank" rel="noopener">
        {children}
      </a>
    </Button>
  );
}

/** Por el medio del plano, de lado a lado: para quien no puede o no quiere rayar. */
export function across(doc: PlanDoc, axis: "x" | "y"): SectionLine {
  const points = Object.values(doc.walls).flatMap((w) => [w.a, w.b]);
  const range = (of: "x" | "y"): [number, number] => {
    const all = points.map((p) => p[of]);
    return [Math.min(...all), Math.max(...all)];
  };
  const [x0, x1] = range("x");
  const [y0, y1] = range("y");
  const [x, y] = [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)];
  return axis === "x" ? { a: { x: x0, y }, b: { x: x1, y } } : { a: { x, y: y1 }, b: { x, y: y0 } };
}

const keyOf = (planId: string): string => `arquiagent.corte.${planId}`;

function storeLine(planId: string, line: SectionLine): void {
  try {
    localStorage.setItem(keyOf(planId), JSON.stringify(line));
  } catch {
    // Sin espacio o en navegación privada: la línea dura lo que dure la página.
  }
}

function storedLine(planId: string): SectionLine | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(keyOf(planId)) ?? "null");
    const { a, b, flip } = (raw ?? {}) as Partial<SectionLine>;
    const fine = [a?.x, a?.y, b?.x, b?.y].every((n) => Number.isFinite(n));
    return a && b && fine ? { a, b, flip: flip === true } : null;
  } catch {
    return null;
  }
}
