"use client";

import type { Command } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import { type ComponentProps, useState } from "react";

import type { DimEdit } from "./dim-target";
import { Floating } from "./floating";
import type { Box } from "./geometry";
import {
  ActionStrip,
  MeasurePad,
  MovePad,
  ReplacePad,
  type SnapKind,
  type Tool,
  TurnPad,
} from "./piece-tools";
import { describePiece } from "./pieces";
import { shapeFor } from "./placement";
import type { Placing } from "./plan-canvas";

/** Número que se tocó en el plano, y dónde estaba en ese momento. */
export interface TouchedDim {
  edit: DimEdit;
  /** null: junto a la pieza, que es lo que se va a mover. */
  at: Box | null;
}

interface PieceCardsProps {
  doc: Doc;
  selected: string | null;
  tool: Tool | null;
  dim: TouchedDim | null;
  place: Placing;
  disabled: boolean;
  /** Se propone: queda en azul hasta que diga que está bien. */
  onCommand: (command: Command) => void;
  onTool: (tool: Tool | null) => void;
  onSnap: (id: string, kind: SnapKind) => void;
  /**
   * Con lo de la pieza a la vista en el panel, aquí solo van los teclados. `phone`: en el teléfono el
   * panel está recogido, y ahí sí hace falta.
   */
  strip: "always" | "phone" | "never";
  magnet: boolean;
  onMagnet: (on: boolean) => void;
  /** Cierra todo y suelta la pieza. */
  onClose: () => void;
}

/** La tarjeta que corresponde a lo elegido: qué se puede hacer con la pieza, o el teclado. */
export function PieceCards(props: PieceCardsProps) {
  const { doc, selected, tool, dim, place, disabled, onCommand, onTool, onClose } = props;
  if (dim) {
    const { id, label, current, command } = dim.edit;
    const at = dim.at ?? place.boxOf(id);
    if (!at) return null;
    return (
      <Floating key="dim" beside={at} frame={place.frame} hold label={label}>
        <ShapedMeasure
          at={at}
          frame={place.frame}
          title={dim.edit.title ?? "Medida"}
          name={describePiece(doc, id)?.name ?? ""}
          measures={[{ label, mm: current, assumed: false }]}
          disabled={disabled}
          onChange={(_, mm) => onCommand(command(mm))}
          onClose={onClose}
        />
      </Floating>
    );
  }
  const info = selected === null ? null : describePiece(doc, selected);
  const box = selected === null ? null : place.boxOf(selected);
  if (selected === null || !info || !box) return null;
  if (tool === null && props.strip === "never") return null;
  const id = selected;
  const back = (): void => onTool(null);

  return (
    <Floating
      key={`${id}-${tool ?? "strip"}`}
      beside={box}
      frame={place.frame}
      hold={tool !== null}
      className={tool === null && props.strip === "phone" ? "sm:hidden" : ""}
      label={info.name}
    >
      {tool === "move" ? (
        <ShapedMove
          at={box}
          frame={place.frame}
          info={info}
          disabled={disabled}
          onMove={(direction, mm) => onCommand({ verb: "move_by", id, direction, mm })}
          onSnap={(kind) => props.onSnap(id, kind)}
          magnet={props.magnet}
          onMagnet={props.onMagnet}
          onClose={back}
        />
      ) : tool === "measure" ? (
        <ShapedMeasure
          at={box}
          frame={place.frame}
          title={info.kind === "space" ? "Cielo" : "Medidas"}
          name={info.name}
          measures={info.measures}
          disabled={disabled}
          onChange={(index, mm) => {
            const measure = info.measures[index];
            if (!measure) return;
            onCommand(
              measure.name === "ceiling"
                ? { verb: "set_ceiling", space_id: id, h: mm }
                : { verb: "resize", id, dimension: measure.name, mm },
            );
          }}
          onClose={back}
        />
      ) : tool === "turn" ? (
        <TurnPad
          info={info}
          angle={doc.equipment[id]?.rotation ?? null}
          disabled={disabled}
          onTurn={(by_deg) => onCommand({ verb: "rotate", id, by_deg })}
          onClose={back}
        />
      ) : tool === "replace" ? (
        <ReplacePad
          info={info}
          disabled={disabled}
          onReplace={(label) => {
            onCommand({ verb: "replace", id, label });
            onTool(null);
          }}
          onClose={back}
        />
      ) : (
        <ActionStrip
          info={info}
          disabled={disabled}
          onTool={onTool}
          onDelete={() => onCommand({ verb: "delete", id })}
          onState={(state) => onCommand({ verb: "set_state", id, state })}
          onClose={onClose}
        />
      )}
    </Floating>
  );
}

type Placed = { at: Box; frame: Placing["frame"] };

/** La forma se elige al abrir y no cambia mientras se corre la pieza: las teclas no se mueven. */
function useLow({ at, frame }: Placed): boolean {
  const [low] = useState(() => shapeFor(at, frame) === "low");
  return low;
}
function ShapedMove({ at, frame, ...pad }: Omit<ComponentProps<typeof MovePad>, "low"> & Placed) {
  return <MovePad {...pad} low={useLow({ at, frame })} />;
}
function ShapedMeasure({
  at,
  frame,
  ...pad
}: Omit<ComponentProps<typeof MeasurePad>, "low"> & Placed) {
  return <MeasurePad {...pad} low={useLow({ at, frame })} />;
}
