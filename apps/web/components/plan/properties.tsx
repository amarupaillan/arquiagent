"use client";

import { isLocked } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import { type Doc, type Drawing, type Gap, isDoubtfulFurniture } from "@arquiagent/plan-core";
import type { FinishOp } from "@arquiagent/scene-core";
import { lazy, Suspense, useMemo } from "react";

import { ComponentSheet } from "./component-sheet";
import { Field, NumberField, Section } from "./fields";
import { distanceText } from "./format";
import { CloseIcon, MoveIcon, SwapIcon, TrashIcon, TurnBackIcon, TurnIcon } from "./icons";
import { atGap, gapLabel } from "./move/hand";
import { type Tool, toolsFor, turnTo } from "./piece-tools";
import {
  describePiece,
  type PieceInfo,
  type PieceKind,
  piecesOf,
  type PieceState,
  STATE_NAMES,
} from "./pieces";
import { squareMetres } from "./plan-view";
import { isEquipment, isFurniture } from "./say";

interface PropertiesProps {
  doc: Doc;
  /** null: todavía no hay nada dibujado. */
  drawing: Drawing | null;
  selected: string | null;
  /** Distancias a lo que rodea a lo elegido. */
  gaps: readonly Gap[];
  /** Se está guardando, no hay permiso o se mira otra versión. */
  disabled: boolean;
  /** La lista de piezas se lee, pero no elige. */
  onlyList: boolean;
  onCommand: (command: Command) => void;
  onTool: (tool: Tool) => void;
  onPick: (id: string | null) => void;
  planId: string;
  /** Pone o saca terminaciones, y dice qué hizo. */
  onFinish: (ops: readonly FinishOp[], said: string) => void;
  /** Abre la pieza sola. Sin dato: no se puede desde aquí. */
  onDesign?: ((id: string) => void) | undefined;
}

// Sale de las mismas superficies que dibuja la maqueta: se trae recién al abrir Propiedades.
const Made = lazy(() => import("../scene/made-of").then((m) => ({ default: m.MadeOf })));
const Nameless = lazy(() =>
  import("../scene/made-of").then((m) => ({ default: m.NamelessSpaces })),
);

/** Todo lo de la pieza elegida en números. Sin nada elegido, el plano y la lista de sus piezas. */
export function Properties(props: PropertiesProps) {
  const { doc, selected, drawing } = props;
  const info = selected === null ? null : describePiece(doc, selected);
  if (selected !== null && info) {
    return <PieceSheet key={selected} {...props} id={selected} info={info} />;
  }
  if (!drawing) {
    return (
      <p className="text-ink-soft p-3.5">Cuando el plano esté dibujado, aquí van sus medidas.</p>
    );
  }
  return <PlanSheet {...props} drawing={drawing} onPick={props.onlyList ? null : props.onPick} />;
}

const STATES: PieceState[] = ["existing", "new", "demolish"];
const ACTION =
  "border-ink/12 hover:bg-white flex min-h-10 pointer-coarse:min-h-12 items-center justify-center gap-1.5 rounded-lg border bg-white/80 px-3 text-base font-medium whitespace-nowrap disabled:opacity-40";

