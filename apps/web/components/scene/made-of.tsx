"use client";

import type { Luminaire, Op } from "@arquiagent/ops-schema";
import type { Command, PlanDoc } from "@arquiagent/plan-contract";
import type { Doc } from "@arquiagent/plan-core";
import {
  type Described,
  LAMP_KINDS,
  type LampKind,
  MATERIALS,
  type PartFinish,
  type SceneDoc,
  type FinishOp,
  sceneOf,
  type SpaceInfo,
  suggestLights,
} from "@arquiagent/scene-core";

import { useMemo } from "react";

import { NumberField, Section } from "../plan/fields";
import { TrashIcon } from "../plan/icons";
import { describedOf } from "./described";
import {
  ceilingForm,
  choicesFor,
  cornerOf,
  lampsIn,
  lampsText,
  lightsIn,
  looseLights,
  oneMore,
  putOn,
  putOnAll,
  setCeilingForm,
  SLOPES,
  takeOff,
  TONES,
} from "./made";
import { ReadSection } from "./read-section";
import { namedSpace } from "./section";
import { SectionView } from "./section-view";

interface Props {
  planId: string;
  doc: Doc;
  disabled: boolean;
  onFinish: (ops: readonly FinishOp[], said: string) => void;
  onCommand: (command: Command) => void;
}

const useScene = (doc: Doc, planId: string): SceneDoc =>
  useMemo(() => sceneOf(doc, planId), [doc, planId]);

/** De qué es cada parte de la pieza elegida. En un recinto, también sus luces. */
export function MadeOf({ id, space, ...props }: Props & { id: string; space: boolean }) {
  const { planId, doc } = props;
  const scene = useScene(doc, planId);
  const described = describedOf(doc, scene);
  const room = space ? described.spaces.find((item) => item.id === id) : undefined;
  return (
    <>
      {room ? <Ceiling {...props} space={room} /> : null}
      <Materials {...props} id={id} scene={scene} rows={described.finishesOf(id)} />
      {room ? <Lights {...props} described={described} space={room} /> : null}
    </>
  );
}

/** Los recintos que nadie ha nombrado no se pueden elegir en el plano: van aquí, sin nada elegido. */
export function NamelessSpaces(props: Props) {
  const { planId, doc } = props;
  const scene = useScene(doc, planId);
  const described = describedOf(doc, scene);
  const rooms = described.spaces.filter((space) => !Object.hasOwn(doc.spaces, space.id));
  const loose = looseLights(doc, described.spaces);
  return (
    <>
      {rooms.length > 0 ? <WholeCeiling {...props} rooms={rooms} /> : null}
      {described.spaces.map((space, index) => (
        // Por posición y no por id: al nombrar el recinto, su corte sigue abierto.
        <details key={index} className="border-ink/8 mt-3 border-t">
          <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
            Corte: {doc.spaces[space.id]?.name ?? `recinto ${index + 1}`}
          </summary>
          <Ceiling {...props} doc={doc} space={space} />
        </details>
      ))}
      {rooms.map((space, index) => (
        <details key={space.id} open={rooms.length === 1} className="border-ink/8 mt-3 border-t">
          <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
            {rooms.length === 1 ? "Recinto sin nombre" : `Recinto sin nombre ${index + 1}`}
          </summary>
          <Materials
            {...props}
            id={space.id}
            scene={scene}
            rows={described.finishesOf(space.id)}
            title="Piso, muros y cielo"
          />
          <Lights {...props} described={described} space={space} />
        </details>
      ))}
      {loose.length > 0 ? (
        <Section title="Luces fuera de los recintos">
          <p className="pb-2">
            {loose.length === 1 ? "Hay una luz" : `Hay ${loose.length} luces`} fuera de todo
            recinto. Alumbra igual en el render.
          </p>
          <button
            type="button"
            disabled={props.disabled}
            className={BUTTON}
            onClick={() =>
              props.onCommand({
                verb: "raw",
                ops: loose.map(({ id }) => ({ op: "light.delete", id })),
              })
            }
          >
            {loose.length === 1 ? "Sacarla" : "Sacarlas"}
          </button>
        </Section>
      ) : null}
    </>
  );
}

/** Un recinto sin nombre no tiene cielo propio: usa la altura de todo el plano. */
function WholeCeiling({ doc, disabled, onCommand, rooms }: Props & { rooms: SpaceInfo[] }) {
  return (
    <Section title="Cielo de todo el plano">
      <NumberField
        label="Alto"
        name="Alto del cielo de todo el plano"
        mm={doc.level.ceiling_h ?? rooms[0]?.height ?? null}
        assumed={doc.level.ceiling_h === undefined}
        disabled={disabled}
        onChange={(h) => onCommand({ verb: "set_ceiling", h })}
      />
    </Section>
  );
}

