"use client";

import { groupOf } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import {
  type Doc,
  type FormField,
  type FormNode,
  materialWords,
  type PieceForm,
  pieceForm,
} from "@arquiagent/plan-core";
import { MATERIALS, materialOf, pieceParts } from "@arquiagent/scene-core";
import { type ReactNode, useMemo, useState } from "react";

import { otherModels } from "../../lib/library/locked";
import type { Product } from "../../lib/library/types";
import { dimsText } from "../library/say";
import { Field, NumberField, Section } from "./fields";
import { ask } from "./request";

interface ComponentSheetProps {
  doc: Doc;
  id: string;
  disabled: boolean;
  onCommand: (command: Command) => void;
  onPick: (id: string) => void;
}

/**
 * De qué está hecha la pieza, parte por parte y sin IA. Cada cambio es la misma orden que arma el
 * asistente. Un producto de marca se lee y se cambia por otro, pero no se toca.
 */
export function ComponentSheet(props: ComponentSheetProps) {
  const { doc, id, disabled, onCommand, onPick } = props;
  const form = useMemo(() => formOf(doc, id), [doc, id]);
  if (form === null) return null;
  const isWall = Object.hasOwn(doc.walls, id);
  const shared = { disabled, locked: form.locked, wall: isWall, onCommand, onPick };
  return (
    <Section title="Partes">
      {form.locked ? (
        <p className="text-ink-soft mb-1.5 text-base">
          Es un producto de marca: viene así de fábrica y no se modifica. Puede cambiarlo por otro
          modelo.
        </p>
      ) : (
        <Fields of="Toda la pieza" fields={form.fields} {...shared} />
      )}
      {form.nodes.map((node) => (
        <Node key={node.id} node={node} {...shared} />
      ))}
      {doc.equipment[id] ? <Models key={id} {...props} /> : null}
    </Section>
  );
}

const formOf = (doc: Doc, id: string): PieceForm | null => pieceForm(doc, id, pieceParts(doc, id));

const find = (nodes: readonly FormNode[], id: string): FormNode | undefined => {
  for (const node of nodes) {
    const found = node.id === id ? node : find(node.children, id);
    if (found) return found;
  }
  return undefined;
};

/** Las casillas de una sola parte, para tenerlas al lado de la que se tocó. */
export function PartCard({
  doc,
  id,
  part,
  disabled,
  onCommand,
}: Omit<ComponentSheetProps, "onPick"> & { part: string }) {
  const form = useMemo(() => formOf(doc, id), [doc, id]);
  if (form === null) return null;
  // Si la ficha no la nombra sola, se muestra la de su grupo.
  const node = find(form.nodes, part) ?? find(form.nodes, groupOf(part));
  if (!node || node.fields.length === 0) {
    return <p className="text-ink-soft">Para cambiarla, dígalo o use Propiedades.</p>;
  }
  const shared = { disabled, locked: form.locked, wall: false, onCommand, onPick: () => undefined };
  return <Fields of={node.name} fields={node.fields} {...shared} />;
}

interface Shared {
  disabled: boolean;
  locked: boolean;
  wall: boolean;
  onCommand: (command: Command) => void;
  onPick: (id: string) => void;
}

const ROW =
  "flex min-h-10 w-full items-center gap-2 rounded-lg px-1.5 text-left font-medium pointer-coarse:min-h-12";
const BUTTON =
  "border-ink/12 hover:bg-white min-h-10 w-full rounded-lg border bg-white/80 px-3 text-base font-medium disabled:opacity-40 pointer-coarse:min-h-12";

/** Se abre sola si trae medidas supuestas. Después manda quien la abre: escribir una no la cierra. */
function Fold({ open: first, children }: { open: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <details
      className="group min-w-0 flex-1"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      {children}
    </details>
  );
}

