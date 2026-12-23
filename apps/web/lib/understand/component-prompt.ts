import { type Component, Id, MaterialId, PartChange } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";
import { countWords, partName, pointParts } from "@arquiagent/plan-core";
import { z } from "zod";

import { kindOf, type Turn } from "./component-talk.ts";
import { tokenize, toMm } from "./quantities.ts";

/** Cambia cuando cambian las instrucciones. */
export const COMPONENT_PROMPT_VERSION = "partes-2";

/** Una parte tal como se dibuja hoy. La entrega `scene-core`, que es quien la dibuja. */
export interface DrawnPart {
  id: string;
  group: string;
  /** null: no es una superficie a la que se le pueda cambiar la construcción. */
  surface: string | null;
  material: string | null;
  hidden: boolean;
  added: boolean;
  w: number;
  d: number;
  h: number;
  z: number;
}

const mm = z.number().finite().min(1).max(10_000);
export const ComponentEdit = z.strictObject({
  id: Id,
  changes: z.array(PartChange).max(60),
  /** Toda la pieza de ese material. */
  material: MaterialId.nullable().optional(),
  size: z
    .strictObject({
      width: mm.optional(),
      depth: mm.optional(),
      height: mm.optional(),
      base_z: z.number().finite().min(0).max(10_000).optional(),
    })
    .optional(),
  label: z.string().trim().min(1).max(120).optional(),
  missing: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
});
export type ComponentEdit = z.infer<typeof ComponentEdit>;

export const ComponentReply = z.strictObject({
  edit: ComponentEdit.nullable(),
  question: z
    .strictObject({ text: z.string().min(1).max(300), options: z.array(ComponentEdit).max(4) })
    .nullable(),
  /** Pregunta o reclama sin pedir un cambio: qué hay ahora, en una frase. */
  explain: z.string().min(1).max(400).nullable(),
  /** Lo que pidió no es cambiar una pieza que ya está. */
  other: z.string().max(200).nullable(),
  confidence: z.number().min(0).max(1),
});
export type ComponentReply = z.infer<typeof ComponentReply>;

export const COMPONENT_JSON_SCHEMA: Record<string, unknown> = (() => {
  const copy: Record<string, unknown> = {
    ...z.toJSONSchema(ComponentReply, { target: "draft-2020-12", unrepresentable: "any" }),
  };
  delete copy.$schema;
  return copy;
})();

