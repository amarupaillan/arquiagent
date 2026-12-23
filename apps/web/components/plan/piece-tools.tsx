"use client";

import type { Command } from "@arquiagent/plan-contract";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "../ui/button";
import { distanceText, metres } from "./format";
import {
  ArrowIcon,
  CloseIcon,
  MeasureIcon,
  MoveIcon,
  SwapIcon,
  TrashIcon,
  TurnBackIcon,
  TurnIcon,
} from "./icons";
import { Keypad } from "./keypad";
import { type MeasureUnit, readMeasure } from "./measure-input";
import { isFloor, type Measure, type PieceInfo, type PieceState, STATE_NAMES } from "./pieces";

export type Tool = "move" | "measure" | "turn" | "replace";
type Direction = Extract<Command, { verb: "move_by" }>["direction"];

const STATES: PieceState[] = ["existing", "new", "demolish"];

/** Qué se puede hacer con cada tipo de pieza. */
export function toolsFor(info: PieceInfo): Tool[] {
  switch (info.kind) {
    case "equipment":
      return ["move", "measure", "turn", "replace"];
    case "element":
    case "soffit":
      return ["move", "measure", "turn"];
    case "wall":
    case "opening":
      return ["move", "measure"];
    case "service":
      return [
        "move",
        ...(info.measures.length > 0 ? (["measure"] as const) : []),
        ...(info.measures.length > 1 ? (["turn"] as const) : []),
      ];
    case "space":
      return ["measure"];
    case "level":
      return info.measures.length > 0 ? ["measure"] : [];
  }
}