/** El plano como si el recinto ya tuviera nombre, para leer y dibujar su cielo. */
const withSpace = (plan: PlanDoc, { id, name, inside }: SpaceInfo): PlanDoc => ({
  ...plan,
  spaces: { ...plan.spaces, [id]: { id, name: name ?? "", anchor: inside[0]! } },
});

/** La forma del cielo y su corte: las alturas se cambian en el dibujo o escribiéndolas. */
function Ceiling({
  planId,
  doc: plan,
  space: room,
  disabled,
  onCommand,
}: Props & { space: SpaceInfo }) {
  // Sin nombre no hay dónde poner su cielo: se nombra en la misma orden que le da forma.
  const naming = namedSpace(plan, room);
  const { space } = naming;
  const doc = naming.ops.length > 0 ? withSpace(plan, space) : plan;
  const form = ceilingForm(doc, space);
  const send = (ops: Op[]): void => onCommand({ verb: "raw", ops: [...naming.ops, ...ops] });
  const high = space.height + space.floor_z;
  const deg = "deg" in form ? form.deg : 0;
  const top = high + RISE;
  const shapes = [
    { kind: "flat", name: "Plano", next: () => ({ kind: "flat", h: high }) as const },
    {
      kind: "slope",
      name: "Inclinado",
      next: () => ({ kind: "slope", from: high, to: top, deg }) as const,
    },
    {
      kind: "gable",
      name: "Dos aguas",
      next: () => ({ kind: "gable", from: high, top, deg: deg % 180 }) as const,
    },
    {
      kind: "vault",
      name: "Bóveda",
      next: () => ({ kind: "vault", from: high, top, deg: deg % 180 }) as const,
    },
  ] as const;
  // Hacia dónde sube uno inclinado; a lo ancho o a lo alto del plano, los demás.
  const directions =
    form.kind === "slope"
      ? SLOPES
      : form.kind === "gable" || form.kind === "vault"
        ? ([
            { deg: 0, name: "De izq. a der." },
            { deg: 90, name: "De arriba abajo" },
          ] as const)
        : [];
  return (
    <Section title="Forma del cielo">
      <div role="group" aria-label="Forma del cielo" className="seg grid! grid-cols-2">
        {shapes.map(({ kind, name, next }) => (
          <button
            key={kind}
            type="button"
            aria-pressed={form.kind === kind}
            disabled={disabled}
            onClick={() => form.kind !== kind && send(setCeilingForm(doc, space, next()))}
            className="flex-1 disabled:opacity-50"
          >
            {name}
          </button>
        ))}
      </div>
      {"deg" in form ? (
        <div role="group" aria-label="Hacia dónde va, mirando el plano" className="seg mt-1.5">
          {directions.map(({ deg: to, name }) => (
            <button
              key={to}
              type="button"
              aria-pressed={form.deg % (form.kind === "slope" ? 360 : 180) === to}
              disabled={disabled}
              onClick={() => send(setCeilingForm(doc, space, { ...form, deg: to }))}
              className="flex-1 disabled:opacity-50"
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
      <SectionView doc={doc} space={space} disabled={disabled} onOps={send} />
      <ReadSection
        planId={planId}
        disabled={disabled}
        onForm={(read) => {
          // Las alturas del corte van desde el piso del recinto; los que no son planos, de izq. a der.
          const at = (mm: number): number => mm + space.floor_z;
          const next =
            read.kind === "flat"
              ? ({ kind: "flat", h: at(read.h) } as const)
              : read.kind === "slope"
                ? ({ kind: "slope", from: at(read.from), to: at(read.to), deg: 0 } as const)
                : ({ kind: read.kind, from: at(read.from), top: at(read.top), deg: 0 } as const);
          send(setCeilingForm(doc, space, next));
        }}
      />
      {naming.ops.length > 0 ? (
        <p className="text-ink-soft pt-1.5 text-sm">
          Al cambiar el cielo, el recinto queda con el nombre «{space.name}».
        </p>
      ) : null}
    </Section>
  );
}

/** Cuánto sube uno que se acaba de inclinar, mm: después se corrige. */
const RISE = 300;

const AS_IT_COMES = "";
const SELECT =
  "min-h-10 w-full min-w-0 rounded-lg border border-ink/14 bg-field px-2 text-base font-medium pointer-coarse:min-h-12 disabled:opacity-60";

function Materials({
  id,
  scene,
  rows,
  title = "Materiales",
  doc,
  disabled,
  onFinish,
}: Props & { id: string; scene: SceneDoc; rows: readonly PartFinish[]; title?: string }) {
  if (rows.length === 0) return null;
  const change = (row: PartFinish, key: string): void => {
    const what = row.part === "" ? "" : `${row.part}: `;
    if (key === AS_IT_COMES) return onFinish(takeOff(scene, id, row), `${what}como venía.`);
    onFinish(putOn(scene, row, key), `${what}${nameOf(row, key)}.`);
  };
  const isSpace = !Object.hasOwn(doc.equipment, id) && rows.some((row) => row.part === "Piso");
  const pick = (row: PartFinish) => (
    <Pick
      key={`${row.part}|${row.material.key}|${row.assumed}`}
      row={row}
      disabled={disabled}
      onPick={(key) => change(row, key)}
    />
  );
  const whole: PartFinish | null =
    !isSpace && rows.length > 1 && rows[0]
      ? { ...rows[0], part: "", targets: [id], assumed: true }
      : null;
  return (
    <Section title={title}>
      <ul className="space-y-2">{rows.slice(0, FIRST_ROWS).map(pick)}</ul>
      {rows.length > FIRST_ROWS ? (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center font-medium underline underline-offset-4">
            {rows.length - FIRST_ROWS === 1
              ? "Ver una parte más"
              : `Ver ${rows.length - FIRST_ROWS} partes más`}
          </summary>
          <ul className="space-y-2">{rows.slice(FIRST_ROWS).map(pick)}</ul>
        </details>
      ) : null}
      {whole ? (
        <label className="block pt-2">
          <span className="sr-only">Ponerle lo mismo a toda la pieza</span>
          <select
            className={SELECT}
            disabled={disabled}
            value={AS_IT_COMES}
            onChange={(event) =>
              onFinish(
                putOnAll(scene, id, rows, event.target.value),
                `Toda la pieza: ${nameOf(whole, event.target.value)}.`,
              )
            }
          >
            <option value={AS_IT_COMES}>Lo mismo en toda la pieza…</option>
            <Catalogue row={whole} />
          </select>
        </label>
      ) : null}
      {doc.equipment[id]?.catalog_id ? (
        <p className="text-ink-soft pt-2 text-sm">
          Si este producto tiene su propio 3D, en la maqueta y en el render se ve ese, con sus
          colores.
        </p>
      ) : null}
    </Section>
  );
}

/** Más que estas hacen larga la lista: las que menos se ven quedan plegadas. */
const FIRST_ROWS = 4;
const nameOf = (row: PartFinish, key: string): string =>
  choicesFor(row)
    .flatMap((group) => group.materials)
    .find((material) => material.key === key)?.name ?? key;

const Catalogue = ({ row }: { row: PartFinish }) =>
  choicesFor(row).map((group) => (
    <optgroup key={group.title} label={group.title}>
      {group.materials.map((material) => (
        <option key={material.key} value={material.key}>
          {material.name}
        </option>
      ))}
    </optgroup>
  ));

function Pick({
  row,
  disabled,
  onPick,
}: {
  row: PartFinish;
  disabled: boolean;
  onPick: (key: string) => void;
}) {
  const [r, g, b] = row.material.color.map((part) => Math.round(part * 255));
  return (
    <li>
      <label className="block">
        <span className="text-ink-soft flex justify-between gap-2 pb-0.5 text-sm">
          {row.part === "" ? "Toda la pieza" : row.part}
          {row.assumed ? <span className="text-doubt font-medium">≈ supuesto</span> : null}
        </span>
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="border-ink/20 size-7 shrink-0 rounded-md border"
            style={{ backgroundColor: `rgb(${r} ${g} ${b})` }}
          />
          <select
            className={SELECT}
            disabled={disabled}
            value={row.assumed ? AS_IT_COMES : row.material.key}
            onChange={(event) => onPick(event.target.value)}
          >
            <option value={AS_IT_COMES}>
              {row.assumed ? row.material.name : "Dejarlo como venía"}
            </option>
            {/* Con un color o una palmeta elegidos no está tal cual en el catálogo. */}
            {row.assumed || Object.hasOwn(MATERIALS, row.material.key) ? null : (
              <option value={row.material.key}>{row.material.name}</option>
            )}
            <Catalogue row={row} />
          </select>
        </span>
      </label>
    </li>
  );
}

function Lights({
  doc,
  described,
  space,
  disabled,
  onCommand,
}: Props & { described: Described; space: SpaceInfo }) {
  const own = lightsIn(doc, space);
  const lamps = lampsIn(doc, described, space);
  const change = (ops: Op[]): void => {
    if (ops.length > 0) onCommand({ verb: "raw", ops });
  };
  return (
    <Section title="Luces">
      {own.length === 0 ? (
        <p className="pb-2">
          {lamps.length > 0 ? (
            <>
              <span className="text-doubt font-medium">≈ supuesto · </span>
              {lampsText(lamps)}. Para moverlas o cambiarlas, póngalas en el plano.
            </>
          ) : (
            "No tiene luces."
          )}
        </p>
      ) : (
        <>
          {own.length > 1 ? (
            <div className="pb-3">
              <p className="text-ink-soft pb-1 text-sm">Todas las luces</p>
              <div role="group" aria-label="Todas las luces: temperatura" className="seg">
                {TONES.map((tone) => (
                  <button
                    key={tone.kelvin}
                    type="button"
                    title={`${tone.kelvin} K`}
                    aria-pressed={own.every((light) => light.kelvin === tone.kelvin)}
                    disabled={disabled}
                    onClick={() =>
                      change(
                        own
                          .filter((light) => light.kelvin !== tone.kelvin)
                          .map(({ id }) => ({
                            op: "light.set",
                            id,
                            patch: { kelvin: tone.kelvin },
                          })),
                      )
                    }
                    className="flex-1 disabled:opacity-50"
                  >
                    {tone.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <ul className="space-y-3 pb-2">
            {own.map((light, index) => (
              <Light
                key={light.id}
                name={`Luz ${index + 1}`}
                light={light}
                space={space}
                disabled={disabled}
                onChange={change}
              />
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap gap-1.5">
        {own.length === 0 && lamps.length > 0 ? (
          <button
            type="button"
            disabled={disabled}
            className={BUTTON}
            onClick={() => change(suggestLights(doc, described.solids, described.spaces, space.id))}
          >
            Poner estas en el plano
          </button>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          className={BUTTON}
          onClick={() => change(oneMore(doc, space))}
        >
          Agregar una luz
        </button>
      </div>
    </Section>
  );
}

const BUTTON =
  "border-ink/14 hover:bg-ink/5 min-h-10 rounded-lg border bg-field px-3 font-medium disabled:opacity-50 pointer-coarse:min-h-12";
const KINDS = Object.keys(LAMP_KINDS) as LampKind[];

function Light({
  name,
  light,
  space,
  disabled,
  onChange,
}: {
  name: string;
  light: Luminaire;
  space: SpaceInfo;
  disabled: boolean;
  onChange: (ops: Op[]) => void;
}) {
  const { id, position, kelvin } = light;
  const corner = cornerOf(space);
  const set = (patch: Extract<Op, { op: "light.set" }>["patch"]): void =>
    onChange([{ op: "light.set", id, patch }]);
  return (
    <li className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-ink-soft shrink-0 text-sm">{name}</span>
        <select
          aria-label={`${name}: tipo`}
          className={SELECT}
          disabled={disabled}
          value={light.kind}
          onChange={(event) =>
            // El tamaño y la fuerza eran del tipo anterior.
            set({ kind: event.target.value as LampKind, size: null, lumens: null })
          }
        >
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {LAMP_KINDS[kind].name}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label={`Sacar la ${name.toLowerCase()}`}
          disabled={disabled}
          onClick={() => onChange([{ op: "light.delete", id }])}
          className="text-redline hover:bg-ink/6 flex size-12 shrink-0 items-center justify-center rounded-lg disabled:opacity-50"
        >
          <TrashIcon />
        </button>
      </div>
      <div role="group" aria-label={`${name}: temperatura de color, ${kelvin} K`} className="seg">
        {TONES.map((tone) => (
          <button
            key={tone.kelvin}
            type="button"
            title={`${tone.kelvin} K`}
            aria-pressed={kelvin === tone.kelvin}
            disabled={disabled}
            onClick={() => set({ kelvin: tone.kelvin })}
            className="flex-1 disabled:opacity-50"
          >
            {tone.name}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={light.off === true}
          disabled={disabled}
          onClick={() => set({ off: light.off ? null : true })}
          className="flex-1 disabled:opacity-50"
        >
          Apagada
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {(["x", "y"] as const).map((axis) => (
          <NumberField
            key={axis}
            label={axis === "x" ? "Desde la izq." : "Desde arriba"}
            name={`${name}: ${axis === "x" ? "desde la izquierda" : "desde arriba"} del recinto`}
            mm={position[axis] - corner[axis]}
            zero
            disabled={disabled}
            onChange={(mm) => set({ position: { ...position, [axis]: corner[axis] + mm } })}
          />
        ))}
      </div>
    </li>
  );
}