function Node({ node, ...shared }: Shared & { node: FormNode }) {
  const { name, on, toggle, add, piece, children, fields, assumed } = node;
  const { disabled, locked, onCommand, onPick } = shared;
  if (piece !== undefined) {
    return (
      <button type="button" onClick={() => onPick(piece)} className={`${ROW} hover:bg-ink/5`}>
        <span className="flex-1">{name}</span>
        <span className="text-ink-soft text-sm font-normal">Ver</span>
      </button>
    );
  }
  const canAdd = add !== undefined && !locked;
  if (locked && !on) return null;
  const inside = on && (fields.length > 0 || children.length > 0);
  const label = (
    <span className="min-w-0 flex-1 leading-tight">
      {name}
      {assumed ? <span className="text-doubt ml-1.5 text-sm">≈ supuesto</span> : null}
    </span>
  );
  const box =
    toggle && !locked ? (
      <input
        type="checkbox"
        aria-label={`Lleva: ${name.toLowerCase()}`}
        checked={on}
        disabled={disabled}
        onChange={(event) => onCommand(toggle(event.target.checked))}
        className="mr-1.5 size-5 shrink-0"
      />
    ) : null;
  return (
    <div>
      {inside ? (
        // La casilla va fuera del título: tocarla no abre ni cierra la parte.
        <div className="flex items-start">
          <Fold open={assumed || children.some((child) => child.assumed)}>
            <summary className={`${ROW} hover:bg-ink/5 cursor-pointer`}>
              <span
                aria-hidden
                className="text-ink-soft w-3 text-center transition-transform group-open:rotate-90"
              >
                ›
              </span>
              {label}
            </summary>
            <div className="border-ink/12 mb-1.5 ml-3 border-l pl-2.5">
              <Fields of={name} fields={fields} {...shared} />
              {children.map((child) => (
                <Node key={child.id} node={child} {...shared} />
              ))}
            </div>
          </Fold>
          {box ? (
            <span className="flex min-h-10 items-center pointer-coarse:min-h-12">{box}</span>
          ) : null}
        </div>
      ) : (
        <label className={`${ROW} ${on ? "" : "text-ink-soft"} pr-0`}>
          <span aria-hidden className="w-3" />
          {label}
          {on || box ? null : <span className="text-sm font-normal">No tiene</span>}
          {box}
        </label>
      )}
      {canAdd ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onCommand(add.command)}
          className={`${BUTTON} mb-1.5`}
        >
          {add.label}
        </button>
      ) : null}
    </div>
  );
}

const Fields = ({
  of,
  fields,
  ...shared
}: Shared & { of: string; fields: readonly FormField[] }) =>
  fields.length === 0 ? null : (
    <div className="grid grid-cols-1 gap-1.5 py-1">
      {fields.map((field) =>
        shared.locked ? (
          <p key={field.key} className="flex justify-between gap-2 text-base">
            <span className="text-ink-soft">{field.label}</span> {textOf(field)}
          </p>
        ) : (
          <PartField key={field.key} of={of} field={field} {...shared} />
        ),
      )}
    </div>
  );

const SURFACES = {
  solid: "Lámina lisa",
  grid: "Rejilla",
  bars: "Barras",
  perforated: "Lámina con hoyos",
  frame: "Solo el marco",
  rails: "Correderas para bandejas",
  hooks: "Ganchos para bandejas",
} as const;

function textOf(field: FormField): string {
  switch (field.kind) {
    case "length":
      return field.mm === null ? "Sin dato" : `${String(field.mm / 10).replace(".", ",")} cm`;
    case "count":
      return String(field.value);
    case "surface":
      return SURFACES[field.value];
    case "material":
      return field.value === null && field.inherited === null
        ? "El de fábrica"
        : materialName(field.value ?? field.inherited ?? "");
  }
}
const materialName = (id: string): string => materialOf(id)?.name ?? materialWords(id);

