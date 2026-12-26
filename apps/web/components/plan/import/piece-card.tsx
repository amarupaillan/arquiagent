"use client";

import { useId, useState } from "react";

import { isGrouped, isNamed, type OpeningKind } from "../../../lib/imports/changes";
import type { ImportPiece } from "../../../lib/imports/contract";
import { kindName } from "../../../lib/imports/tell";
import { Button } from "../../ui/button";
import { CloseIcon } from "../icons";
import { NameChips } from "./name-chips";
import { FIELD } from "./scale-panel";

const OPENINGS: ReadonlyArray<readonly [OpeningKind, string]> = [
  ["door", "Puerta"],
  ["window", "Ventana"],
  ["pass", "Paso"],
];

/** Lo que se tocó: su nombre, qué es y quitarlo. Se monta de nuevo con cada pieza. */
export function PieceCard({
  piece,
  size,
  doubtful,
  alike,
  undrawn,
  names,
  onName,
  onType,
  onEquipment,
  onCheck,
  onRemove,
  onClose,
}: {
  piece: ImportPiece;
  size: string | null;
  /** Falta que la persona lo mire. */
  doubtful: boolean;
  /** Cuántas otras piezas llevan su mismo código: el nombre les sirve a todas. */
  alike: number;
  /** En cuántos lugares está su código sin un dibujo. */
  undrawn: number;
  /** Nombres para elegir de un toque. */
  names: readonly string[];
  onName: (name: string) => void;
  onType: (type: OpeningKind) => void;
  /** No es un mueble: es un equipo. */
  onEquipment: () => void;
  onCheck: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(piece.name);
  const field = useId();
  const named = isNamed(piece.kind);
  const opening = OPENINGS.some(([type]) => type === piece.kind);
  const fresh = name.trim() !== "" && name.trim() !== piece.name;

  return (
    <section
      aria-label="Lo que tocó"
      className="bg-sheet shadow-card space-y-3 rounded-xl p-3 sm:p-4"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold break-words">
            {piece.name || kindName(piece.kind)}
          </h2>
          {size ? <p className="text-ink-soft">{size}</p> : null}
          {doubtful ? (
            <p className="text-doubt mt-1">Por revisar: {piece.why || "no estoy seguro"}</p>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          className="hover:bg-paper-deep -mt-1 -mr-1 flex size-12 shrink-0 items-center justify-center rounded-lg"
        >
          <CloseIcon />
        </button>
      </div>
      {named ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (fresh) onName(name);
          }}
        >
          <div className="min-w-48 flex-1">
            <label htmlFor={field} className="mb-1 block font-medium">
              Nombre
            </label>
            <input
              id={field}
              value={name}
              maxLength={120}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
              className={FIELD}
            />
          </div>
          <Button type="submit" disabled={!fresh}>
            Cambiar nombre
          </Button>
          {alike > 0 ? (
            <p className="text-ink-soft w-full">
              {alike === 1
                ? "Hay otro equipo con el mismo código: le pondré el mismo nombre."
                : `Hay otros ${alike} equipos con el mismo código: les pondré el mismo nombre.`}
            </p>
          ) : null}
          {doubtful && undrawn > 0 ? (
            <p className="text-ink-soft w-full">
              {undrawn === 1
                ? "En otro lugar está el código sin su dibujo: ahí lo pondré de 60 × 60 cm, por revisar."
                : `En otros ${undrawn} lugares está el código sin su dibujo: ahí lo pondré de 60 × 60 cm, por revisar.`}
            </p>
          ) : null}
        </form>
      ) : null}
      {doubtful && piece.kind === "equipment" ? <NameChips names={names} onPick={onName} /> : null}
      {opening ? (
        <div role="group" aria-label="Qué es" className="flex flex-wrap gap-2">
          {OPENINGS.map(([type, label]) => (
            <Button
              key={type}
              type="button"
              variant={piece.kind === type ? "default" : "outline"}
              aria-pressed={piece.kind === type}
              onClick={() => {
                if (piece.kind !== type) onType(type);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {doubtful ? (
          <Button type="button" variant="outline" onClick={onCheck}>
            {alike > 0 ? "Están bien así" : "Está bien así"}
          </Button>
        ) : null}
        {isGrouped(piece.kind) ? (
          <Button type="button" variant="outline" onClick={onEquipment}>
            Es un equipo
          </Button>
        ) : null}
        <Button type="button" variant="outline" className="text-redline" onClick={onRemove}>
          Quitar
        </Button>
      </div>
      {piece.kind === "wall" ? (
        <p className="text-ink-soft">Si quita un muro, se van también sus puertas y ventanas.</p>
      ) : null}
    </section>
  );
}