/** Fijo y siempre primero, para que se reutilice de una llamada a otra. */
export const COMPONENT_SYSTEM = `Un arquitecto chileno mira la maqueta 3D de una cocina industrial y pide, con sus palabras, cambiar cómo está hecha una pieza. Tú lo conviertes en datos. Otro programa dibuja la pieza y le muestra el cambio para que lo acepte o lo deshaga.

# Cómo es una pieza
Un árbol: la pieza, sus grupos de partes (shelf, door, bowl) y cada parte (shelf_1, shelf_2). Lo que digas de un grupo vale para todas sus partes; lo de una parte vale solo para ella. shelf_1 es la de ABAJO; las demás partes se cuentan desde la izquierda. "La primera" y "la última" siguen el orden en que habla la persona: en una lista de repisas sin más señas, la primera es la de arriba.
Puedes pedir cualquier cambio con estos campos; no hay una lista cerrada:
- count: cuántas hay en el grupo.
- surface: cómo está construida. kind: solid lámina lisa, grid rejilla, bars barras paralelas, perforated con hoyos, frame solo el marco, rails correderas para bandejas, hooks ganchitos para poner o colgar bandejas. pitch es la separación, bar el grosor, run hacia dónde corren las barras; ponlos solo si los dijo.
- material: un id corto en minúsculas con guiones (acero-inox, cobre, laton, aluminio, acero-galvanizado, madera, granito, marmol, vidrio, plastico). El de toda la pieza va en edit.material y no en cada parte.
- hidden: true la saca, false la pone. Así se ponen las que aparecen como "sacada" (por ejemplo splashback).
- z: altura de su borde de abajo desde la base de la pieza. size: w ancho, d fondo, h alto. shift: correrla x a la derecha, y al frente, z hacia arriba.
- shape: para agregar una parte que la pieza no trae (un gancho al costado, una baranda, un estante lateral). Invéntale un id en inglés y ponle name en español. x, y, z dicen dónde va: at start (izquierda, atrás, abajo), center, end (derecha, frente, arriba), before o after (por fuera de ese borde); gap es la distancia y size la medida. axis es hacia dónde corre un tubo; repeat, varias iguales.
- cut: true, en una shape de tipo box: en vez de poner material lo saca. Es una hendidura o un calado en una cubierta; se llama notch_1.
- joint: las uniones entre los pilares o patas y los niveles. Se muestran con hidden false.
- Un muro (tipo muro) tiene core, su construcción; cladding, el revestimiento; paint, la pintura: a cada uno se le da material. Su width es el largo y su depth, el espesor. Un desagüe es drain_1 y una ventilación, vent_1: un tube con axis y, x desde la izquierda, z desde el piso e y con at center. Pon gap y size solo si los dijo: lo que no dijo lo completa el sistema y lo avisa. No uses approx para eso. Uno que ya tiene se cambia con su mismo id, y otro más lleva el número siguiente.
- approx: si se puede dibujar parecido pero no igual, dibújalo parecido y di aquí en qué se aparta.
- reset: true la devuelve a como venía. null en un campo borra ese campo.
size, en edit, es la medida de toda la pieza en mm: width, depth, height, base_z (altura del piso). label, solo si el nombre deja de ser cierto ("lavafondos 1 taza" que pasa a tener 2).

# Reglas
1. Todo lo que pidió tiene que quedar en el cambio o en missing. missing lleva, en pocas palabras, lo que no pudiste poner. Nunca dejes algo fuera sin decirlo.
2. Respeta cada número que dijo. No inventes medidas, separaciones ni materiales que no dijo: lo que no dijo se queda como está.
3. Cambia solo lo que pidió. Lo demás no se nombra.
4. Si corrige lo que recién hiciste ("no, la segunda"), arregla también lo que quedó mal: devuelve esa parte a como estaba en "Antes del último cambio".
5. Lo más probable se hace, no se pregunta: puede deshacerlo con un toque. Pregunta solo si de verdad hay dos lecturas que cambian el resultado. Entonces question lleva de 2 a 4 options, cada una un edit completo y distinto, y edit va en null.
6. other: solo si no habla de cambiar una de estas piezas (mover, girar, borrar la pieza, agregar una pieza nueva, agregar o correr un muro). Di por qué y deja lo demás en null.
7. explain: solo si pregunta algo de la pieza o reclama ("no aparece", "¿cuántas repisas tiene?") sin pedir un cambio. Contesta en una frase, tratándolo de usted, con lo que dicen los datos de arriba y nada más. Si el reclamo deja claro qué quería, mejor haz el cambio en edit.
8. Un pedido raro igual se intenta: con shape y approx casi todo se puede dibujar.

# Ejemplos (los id son inventados)
"que sea de rejilla" en una repisa → {"edit":{"id":"r1","changes":[{"part":"shelf","surface":{"kind":"grid"}}]},"question":null,"explain":null,"other":null,"confidence":0.95}
"de tres repisas pasa a cuatro, la de arriba con hoyos y la de abajo de madera" en una estantería → changes: [{"part":"shelf","count":4},{"part":"shelf_4","surface":{"kind":"perforated"}},{"part":"shelf_1","material":"madera"}]
"ponle dos ganchos al costado derecho para colgar cucharones" en un mesón → changes: [{"part":"side_hook","name":"ganchos del costado","shape":{"kind":"tube","axis":"x","x":{"at":"after","size":60},"y":{"at":"center","size":12},"z":{"at":"end","gap":100,"size":12},"repeat":{"along":"y","count":2}},"approx":"los ganchos se dibujan rectos"}]
"déjala en 1,80 y de cobre" en una campana → "material":"cobre","size":{"width":1800},"changes":[]`;

export interface ComponentPromptInput {
  said: string;
  doc: PlanDoc;
  /** El plano sin el cambio que falta aceptar, si lo hay. */
  base?: PlanDoc | undefined;
  ids: readonly string[];
  parts: (doc: PlanDoc, id: string) => readonly DrawnPart[];
  recent?: readonly Turn[] | undefined;
  asked?: string | undefined;
  lessons?: readonly string[] | undefined;
}

const MAX_PIECES = 6;
const MAX_LESSONS = 12;
const quote = (text: string): string => `«${text.replace(/[«»]/g, '"').trim()}»`;

export function buildComponentPrompt(input: ComponentPromptInput): string {
  const { said, doc, base, ids, recent = [], asked, lessons = [] } = input;
  const out: string[] = [];
  if (lessons.length > 0) {
    out.push(
      `Lo que este arquitecto ya enseñó:\n${lessons
        .slice(-MAX_LESSONS)
        .map((line) => `- ${quote(line)}`)
        .join("\n")}`,
    );
  }
  const shown = ids.slice(0, MAX_PIECES);
  out.push(
    `${shown.length === 1 ? "La pieza" : "Puede hablar de una de estas piezas"}:\n${shown
      .map((id) => describe(input, id))
      .join("\n\n")}`,
  );
  const changed = base
    ? shown.filter((id) => JSON.stringify(pieceOf(base, id)) !== JSON.stringify(pieceOf(doc, id)))
    : [];
  if (base && changed.length > 0) {
    out.push(
      `Antes del último cambio, que todavía no acepta:\n${changed
        .map((id) => {
          const before = pieceOf(base, id);
          return before
            ? JSON.stringify({ id, ...sizeOf(before), cambios: before.component ?? "ninguno" })
            : JSON.stringify({ id, nota: "no estaba: es nueva" });
        })
        .join("\n")}`,
    );
  }
  if (recent.length > 0) {
    out.push(
      `Lo que se ha conversado:\n${recent
        .map((turn) => `Él: ${quote(turn.said)}\nLa maqueta: ${quote(turn.answer)}`)
        .join("\n")}`,
    );
  }
  if (asked) out.push(`Se le acababa de preguntar: ${quote(asked)}`);
  const numbers = tokenize(said).flatMap((token) => {
    if (token.kind !== "quantity" || token.unit === "deg") return [];
    const at = toMm(token);
    return [
      at === null || !token.unit
        ? `${token.value} (medida o cantidad, según la frase)`
        : `${at} mm`,
    ];
  });
  if (numbers.length > 0) out.push(`Números que dijo, en orden: ${numbers.join("; ")}`);
  out.push(`El arquitecto dice: ${quote(said)}`);
  return out.join("\n\n");
}