function PieceSheet({
  doc,
  id,
  info,
  gaps,
  disabled,
  onCommand,
  onTool,
  onPick,
  planId,
  onFinish,
  onDesign,
}: PropertiesProps & { id: string; info: PieceInfo }) {
  const tools = toolsFor(info);
  const equipment = doc.equipment[id];
  const angle = doc.equipment[id]?.rotation ?? null;
  const shown = angle === null ? null : Math.round((((angle % 360) + 360) % 360) * 10) / 10;
  return (
    <div className="px-3 pb-3">
      <div className="flex items-center gap-2 pt-1 pb-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl leading-tight font-semibold break-words">{info.name}</h2>
          <p className="text-ink-soft text-base">
            {info.assumed ? <span className="text-doubt font-medium">≈ supuesto · </span> : null}
            {info.size}
          </p>
        </div>
        <button
          type="button"
          aria-label="Soltar la pieza"
          onClick={() => onPick(null)}
          className="text-ink-soft hover:bg-ink/6 hover:text-ink flex size-12 shrink-0 items-center justify-center rounded-lg"
        >
          <CloseIcon />
        </button>
      </div>
      {/* En el iPad vertical el panel es ancho y bajo: las secciones van de a dos. */}
      <div className="sm:max-lg:grid sm:max-lg:grid-cols-2 sm:max-lg:gap-x-5">
        {info.measures.length > 0 ? (
          <Section title={info.kind === "space" ? "Cielo" : "Medidas"}>
            <div className="grid grid-cols-2 gap-1.5">
              {info.measures.map((measure) => (
                <NumberField
                  key={measure.name}
                  label={measure.label}
                  mm={measure.mm}
                  assumed={measure.assumed}
                  disabled={disabled}
                  onChange={(mm) =>
                    onCommand(
                      measure.name === "ceiling"
                        ? { verb: "set_ceiling", space_id: id, h: mm }
                        : { verb: "resize", id, dimension: measure.name, mm },
                    )
                  }
                />
              ))}
            </div>
          </Section>
        ) : null}
        <Suspense fallback={null}>
          <Made
            planId={planId}
            doc={doc}
            id={id}
            space={info.kind === "space"}
            disabled={disabled}
            onFinish={onFinish}
            onCommand={onCommand}
          />
        </Suspense>
        {gaps.length > 0 ? (
          <Section title="Distancia a lo más cercano">
            <div className="grid grid-cols-2 gap-1.5">
              {[...gaps].sort(bySide).map((gap) => (
                <NumberField
                  key={`${gap.dir.x} ${gap.dir.y}`}
                  label={sideOf(gap)}
                  name={`${sideOf(gap)}: ${gapLabel(doc, gap)}`}
                  mm={gap.mm}
                  zero
                  disabled={disabled}
                  onChange={(mm) => {
                    const command = atGap(doc, id, gap, mm);
                    if (command) onCommand(command);
                  }}
                />
              ))}
            </div>
          </Section>
        ) : null}
        {onDesign && equipment && !isLocked(equipment) ? (
          <Section title="Diseñar">
            <button type="button" onClick={() => onDesign(id)} className={ACTION}>
              Editar pieza
            </button>
          </Section>
        ) : null}
        <ComponentSheet
          doc={doc}
          id={id}
          disabled={disabled}
          onCommand={onCommand}
          onPick={onPick}
        />
        {tools.includes("turn") ? (
          <Section title="Giro">
            <div className="grid grid-cols-2 gap-1.5">
              {angle === null || shown === null ? null : (
                <div className="col-span-2">
                  <Field
                    label="Ángulo"
                    unit="°"
                    value={String(shown).replace(".", ",")}
                    disabled={disabled}
                    onCommit={(text) => {
                      if (!/^\s*-?\d{1,3}([.,]\d)?\s*°?\s*$/.test(text)) return false;
                      const by = turnTo(Number.parseFloat(text.replace(",", ".")), angle);
                      if (by !== 0) onCommand({ verb: "rotate", id, by_deg: by });
                      return true;
                    }}
                  />
                </div>
              )}
              {([-90, 90] as const).map((by_deg) => (
                <button
                  key={by_deg}
                  type="button"
                  disabled={disabled}
                  aria-label={`Girar 90° a la ${by_deg < 0 ? "izquierda" : "derecha"}`}
                  onClick={() => onCommand({ verb: "rotate", id, by_deg })}
                  className={ACTION}
                >
                  {by_deg < 0 ? <TurnBackIcon /> : <TurnIcon />}
                  90°
                </button>
              ))}
            </div>
          </Section>
        ) : null}
        {doc.equipment[id]?.group === undefined ? null : (
          <Section title="¿Qué es?">
            <div className="flex flex-wrap gap-1.5">
              {isDoubtfulFurniture(doc, id) ? (
                <button
                  type="button"
                  disabled={disabled}
                  className={ACTION}
                  onClick={() => onCommand(isFurniture(id))}
                >
                  Es un mueble
                </button>
              ) : null}
              <button
                type="button"
                disabled={disabled}
                className={ACTION}
                onClick={() => onCommand(isEquipment(id))}
              >
                Es un equipo
              </button>
            </div>
          </Section>
        )}
        {info.kind === "space" ? null : (
          <Section title="En la obra">
            <div role="group" aria-label="Qué pasa con esta pieza en la obra" className="seg">
              {STATES.map((state) => (
                <button
                  key={state}
                  type="button"
                  aria-pressed={info.state === state}
                  disabled={disabled}
                  onClick={() => onCommand({ verb: "set_state", id, state })}
                  className="flex-1 disabled:opacity-50"
                >
                  {STATE_NAMES[state]}
                </button>
              ))}
            </div>
          </Section>
        )}
      </div>
      {info.kind === "space" ? null : (
        <div className="border-ink/8 flex flex-wrap gap-1.5 border-t pt-3">
          {tools.includes("move") ? (
            <button
              type="button"
              disabled={disabled}
              className={ACTION}
              onClick={() => onTool("move")}
            >
              <MoveIcon />
              Mover
            </button>
          ) : null}
          {tools.includes("replace") ? (
            <button
              type="button"
              disabled={disabled}
              className={ACTION}
              onClick={() => onTool("replace")}
            >
              <SwapIcon />
              Cambiar
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            className={`${ACTION} text-redline`}
            onClick={() => onCommand({ verb: "delete", id })}
          >
            <TrashIcon />
            Borrar
          </button>
        </div>
      )}
    </div>
  );
}

/** Hacia qué lado del plano mide, si va derecho. */
function sideOf({ dir }: Gap): string {
  if (dir.x < -0.99) return "Izquierda";
  if (dir.x > 0.99) return "Derecha";
  if (dir.y < -0.99) return "Arriba";
  if (dir.y > 0.99) return "Abajo";
  return `${dir.y < 0 ? "Arriba" : "Abajo"} ${dir.x < 0 ? "izq." : "der."}`;
}

const SIDES = ["Izquierda", "Derecha", "Arriba", "Abajo"];
const bySide = (a: Gap, b: Gap): number => SIDES.indexOf(sideOf(a)) - SIDES.indexOf(sideOf(b));

const GROUPS: ReadonlyArray<[string, readonly PieceKind[]]> = [
  ["Equipos", ["equipment"]],
  ["Puertas y ventanas", ["opening"]],
  ["Pilares, ductos y cenefas", ["element", "soffit"]],
  ["Muros", ["wall"]],
  ["Recintos", ["space"]],
];

function PlanSheet({
  doc,
  drawing,
  onPick,
  planId,
  disabled,
  onFinish,
  onCommand,
}: Omit<PropertiesProps, "drawing" | "onPick"> & {
  drawing: Drawing;
  onPick: ((id: string) => void) | null;
}) {
  const pieces = useMemo(() => piecesOf(doc, drawing), [doc, drawing]);
  const area = drawing.rooms.reduce((sum, room) => sum + room.area_m2, 0);
  const ceiling = doc.level.ceiling_h;
  const facts = [
    ["Superficie", area > 0 ? squareMetres(area) : "Sin cerrar"],
    ["Cielo", ceiling === undefined ? "Falta" : distanceText(ceiling)],
    ["Equipos", String(drawing.equipment.length)],
  ] as const;
  return (
    <div className="px-3 pt-1 pb-3">
      <dl className="grid grid-cols-3 gap-1.5">
        {facts.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-white/75 px-2.5 py-2">
            <dt className="text-ink-soft text-sm">{label}</dt>
            <dd className="text-xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="sm:max-lg:columns-2 sm:max-lg:gap-5">
        {GROUPS.map(([title, kinds]) => {
          const mine = pieces.filter((piece) => kinds.includes(piece.kind));
          if (mine.length === 0) return null;
          return (
            <section key={title} aria-label={title} className="break-inside-avoid pt-3">
              <h3 className="text-ink-soft flex justify-between px-1 pb-0.5 text-sm">
                {title} <span>{mine.length}</span>
              </h3>
              <ul>
                {mine.map((piece) => {
                  const info = describePiece(doc, piece.id);
                  return info ? (
                    <li key={piece.id}>
                      <button
                        type="button"
                        disabled={onPick === null}
                        onClick={() => onPick?.(piece.id)}
                        className="enabled:hover:bg-ink/5 flex min-h-10 w-full items-center gap-2 rounded-lg px-1.5 text-left pointer-coarse:min-h-12"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium">{info.name}</span>
                        <span
                          className={`shrink-0 text-sm ${info.assumed ? "text-doubt" : "text-ink-soft"}`}
                        >
                          {info.assumed ? "≈ " : ""}
                          {info.size}
                        </span>
                      </button>
                    </li>
                  ) : null;
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <Suspense fallback={null}>
        <Nameless
          planId={planId}
          doc={doc}
          disabled={disabled}
          onFinish={onFinish}
          onCommand={onCommand}
        />
      </Suspense>
    </div>
  );
}