function PartField({
  of,
  field,
  disabled,
  wall,
  onCommand,
}: Shared & { of: string; field: FormField }) {
  const { label } = field;
  const name = `${of}: ${label.toLowerCase()}`;
  switch (field.kind) {
    case "length":
      return (
        <NumberField
          label={label}
          name={name}
          mm={field.mm}
          zero={field.min === 0}
          min={field.min}
          max={field.max}
          disabled={disabled}
          onChange={(mm) => onCommand(field.change(mm))}
        />
      );
    case "count":
      return (
        <Field
          label={label}
          name={name}
          unit=""
          spoken=""
          value={String(field.value)}
          disabled={disabled}
          onCommit={(text) => {
            const next = countOf(text, field.min, field.max);
            if (next === null) return false;
            onCommand(field.change(next));
            return true;
          }}
        />
      );
    case "surface":
      return (
        <Choice
          label={label}
          name={name}
          value={field.value}
          options={Object.entries(SURFACES).map(([value, text]) => ({ value, label: text }))}
          disabled={disabled}
          onChange={(value) => onCommand(field.change(value as keyof typeof SURFACES))}
        />
      );
    case "material":
      return (
        <Choice
          label={label}
          name={name}
          value={field.value ?? ""}
          options={[
            {
              value: "",
              label: field.inherited
                ? `Como el resto: ${materialName(field.inherited)}`
                : wall
                  ? "Sin definir"
                  : "El de siempre",
            },
            ...materialsFor(wall, field.value),
          ]}
          disabled={disabled}
          onChange={(value) => onCommand(field.change(value === "" ? null : value))}
        />
      );
  }
}

type Option = { value: string; label: string };
const FOR_WALL = new Set(["wall", "metal", "wood", "stone"]);
const FOR_PIECE = new Set(["metal", "wood", "stone", "glass", "other"]);

/** Los del catálogo que sirven, más el que ya tiene aunque el catálogo no lo conozca. */
export function materialsFor(wall: boolean, now: string | null): Option[] {
  const groups = wall ? FOR_WALL : FOR_PIECE;
  const options = Object.entries(MATERIALS)
    .filter(([, { group, name }]) => groups.has(group) && name !== "Sin definir")
    .map(([value, { name }]): Option => ({ value, label: name }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
  return now === null || options.some(({ value }) => value === now)
    ? options
    : [{ value: now, label: materialName(now) }, ...options];
}

const Choice = ({
  label,
  name,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  options: readonly Option[];
  disabled: boolean;
  onChange: (value: string) => void;
}) => (
  <label className="border-ink/14 focus-within:outline-ink flex min-h-10 items-center gap-1 rounded-lg border bg-white/85 pl-2.5 focus-within:outline-2 has-disabled:opacity-60 pointer-coarse:min-h-12">
    <span className="text-ink-soft shrink-0 text-sm">{label}</span>
    <select
      aria-label={name}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="min-w-0 flex-1 self-stretch bg-transparent pr-1 text-right font-medium outline-none"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  </label>
);

/** null: no es una cantidad que se pueda poner. */
export function countOf(text: string, min: number, max: number): number | null {
  if (!/^\s*\d{1,3}\s*$/.test(text)) return null;
  const next = Number.parseInt(text, 10);
  return next >= min && next <= max ? next : null;
}

/** Los otros modelos de lo mismo que ya están en la librería. Uno se cambia con un toque. */
function Models({ doc, id, disabled, onCommand }: ComponentSheetProps) {
  const [found, setFound] = useState<Product[] | "loading" | { error: string } | null>(null);
  if (Array.isArray(found)) {
    const models = otherModels(doc, id, found);
    if (models.length === 0) {
      return (
        <p className="pt-1.5 text-base">
          En la librería no hay otro de este tipo que quepa aquí. Búsquelo en Librería y guárdelo
          para poder cambiarlo.
        </p>
      );
    }
    return (
      <ul aria-label="Otros modelos" className="pt-1.5">
        {models.map(({ product, name, command }) => (
          <li key={product.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onCommand(command)}
              className="enabled:hover:bg-ink/5 flex min-h-12 w-full flex-col justify-center rounded-lg px-1.5 text-left disabled:opacity-40"
            >
              <span className="font-medium">{name}</span>
              <span className="text-ink-soft text-sm">{dimsText(product.dims)}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="pt-1.5">
      <button
        type="button"
        disabled={disabled || found === "loading"}
        onClick={() => {
          setFound("loading");
          void ask<{ products: Product[] }>("/api/libreria").then((reply) =>
            setFound(reply.ok ? reply.data.products : { error: reply.message }),
          );
        }}
        className={BUTTON}
      >
        {found === "loading" ? "Buscando…" : "Ver otros modelos"}
      </button>
      {found !== null && found !== "loading" ? (
        <p role="alert" className="text-redline mt-1.5 text-base">
          {found.error}
        </p>
      ) : null}
    </div>
  );
}