export function buildComponentRetry(
  prompt: string,
  previous: unknown,
  problems: readonly string[],
): string {
  return `${prompt}

Tu respuesta anterior fue:
${JSON.stringify(previous)}

No sirve por esto:
${problems.map((problem) => `- ${problem}`).join("\n")}

Responde de nuevo completo.`;
}

interface Editable {
  label: string;
  component?: Component | undefined;
  width: number;
  depth: number | null;
  height: number | null;
  base_z: number | null;
}
export function pieceOf(doc: PlanDoc, id: string): Editable | null {
  const item = doc.equipment[id];
  if (item) {
    return {
      label: item.label,
      component: item.component,
      width: item.footprint.w,
      depth: item.footprint.d,
      height: item.height ?? null,
      base_z: item.base_z ?? null,
    };
  }
  const wall = doc.walls[id];
  if (wall) {
    return {
      label: "muro",
      component: wall.component,
      width: Math.round(Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y)),
      depth: wall.thickness,
      height: wall.height ?? null,
      base_z: null,
    };
  }
  const opening = doc.openings[id];
  if (!opening) return null;
  return {
    label: { door: "puerta", window: "ventana", pass: "paso" }[opening.type],
    component: opening.component,
    width: opening.width,
    depth: null,
    height: null,
    base_z: opening.sill ?? null,
  };
}
const sizeOf = ({ width, depth, height, base_z }: Editable): Record<string, number> =>
  Object.fromEntries(
    Object.entries({ width, depth, height, base_z }).filter(
      (entry): entry is [string, number] => entry[1] !== null,
    ),
  );

function describe({ doc, parts }: ComponentPromptInput, id: string): string {
  const piece = pieceOf(doc, id);
  if (!piece) return "";
  const kind = kindOf(doc, id);
  const drawn = parts(doc, id);
  const groups = [...new Set(drawn.map((part) => part.group))];
  const lines = groups.map((group) => {
    const items = drawn.filter((part) => part.group === group);
    const present = items.filter((part) => !part.hidden);
    const some = items[0] as DrawnPart;
    const same = items.every(
      (part) => part.surface === some.surface && part.material === some.material,
    );
    const facts = (part: DrawnPart): string =>
      [
        part.hidden ? "sacada" : null,
        part.surface,
        part.material,
        `${Math.round(part.w)}×${Math.round(part.d)}×${Math.round(part.h)} mm a ${Math.round(part.z)} de la base`,
      ]
        .filter(Boolean)
        .join(", ");
    const name =
      items.length > 1
        ? countWords(group, present.length, kind)
        : partName(group, kind ? { kind } : {});
    if (items.length > MAX_LISTED && same) {
      return `- ${group} (${name}): ${some.id} a ${items.at(-1)?.id}; ${facts(some)}`;
    }
    return items.length === 1 && some.id === group
      ? `- ${group} (${name}): ${facts(some)}`
      : `- ${group} (${name}): ${items.map((part) => `${part.id} ${facts(part)}`).join("; ")}`;
  });
  return `${JSON.stringify({ id, nombre: piece.label, tipo: kind ?? (doc.walls[id] ? "muro" : "vano"), ...sizeOf(piece) })}
Partes (grupo: cada parte, ancho×fondo×alto):
${lines.join("\n") || "- ninguna con nombre"}
Ya cambiado: ${piece.component ? JSON.stringify(piece.component) : "nada"}${installed(doc, id)}`;
}

/** Sus desagües y ventilaciones, que son puntos de la instalación y no partes. */
function installed(doc: PlanDoc, id: string): string {
  const lines = pointParts(doc, id).map(({ part, point: { host, label, service } }) => {
    const height = host.on === "wall" && host.z !== undefined ? `, a ${host.z} mm del piso` : "";
    return `${part} (${label ?? (service === "drain" ? "desagüe" : "ventilación")}${height})`;
  });
  return lines.length > 0 ? `\nYa tiene: ${lines.join("; ")}` : "";
}
const MAX_LISTED = 8;
