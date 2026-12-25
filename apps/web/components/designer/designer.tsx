"use client";

import type { PartChange } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import { type Doc, partName } from "@arquiagent/plan-core";
import {
  copyPart,
  fitPart,
  fitted,
  rectOf,
  inView,
  NEW_PARTS,
  newPart,
  type NewPart,
  partBox,
  type PieceViewName,
  pieceView,
  type Rect,
  removePart,
  repeatOf,
  repeatPart,
} from "@arquiagent/scene-core";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

import { PartCard } from "../plan/component-sheet";
import { FlatView } from "./flat-view";
import { onlyPiece } from "./piece";
import { RepeatForm } from "./repeat-form";

const Maqueta = dynamic(() => import("../scene/maqueta").then((m) => m.Maqueta), { ssr: false });

const VIEWS = [
  ["3d", "3D"],
  ["front", "Frente"],
  ["side", "Costado izquierdo"],
  ["top", "Arriba"],
] as const satisfies readonly (readonly ["3d" | PieceViewName, string])[];

const BUTTON =
  "border-ink/14 min-h-10 rounded-lg border bg-field px-2 font-medium disabled:opacity-40 pointer-coarse:min-h-12";

interface Props {
  /** Con la propuesta puesta, si hay una. */
  doc: Doc;
  /** Sin la propuesta. */
  base: Doc;
  id: string;
  part: string | null;
  disabled: boolean;
  onPart: (part: string | null) => void;
  onCommand: (command: Command, said?: string) => void;
  onClose: () => void;
}

/**
 * La pieza sola, para armarla parte por parte. Lo que se cambia aquí es la misma orden de la ficha y
 * del asistente: se ve como propuesta y se acepta abajo.
 */
export function Designer(props: Props) {
  const { doc, base, id, part, disabled, onPart, onCommand, onClose } = props;
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("front");
  const now = useMemo(() => onlyPiece(doc, id), [doc, id]);
  const was = useMemo(() => onlyPiece(base, id), [base, id]);
  const flat = view === "3d" ? undefined : pieceView(now, id, view);
  const flatWas = view === "3d" || !base.equipment[id] ? undefined : pieceView(was, id, view);
  const spec = part === null ? undefined : doc.equipment[id]?.component?.parts[part];
  const name = doc.equipment[id]?.label ?? "";

  // Lo que hace la mano es la misma orden de la ficha y del asistente: una por cada arrastre.
  const change = (one: PartChange): void =>
    onCommand({ verb: "set_component", id, changes: [one] });
  const preview = (moved: string, rect: Rect): Rect => {
    const box = view === "3d" ? undefined : partBox(doc, id, moved);
    if (view === "3d" || !box) return rect;
    const target = fitted(doc, id, moved, inView(box, view, rect));
    if (!target) return rect;
    return rectOf(target, view);
  };
  const drop = (moved: string, rect: Rect): void => {
    const box = view === "3d" ? undefined : partBox(doc, id, moved);
    if (view === "3d" || !box) return;
    const fit = fitPart(doc, id, moved, inView(box, view, rect));
    if (fit) change(fit);
    onPart(moved);
  };
  const copy = (): void => {
    const made = part === null ? undefined : copyPart(doc, id, part);
    if (!made) return;
    change(made.change);
    onPart(made.part);
  };
  const remove = (): void => {
    if (part === null) return;
    change(removePart(doc, id, part));
    onPart(null);
  };

  const add = (kind: NewPart): void => {
    const made = newPart(doc, id, kind);
    if (!made) return;
    change(made.change);
    onPart(made.part);
  };
  const blank = doc.equipment[id]?.build?.blank === true;
  const startBlank = (): void => {
    const patch = { build: { blank: true as const }, component: null };
    onPart(null);
    onCommand({ verb: "raw", ops: [{ op: "equipment.set", id, patch }] }, `${name}: en blanco`);
  };
  const repeat = part === null ? undefined : repeatOf(doc, id, part);

  return (
    <section
      aria-label={`Editar ${name}`}
      className="drafting-grid absolute inset-0 flex min-h-0 flex-col"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 p-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{name}</h2>
        <div className="seg" role="group" aria-label="Desde dónde mirar">
          {VIEWS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className="aria-pressed:bg-ink min-h-10 rounded-md px-3 font-medium aria-pressed:text-on-ink pointer-coarse:min-h-12"
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="border-ink/14 min-h-10 rounded-lg border bg-field px-4 font-medium pointer-coarse:min-h-12"
        >
          Listo
        </button>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-2 pb-2">
        <span className="text-ink-soft mr-1">Agregar</span>
        {NEW_PARTS.map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={disabled}
            onClick={() => add(kind)}
            className={`${BUTTON} px-3 first-letter:uppercase`}
          >
            {kind}
          </button>
        ))}
        {blank ? null : (
          <button
            type="button"
            disabled={disabled}
            onClick={startBlank}
            className={`${BUTTON} ml-auto px-3`}
          >
            Empezar en blanco
          </button>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
        {view === "3d" ? (
          <Maqueta
            noFloor
            plan={was.equipment[id] ? was : now}
            proposal={doc === base ? null : now}
            selectedId={null}
            onSelect={(_, hit) => onPart(hit?.part ?? null)}
          />
        ) : flat ? (
          // Con las casillas a la vista, el dibujo se corre para no quedar debajo.
          <div className={part === null ? "h-full" : "h-full pl-76"}>
            <FlatView
              view={flat}
              before={flatWas}
              selected={part}
              onPick={onPart}
              onDrop={disabled ? null : drop}
              preview={preview}
            />
          </div>
        ) : null}
        {part === null ? (
          <p className="text-ink-soft pointer-events-none absolute bottom-2 left-3">
            Toque una parte, o diga qué cambiar.
          </p>
        ) : (
          <div className="border-ink/14 absolute top-2 left-2 max-h-[calc(100%-1rem)] w-72 overflow-y-auto rounded-xl border bg-field p-2">
            <p className="font-semibold first-letter:uppercase">
              {spec?.name ?? partName(part, {})}
            </p>
            <PartCard doc={doc} id={id} part={part} disabled={disabled} onCommand={onCommand} />
            {repeat === undefined ? null : (
              <RepeatForm
                key={part}
                repeat={repeat}
                disabled={disabled}
                onRepeat={(along, count, gap) => {
                  const next = repeatPart(doc, id, part, along, count, gap);
                  if (next) change(next);
                  return next !== undefined;
                }}
              />
            )}
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button type="button" disabled={disabled} onClick={copy} className={BUTTON}>
                Copiar parte
              </button>
              <button type="button" disabled={disabled} onClick={remove} className={BUTTON}>
                Quitar parte
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
