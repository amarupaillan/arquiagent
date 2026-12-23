"use client";

import type { ServiceKind } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";
import {
  type Doc,
  missingFor,
  human,
  nameOf,
  type Need,
  needsOf,
  pointsOn,
  SERVICE_KINDS,
  SERVICES,
} from "@arquiagent/plan-core";
import { useState } from "react";

import { describePiece, floorCommand } from "../pieces";

interface Props {
  doc: Doc;
  id: string;
  disabled: boolean;
  onCommand: (command: Command) => void;
}

const BUTTON =
  "border-ink/12 hover:bg-white min-h-10 pointer-coarse:min-h-12 rounded-lg border bg-white/80 px-3 text-base font-medium disabled:opacity-40";
const FIELD =
  "border-ink/14 min-h-10 pointer-coarse:min-h-12 w-full min-w-0 rounded-lg border bg-white/85 px-2.5 text-base disabled:opacity-60";

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const namesOf = (services: readonly ServiceKind[], joint: string): string =>
  capital(services.map((service) => SERVICES[service].name).join(joint));

/** Lo que necesita un equipo, de dónde se sabe y qué le falta. */
export function NeedList({ doc, id, disabled, onCommand }: Props) {
  const equipment = doc.equipment[id];
  const [editing, setEditing] = useState<ServiceKind | null>(null);
  if (!equipment) return null;
  const needs = needsOf(equipment);
  const missing = missingFor(doc, id).map((need) => need.services.join());
  const listed = new Set(needs.flatMap((need) => need.services));
  const others = SERVICE_KINDS.filter((kind) => !listed.has(kind));
  return (
    <>
      {needs.length === 0 ? (
        <p className="text-ink-soft pb-1.5 text-base">Todavía no sé qué necesita.</p>
      ) : (
        <ul className="space-y-1.5 pb-1.5">
          {needs.map((need) => {
            const lacks = missing.includes(need.services.join());
            const [only, another] = need.services;
            const one = only && !another ? only : null;
            return (
              <li key={need.services.join()} className="rounded-lg bg-white/75 px-2.5 py-2">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{namesOf(need.services, " o ")}</span>
                  <span className={`text-sm ${lacks ? "text-doubt font-medium" : "text-ink-soft"}`}>
                    {lacks ? "Falta el punto" : "Tiene punto"}
                  </span>
                </p>
                <p className="text-ink-soft text-sm">{basisOf(need)}</p>
                {one !== null && editing === one ? (
                  <NeedForm
                    need={need}
                    disabled={disabled}
                    onCancel={() => setEditing(null)}
                    onSave={(more) => {
                      setEditing(null);
                      onCommand({ verb: "set_need", id, service: one, needed: true, ...more });
                    }}
                  />
                ) : (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {lacks
                      ? need.services.map((service) => (
                          <button
                            key={service}
                            type="button"
                            disabled={disabled}
                            className={BUTTON}
                            onClick={() =>
                              onCommand({ verb: "add_service", service, equipment_id: id })
                            }
                          >
                            {one ? "Poner punto" : `Poner ${SERVICES[service].name}`}
                          </button>
                        ))
                      : null}
                    {one
                      ? null
                      : need.services.map((service) => (
                          <button
                            key={`only-${service}`}
                            type="button"
                            disabled={disabled}
                            className={BUTTON}
                            onClick={() =>
                              onCommand({ verb: "set_need", id, service, needed: true })
                            }
                          >
                            Necesita {SERVICES[service].name}
                          </button>
                        ))}
                    {one ? (
                      <>
                        <button
                          type="button"
                          disabled={disabled}
                          className={BUTTON}
                          aria-label={`Dato y fuente de ${SERVICES[one].name}`}
                          onClick={() => setEditing(one)}
                        >
                          Dato y fuente
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          className={BUTTON}
                          aria-label={`No necesita ${SERVICES[one].name}`}
                          onClick={() =>
                            onCommand({ verb: "set_need", id, service: one, needed: false })
                          }
                        >
                          No necesita
                        </button>
                      </>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Choice
        label="También necesita…"
        disabled={disabled}
        options={others.map((kind) => ({ value: kind, text: capital(SERVICES[kind].name) }))}
        onPick={(service) => onCommand({ verb: "set_need", id, service, needed: true })}
      />
    </>
  );
}

const basisOf = ({ basis, value, source }: Need): string => {
  const known = value === undefined ? "" : `${value} · `;
  if (basis === "sourced") return `${known}Según ${source}`;
  return `${known}${basis === "typical" ? "≈ Supuesto, por el tipo de equipo" : "Provisional, sin fuente"}`;
};

function NeedForm({
  need,
  disabled,
  onSave,
  onCancel,
}: {
  need: Need;
  disabled: boolean;
  onSave: (more: { value?: string; source?: string }) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(need.value ?? "");
  const [source, setSource] = useState(need.source ?? "");
  return (
    <form
      className="mt-1.5 space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          ...(value.trim() ? { value: value.trim() } : {}),
          ...(source.trim() ? { source: source.trim() } : {}),
        });
      }}
    >
      <label className="block text-sm">
        Dato, como viene en la ficha
        <input
          className={FIELD}
          value={value}
          maxLength={300}
          placeholder="3/4 pulg., 220 V…"
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <label className="block text-sm">
        De dónde salió
        <input
          className={FIELD}
          value={source}
          maxLength={300}
          placeholder="Ficha del fabricante…"
          onChange={(event) => setSource(event.target.value)}
        />
      </label>
      <div className="flex gap-1.5">
        <button type="submit" disabled={disabled} className={BUTTON}>
          Guardar
        </button>
        <button type="button" className={BUTTON} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/**
 * Lo que hay en un muro: agua, desagüe, gas, electricidad, extracción. Son los mismos puntos que se ven
 * en el plano y en la maqueta; aquí no se guarda otra copia.
 */
export function WallPoints({
  doc,
  id,
  disabled,
  onCommand,
  onPick,
}: Props & { onPick: (id: string) => void }) {
  const points = pointsOn(doc, id);
  return (
    <>
      {points.length === 0 ? (
        <p className="text-ink-soft pb-1.5 text-base">Este muro no tiene ninguna.</p>
      ) : (
        <ul className="space-y-1.5 pb-1.5">
          {points.map((point) => {
            const name = capital(point.label ?? SERVICES[point.service].name);
            const { z } = point.host;
            const guessed = doc.facts[`${point.id}.host`]?.sure === "assumed";
            return (
              <li key={point.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={`Ver ${nameOf(doc, point.id)}`}
                  onClick={() => onPick(point.id)}
                  className="min-h-10 min-w-0 flex-1 rounded-lg bg-white/75 px-2.5 py-1.5 text-left hover:bg-white pointer-coarse:min-h-12"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: SERVICES[point.service].color }}
                    />
                    <span className="min-w-0 break-words">{name}</span>
                  </span>
                  <span className="text-ink-soft block text-sm">
                    {z === undefined ? "Altura por definir" : `A ${human(z)} del piso`}
                    {guessed ? <span className="text-doubt"> · ≈ lugar supuesto</span> : null}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Quitar ${nameOf(doc, point.id)}`}
                  className={BUTTON}
                  onClick={() => onCommand({ verb: "delete", id: point.id })}
                >
                  Quitar
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Choice
        label="Agregar en este muro…"
        disabled={disabled}
        options={[
          ...SERVICE_KINDS.map((kind) => ({
            value: kind as string,
            text: capital(SERVICES[kind].name),
          })),
          { value: "vent", text: "Ventilación" },
        ]}
        onPick={(picked) => {
          const service = SERVICE_KINDS.find((kind) => kind === picked);
          onCommand({
            verb: "add_service",
            service: service ?? "exhaust",
            wall_id: id,
            ...(service ? {} : { label: "ventilación" }),
          });
        }}
      />
    </>
  );
}

/** A qué equipos sirve un punto. */
export function ServedList({ doc, id, disabled, onCommand }: Props) {
  const point = doc.services?.[id];
  if (!point) return null;
  const rest = Object.values(doc.equipment).filter(
    (item) => !point.equipment_ids.includes(item.id),
  );
  const link = (equipment_id: string, on: boolean): void =>
    onCommand({ verb: "link_service", id, equipment_id, on });
  return (
    <>
      {point.equipment_ids.length === 0 ? (
        <p className="text-doubt pb-1.5 text-base font-medium">Suelto: no sirve a ningún equipo.</p>
      ) : (
        <ul className="space-y-1.5 pb-1.5">
          {point.equipment_ids.map((equipmentId) => (
            <li key={equipmentId} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium">
                {describePiece(doc, equipmentId)?.name ?? "Equipo"}
              </span>
              <button
                type="button"
                disabled={disabled}
                className={BUTTON}
                aria-label={`Desconectar ${nameOf(doc, equipmentId)}`}
                onClick={() => link(equipmentId, false)}
              >
                Desconectar
              </button>
            </li>
          ))}
        </ul>
      )}
      <Choice
        label="Conectar a…"
        disabled={disabled}
        options={rest.map((item) => ({ value: item.id, text: capital(item.label) }))}
        onPick={(equipmentId) => link(equipmentId, true)}
      />
    </>
  );
}

/** Dar vuelta un piso (que baje en vez de subir), dejarlo parejo o cambiar su caída. */
export function FloorActions({ doc, id, disabled, onCommand }: Props) {
  const space = doc.spaces[id];
  const shape = doc.floor_levels?.[id]?.shape;
  const now = space
    ? (space.floor_z ?? 0)
    : shape?.kind === "flat"
      ? shape.z
      : shape?.kind === "ramp" || shape?.kind === "steps"
        ? shape.to_z - shape.from_z
        : 0;
  if (now === 0 && shape?.kind !== "fall") {
    return space ? (
      <p className="text-ink-soft text-base">
        Al nivel del resto. Para cambiarlo, dígalo: «sube 15 cm el piso de {space.name}».
      </p>
    ) : null;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {shape?.kind === "fall" ? (
        [1, 1.5, 2].map((percent) => (
          <button
            key={percent}
            type="button"
            disabled={disabled}
            aria-pressed={shape.percent === percent}
            className={`${BUTTON} aria-pressed:border-ink`}
            onClick={() =>
              onCommand({
                verb: "set_floor",
                at: { kind: "level", id },
                to: { kind: "fall", percent },
              })
            }
          >
            Cae {String(percent).replace(".", ",")} %
          </button>
        ))
      ) : (
        <button
          type="button"
          disabled={disabled}
          className={BUTTON}
          onClick={() => onCommand(floorCommand(doc, id, -now))}
        >
          {now > 0 ? "Que baje" : "Que suba"}
        </button>
      )}
      <button
        type="button"
        disabled={disabled}
        className={BUTTON}
        onClick={() => onCommand(floorCommand(doc, id, 0))}
      >
        Dejar parejo
      </button>
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  disabled,
  onPick,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; text: string }>;
  disabled: boolean;
  onPick: (value: T) => void;
}) {
  if (options.length === 0) return null;
  return (
    <select
      aria-label={label}
      value=""
      disabled={disabled}
      className={FIELD}
      onChange={(event) => {
        const picked = options.find((item) => item.value === event.target.value);
        if (picked) onPick(picked.value);
      }}
    >
      <option value="">{label}</option>
      {options.map(({ value, text }) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
  );
}