/** Barra junto a lo elegido: qué es, en qué estado está y qué se le puede hacer. */
export function ActionStrip({
  info,
  disabled,
  onTool,
  onDelete,
  onState,
  onClose,
}: {
  info: PieceInfo;
  disabled: boolean;
  onTool: (tool: Tool) => void;
  onDelete: () => void;
  onState: (state: PieceState) => void;
  onClose: () => void;
}) {
  const tools = toolsFor(info);
  return (
    <div className="p-1.5">
      <div className="flex items-center gap-3 pl-2.5">
        <p className="min-w-0 flex-1">
          <span className="block max-w-72 truncate leading-tight font-semibold">{info.name}</span>
          <span className="text-ink-soft block text-base leading-tight">
            {info.assumed ? <span className="text-doubt font-medium">≈ supuesto · </span> : null}
            {info.size}
          </span>
        </p>
        <button
          type="button"
          aria-label="Soltar la pieza"
          onClick={onClose}
          className="text-ink-soft hover:bg-paper-deep hover:text-ink flex size-12 shrink-0 items-center justify-center rounded-lg"
        >
          <CloseIcon />
        </button>
      </div>
      <div className="flex">
        {tools.includes("move") ? (
          <StripButton label="Mover" disabled={disabled} onPress={() => onTool("move")}>
            <MoveIcon />
          </StripButton>
        ) : null}
        {tools.includes("measure") ? (
          <StripButton
            label={info.kind === "space" ? "Alto del cielo" : "Medida"}
            disabled={disabled}
            onPress={() => onTool("measure")}
          >
            <MeasureIcon />
          </StripButton>
        ) : null}
        {tools.includes("turn") ? (
          <StripButton label="Girar" disabled={disabled} onPress={() => onTool("turn")}>
            <TurnIcon />
          </StripButton>
        ) : null}
        {tools.includes("replace") ? (
          <StripButton label="Cambiar por…" disabled={disabled} onPress={() => onTool("replace")}>
            <SwapIcon />
          </StripButton>
        ) : null}
        {info.kind === "space" ? null : (
          <StripButton label="Borrar" disabled={disabled} onPress={onDelete}>
            <TrashIcon />
          </StripButton>
        )}
      </div>
      {isFloor(info.kind) ? null : (
        <div
          role="group"
          aria-label="Qué pasa con esta pieza en la obra"
          className="bg-paper-deep mt-1 flex rounded-lg p-0.5"
        >
          {STATES.map((state) => (
            <button
              key={state}
              type="button"
              aria-pressed={info.state === state}
              disabled={disabled}
              onClick={() => onState(state)}
              className={`min-h-12 flex-1 rounded-md px-3 text-base font-medium whitespace-nowrap ${
                info.state === state
                  ? "bg-sheet text-ink shadow-card"
                  : "text-ink-soft hover:text-ink"
              }`}
            >
              {STATE_NAMES[state]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StripButton({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPress}
      className="hover:bg-paper-deep flex min-h-15 min-w-19 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-base leading-tight font-medium whitespace-nowrap disabled:opacity-45"
    >
      {children}
      {label}
    </button>
  );
}

/** Marco de una tarjeta: título, pieza y cómo cerrarla. */
function Card({
  title,
  name,
  onClose,
  children,
}: {
  title: string;
  name: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="p-3">
      <div className="mb-2 flex items-center gap-3">
        <p className="min-w-0 flex-1 truncate">
          <span className="font-semibold">{title}</span>{" "}
          <span className="text-ink-soft">{name}</span>
        </p>
        <Button type="button" variant="outline" className="px-4" onClick={onClose}>
          Listo
        </Button>
      </div>
      {children}
    </div>
  );
}

export type SnapKind = "wall" | "corner" | "center";
const SNAPS: ReadonlyArray<[SnapKind, string]> = [
  ["wall", "Al muro"],
  ["corner", "A la esquina"],
  ["center", "Centrar con…"],
];

/** Correr una pieza: cuánto con el teclado y hacia dónde con las flechas. */
export function MovePad({
  info,
  low,
  magnet,
  disabled,
  onMove,
  onMagnet,
  onSnap,
  onClose,
}: {
  info: PieceInfo;
  /** Al arrastrar, se pega sola a los muros y a las piezas vecinas. */
  magnet: boolean;
  onMagnet: (on: boolean) => void;
  /** Más ancho y bajo, para cuando no cabe sin tapar la pieza. */
  low: boolean;
  disabled: boolean;
  onMove: (direction: Direction, mm: number) => void;
  onSnap: (kind: SnapKind) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const step =
    typed === "" ? { mm: 100, unit: "cm" as const } : readMeasure(typed, { current: 100 });
  const arrow = (direction: Direction, label: string, turn: number, place: string) => (
    <button
      type="button"
      aria-label={step ? `${label} ${distanceText(step.mm)}` : label}
      disabled={disabled || step === null}
      onClick={() => step && onMove(direction, step.mm)}
      className={`bg-ink hover:bg-ink/88 flex size-16 items-center justify-center rounded-xl text-white disabled:opacity-35 ${place}`}
    >
      <ArrowIcon turn={turn} />
    </button>
  );
  const snaps = (
    <div className={`flex flex-1 gap-2 ${low ? "flex-col" : ""}`}>
      {SNAPS.map(([kind, label]) => (
        <Button
          key={kind}
          type="button"
          variant="outline"
          disabled={disabled}
          className="min-h-14 flex-1 px-2"
          onClick={() => onSnap(kind)}
        >
          {label}
        </Button>
      ))}
      <Button
        type="button"
        variant={magnet ? "default" : "outline"}
        aria-pressed={magnet}
        className="min-h-14 flex-1 px-2"
        onClick={() => onMagnet(!magnet)}
      >
        {magnet ? "Imán puesto" : "Sin imán"}
      </Button>
    </div>
  );
  return (
    <Card title="Mover" name={info.name} onClose={onClose}>
      <div className="flex gap-4">
        <div className="flex flex-col items-center justify-between">
          <div className="grid grid-cols-3 grid-rows-3 gap-1.5">
            {arrow("up", "Hacia arriba", 0, "col-start-2 row-start-1")}
            {arrow("left", "Hacia la izquierda", -90, "col-start-1 row-start-2")}
            <output
              aria-live="polite"
              className="col-start-2 row-start-2 flex size-16 items-center justify-center text-center leading-tight font-semibold tabular-nums"
            >
              {step ? distanceText(step.mm) : "¿Cuánto?"}
            </output>
            {arrow("right", "Hacia la derecha", 90, "col-start-3 row-start-2")}
            {arrow("down", "Hacia abajo", 180, "col-start-2 row-start-3")}
          </div>
          <p className="text-ink-soft max-w-50 text-center text-base">
            {typed === ""
              ? "Escriba otra distancia, o toque una flecha."
              : "Ahora toque una flecha."}
          </p>
        </div>
        <Keypad value={typed} onChange={setTyped} />
        {low ? <div className="border-line flex w-36 border-l pl-4">{snaps}</div> : null}
      </div>
      {low ? null : <div className="border-line mt-3 border-t pt-3">{snaps}</div>}
    </Card>
  );
}

const UNITS: ReadonlyArray<[MeasureUnit, string]> = [
  ["m", "metros"],
  ["cm", "cm"],
];

/** Cambiar una medida. Lo que se va a hacer se lee completo antes de tocar "Cambiar". */
export function MeasurePad({
  title,
  name,
  measures,
  low = false,
  disabled,
  onChange,
  onClose,
}: {
  title: string;
  name: string;
  /** Más ancho y bajo, para cuando no cabe sin tapar la pieza. */
  low?: boolean;
  measures: ReadonlyArray<Pick<Measure, "label" | "mm" | "assumed">>;
  disabled: boolean;
  onChange: (index: number, mm: number) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState(0);
  const [typed, setTyped] = useState("");
  const [unit, setUnit] = useState<MeasureUnit | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const measure = measures[picked] ?? measures[0];
  const read = readMeasure(typed, { current: measure?.mm ?? null, unit });

  // En el computador se escribe directo. En el iPad el foco abriría su teclado encima del nuestro.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) field.current?.focus();
  }, [picked]);

  if (!measure) return null;
  const apply = (): void => {
    if (!read || disabled) return;
    onChange(picked, read.mm);
    setTyped("");
    setUnit(null);
  };
  return (
    <Card title={title} name={name} onClose={onClose}>
      <form
        className="flex gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <div className={low ? "flex gap-4 *:w-44" : "flex w-52 flex-col gap-2"}>
          {measures.length > 1 ? (
            <div role="group" aria-label="Qué medida" className="flex flex-col gap-1">
              {measures.map((item, index) => (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={index === picked}
                  onClick={() => {
                    setPicked(index);
                    setTyped("");
                  }}
                  className={`flex min-h-12 items-center justify-between gap-2 rounded-lg px-3 text-left text-base font-medium ${
                    index === picked ? "bg-paper-deep" : "text-ink-soft hover:bg-paper"
                  }`}
                >
                  {item.label}
                  <MeasureValue measure={item} />
                </button>
              ))}
            </div>
          ) : (
            <p className="flex min-h-12 items-center justify-between gap-2 px-1 text-base font-medium">
              {measure.label}
              <MeasureValue measure={measure} />
            </p>
          )}
          <div className="mt-auto flex flex-col gap-2">
            <label>
              <span className="sr-only">{`${measure.label} nuevo`}</span>
              <input
                ref={field}
                value={typed}
                inputMode="none"
                autoComplete="off"
                placeholder="Nueva medida"
                onChange={(event) => setTyped(event.target.value)}
                className="border-input bg-paper placeholder:text-ink-soft focus-visible:outline-ring h-14 w-full rounded-lg border px-3 text-2xl font-semibold tabular-nums placeholder:text-lg placeholder:font-normal focus-visible:bg-white focus-visible:outline-3 focus-visible:outline-offset-1"
              />
            </label>
            <div
              role="group"
              aria-label="En qué está"
              className="bg-paper-deep flex rounded-lg p-0.5"
            >
              {UNITS.map(([value, label]) => {
                const active = (read?.unit ?? unit) === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setUnit(value)}
                    className={`min-h-12 flex-1 rounded-md text-base font-medium ${
                      active ? "bg-sheet shadow-card" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <Button type="submit" size="lg" disabled={disabled || read === null} className="px-3">
              {read ? `Dejar en ${metres(read.mm)} m` : typed === "" ? "Cambiar" : "No entiendo"}
            </Button>
          </div>
        </div>
        <div className="flex flex-col justify-end">
          <Keypad value={typed} onChange={setTyped} />
        </div>
      </form>
    </Card>
  );
}

function MeasureValue({ measure }: { measure: Pick<Measure, "mm" | "assumed"> }) {
  if (measure.mm === null) return <span className="text-doubt">falta</span>;
  return (
    <span className={`tabular-nums ${measure.assumed ? "text-doubt" : "text-ink"}`}>
      {measure.assumed ? "≈ " : ""}
      {metres(measure.mm)}
    </span>
  );
}

const TURNS = [
  { by: -90, label: "90° a la izquierda" },
  { by: 90, label: "90° a la derecha" },
  { by: -45, label: "45° a la izquierda" },
  { by: 45, label: "45° a la derecha" },
] as const;

/** Lo que falta girar para quedar en `wanted`, por el lado corto. */
export const turnTo = (wanted: number, now: number): number =>
  ((((wanted - now + 180) % 360) + 360) % 360) - 180;

export function TurnPad({
  info,
  angle,
  disabled,
  onTurn,
  onClose,
}: {
  info: PieceInfo;
  /** Giro que tiene ahora. null: esta pieza no lo guarda. */
  angle: number | null;
  disabled: boolean;
  onTurn: (degrees: number) => void;
  onClose: () => void;
}) {
  return (
    <Card title="Girar" name={info.name} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        {TURNS.map(({ by, label }) => (
          <Button
            key={by}
            type="button"
            variant="outline"
            disabled={disabled}
            className="min-h-16 justify-start px-4"
            onClick={() => onTurn(by)}
          >
            {by < 0 ? <TurnBackIcon /> : <TurnIcon />}
            {label}
          </Button>
        ))}
      </div>
      {angle === null ? null : <ExactTurn angle={angle} disabled={disabled} onTurn={onTurn} />}
    </Card>
  );
}

/** El giro escrito, en grados: 0 es de frente hacia abajo del plano y crece como el reloj. */
function ExactTurn({
  angle,
  disabled,
  onTurn,
}: {
  angle: number;
  disabled: boolean;
  onTurn: (degrees: number) => void;
}) {
  const [typed, setTyped] = useState("");
  const now = Math.round((((angle % 360) + 360) % 360) * 10) / 10;
  const wanted = /^\s*-?\d{1,3}([.,]\d)?\s*°?\s*$/.test(typed)
    ? Number.parseFloat(typed.replace(",", "."))
    : null;
  return (
    <form
      className="mt-3 flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (wanted === null || disabled) return;
        const by = turnTo(wanted, angle);
        if (by !== 0) onTurn(by);
        setTyped("");
      }}
    >
      <label className="flex flex-1 items-center gap-2 text-base font-medium">
        Ángulo exacto
        <input
          value={typed}
          inputMode="decimal"
          autoComplete="off"
          placeholder={`${String(now).replace(".", ",")}°`}
          onChange={(event) => setTyped(event.target.value)}
          className="border-input bg-paper placeholder:text-ink-soft focus-visible:outline-ring h-14 w-24 min-w-0 flex-1 rounded-lg border px-3 text-lg tabular-nums focus-visible:bg-white focus-visible:outline-3 focus-visible:outline-offset-1"
        />
      </label>
      <Button type="submit" size="lg" disabled={disabled || wanted === null}>
        Girar
      </Button>
    </form>
  );
}

const COMMON = [
  "Mesón de acero",
  "Cocina 4 platos",
  "Horno",
  "Refrigerador",
  "Lavaplatos",
  "Campana",
] as const;

export function ReplacePad({
  info,
  disabled,
  onReplace,
  onClose,
}: {
  info: PieceInfo;
  disabled: boolean;
  onReplace: (label: string) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState("");
  return (
    <Card title="Cambiar por…" name={info.name} onClose={onClose}>
      <div className="grid w-104 max-w-full grid-cols-2 gap-2">
        {COMMON.map((name) => (
          <Button
            key={name}
            type="button"
            variant="outline"
            disabled={disabled}
            className="min-h-14 justify-start px-4"
            onClick={() => onReplace(name)}
          >
            {name}
          </Button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (label.trim()) onReplace(label.trim());
        }}
      >
        <label className="flex-1">
          <span className="sr-only">Otro equipo</span>
          <input
            value={label}
            maxLength={120}
            autoComplete="off"
            placeholder="Otro: escriba el nombre"
            onChange={(event) => setLabel(event.target.value)}
            className="border-input bg-paper placeholder:text-ink-soft focus-visible:outline-ring h-14 w-full rounded-lg border px-3 text-lg focus-visible:bg-white focus-visible:outline-3 focus-visible:outline-offset-1"
          />
        </label>
        <Button type="submit" size="lg" disabled={disabled || label.trim() === ""}>
          Cambiar
        </Button>
      </form>
    </Card>
  );
}
