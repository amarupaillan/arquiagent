"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { ItemFile } from "../../lib/library/intake/keep";
import {
  pathOf,
  type PlanSymbol,
  symbolOf,
  type Turn,
  unitFor,
  type Views,
} from "../../lib/library/symbol";
import type { Dims } from "../../lib/library/types";
import { Panel } from "../menu/parts";
import { ask } from "../plan/request";
import { ActButton, Notice } from "./parts";

interface Found extends Views {
  file: string;
  dims: Dims;
  likely: { view: number; turn: Turn } | null;
}
interface Pick {
  view: number;
  turn: Turn;
}

const cm = (mm: number): string => (Math.round(mm) / 10).toLocaleString("es-CL");
const nameOf = ({ w, d }: { w: number; d: number }): string => `${cm(w)} x ${cm(d)} cm`;

/** El dibujo del equipo visto desde arriba: el que tiene, y cómo elegirlo de un DWG o un DXF plano. */
export function SymbolPanel({
  product,
  dims,
  drawings,
  symbol: first,
  canChoose,
}: {
  product: string;
  dims: Dims | null;
  /** Los dibujos planos que se trajeron para él. */
  drawings: readonly ItemFile[];
  symbol: PlanSymbol | null;
  canChoose: boolean;
}) {
  const router = useRouter();
  const [symbol, setSymbol] = useState(first);
  const [found, setFound] = useState<Found | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const path = `/api/libreria/${product}/simbolo`;

  if (symbol === null && (drawings.length === 0 || !canChoose)) return null;

  const open = async (file: string): Promise<void> => {
    setBusy(file);
    setProblem(null);
    const reply = await ask<Omit<Found, "file">>(`${path}?archivo=${file}`);
    setBusy(null);
    if (!reply.ok) return setProblem(reply.message);
    setFound({ ...reply.data, file });
    setPick(reply.data.likely);
  };
  const save = async (choice: Pick, file: string): Promise<void> => {
    setBusy("save");
    setProblem(null);
    const reply = await ask<{ symbol: PlanSymbol }>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file, ...choice }),
    });
    setBusy(null);
    if (!reply.ok) return setProblem(reply.message);
    setSymbol(reply.data.symbol);
    setFound(null);
    setPick(null);
    router.refresh();
  };

  return (
    <Panel title="Dibujo en planta">
      <div className="space-y-3 px-3.5 pb-3.5">
        {found ? (
          <Choose
            found={found}
            pick={pick}
            busy={busy !== null}
            onPick={setPick}
            onSave={(choice) => void save(choice, found.file)}
            onClose={() => setFound(null)}
          />
        ) : (
          <>
            {symbol ? (
              <>
                <Drawing symbol={symbol} label="El equipo visto desde arriba" />
                <p className="text-ink-soft text-sm">
                  {nameOf(symbol)}, visto desde arriba, con el frente hacia abajo. Queda guardado en
                  su ficha; en los planos todavía se dibuja como un rectángulo.
                </p>
              </>
            ) : (
              <p className="text-ink-soft">
                {dims
                  ? "Elija, entre las vistas que trae su dibujo, la de arriba."
                  : "Para elegirlo, primero complete las medidas del equipo."}
              </p>
            )}
            {canChoose && dims
              ? drawings.map(({ id, file, format }) => (
                  <ActButton key={id} disabled={busy !== null} onClick={() => void open(id)}>
                    <span className="break-all">
                      {busy === id
                        ? "Leyendo el dibujo…"
                        : `${symbol ? "Cambiarlo con" : "Ver las vistas de"} ${file || format.toUpperCase()}`}
                    </span>
                  </ActButton>
                ))
              : null}
          </>
        )}
        {problem ? (
          <Notice tone="bad" alert>
            {problem}
          </Notice>
        ) : null}
      </div>
    </Panel>
  );
}

function Choose({
  found: { unit, views, dims, likely },
  pick,
  busy,
  onPick,
  onSave,
  onClose,
}: {
  found: Found;
  pick: Pick | null;
  busy: boolean;
  onPick: (pick: Pick) => void;
  onSave: (pick: Pick) => void;
  onClose: () => void;
}) {
  const view = pick ? views[pick.view] : undefined;
  const mm = pick && view ? unitFor(view, unit, pick.turn, dims) : null;
  const shown = pick && view ? symbolOf(view, mm ?? unit ?? 1, pick.turn) : null;
  return (
    <>
      <p>
        ¿Cuál es la vista desde arriba? El equipo mide {nameOf(dims)} de ancho y fondo.
        {likely ? " Marqué la única que calza." : ""}
      </p>
      <ul className="grid grid-cols-3 gap-2">
        {views.map((one, at) => (
          <li key={at}>
            <button
              type="button"
              aria-pressed={pick?.view === at}
              aria-label={`Vista ${at + 1}`}
              onClick={() => onPick({ view: at, turn: likely?.view === at ? likely.turn : 0 })}
              className="border-line aria-pressed:border-ink focus-visible:outline-ring w-full rounded-lg border-2 p-1 focus-visible:outline-3"
            >
              <Drawing symbol={symbolOf(one, 1, 0)} />
            </button>
          </li>
        ))}
      </ul>
      {pick && shown ? (
        <>
          <Drawing symbol={shown} label="La vista elegida" />
          <p className="text-center text-sm">Frente del equipo (hacia abajo)</p>
          {mm === null ? (
            <Notice tone="doubt">
              No calza con las medidas del equipo. Gírela, elija otra vista, o revise las medidas.
            </Notice>
          ) : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {pick ? (
          <>
            <ActButton
              look="dark"
              disabled={busy || mm === null}
              onClick={() => {
                onSave(pick);
              }}
            >
              {busy ? "Guardando…" : "Usar esta vista"}
            </ActButton>
            <ActButton
              disabled={busy}
              onClick={() => onPick({ ...pick, turn: ((pick.turn + 1) % 4) as Turn })}
            >
              Girar
            </ActButton>
          </>
        ) : null}
        <ActButton disabled={busy} onClick={onClose}>
          Dejarlo
        </ActButton>
      </div>
    </>
  );
}

function Drawing({ symbol: { w, d, lines }, label }: { symbol: PlanSymbol; label?: string }) {
  const side = Math.max(w, d) * 1.06;
  return (
    <svg
      viewBox={`${-side / 2} ${-side / 2} ${side} ${side}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="text-ink mx-auto aspect-square max-h-72 w-full"
    >
      <path
        d={pathOf(lines)}
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
