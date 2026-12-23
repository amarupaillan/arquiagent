import type { Op } from "@arquiagent/ops-schema";
import type { PlanDoc } from "@arquiagent/plan-contract";

import { findColour, toned } from "../colours.ts";
import {
  admits,
  finishMaterial,
  finishName,
  materialOf,
  normalFinish,
  rankMaterials,
} from "../materials.ts";
import { movedTargets, partFinishes } from "../plan-scene.ts";
import { type Finish, type SceneDoc, targetParts } from "../scene.ts";
import { planSolids } from "../solids.ts";
import {
  BUT,
  CLEAR,
  type FinishTalk,
  finishTalk,
  NEW_THING,
  NEXT_SURFACE,
  PIECES,
  PLAN_ORDER,
  SAID_WITHOUT,
  type SceneAnswer,
  SURFACE,
  surfaceOf,
  swapsPiece,
  UP_DOWN,
  WHERE,
  otherFinish,
  rankWanted,
  whatIsWanted,
  whichPlace,
  withoutPlace,
} from "./finish.ts";
import { piecesNamed, THING } from "./named.ts";
import { partsIn, readPart, type SaidPart } from "./parts.ts";
import { finishesSaid } from "./said.ts";
import { readSpec, type Spec } from "./spec.ts";

export interface OrderTalk extends FinishTalk {
  readonly plan: PlanDoc;
  /** Where the last finish of the conversation went: "no, 20x20" is about that one. */
  readonly last?: readonly string[];
}

export type FinishOp = Extract<
  Op,
  { op: "finish.set" | "finish.clear" | "zone.add" | "zone.delete" }
>;
export interface FinishOption {
  readonly label: string;
  readonly ops: readonly FinishOp[];
}
export type FinishAnswer =
  /** Without `ops`, it was already like that. */
  | { readonly kind: "ops"; readonly ops: readonly FinishOp[]; readonly said: string }
  | { readonly kind: "question"; readonly text: string; readonly options: readonly FinishOption[] }
  /** Only a part of it was understood. Nothing is done: whoever knows more reads the whole phrase. */
  | { readonly kind: "partial"; readonly left: readonly string[]; readonly best?: FinishOption };

type SetOp = Extract<Op, { op: "finish.set" }>;

const TILE_WORDS = /\b(?:palmetas?|baldosas?)\b/;
/** Words that say there are tiles, or how big, and not what they are made of. */
const GENERIC = /\b(?:palmetas?|formatos?|tamanos?|medidas?)\b/g;
const CORRECTS = /^\s*(?:no+|nop|pero)\s*(?:[,.;:]+\s*|(?=(?:que|era|es|mejor|con|de|en)\b|\d))+/;
const TONE = /\b(?:(?:un\s+poco|poquito|algo|mucho)\s+)?mas\s+(clar|oscur)\w*\b/;

/**
 * Reads the whole of an order about finishes, with any size of tile, joint, colour and part of a
 * piece. When a word is left that it does not know, it does not guess: `partial`. `undefined`: the
 * phrase is about something else.
 */
export function finishOrder(phrase: string, talk: OrderTalk): FinishAnswer | undefined {
  const plain = phrase
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/\bpavimentos?\b/g, "piso")
    .replace(/\bsin\s+brillo\b/g, " ")
    // "A dos manos" is how it is painted, and "la pared de la esquina", which one was touched.
    .replace(/\b(?:a|con|de)?\s*(?:\d|una|dos|tres)\s+(?:manos?|capas?)\b/g, " ")
    .replace(/\b(muro|pared)\s+de\s+la\s+esquina\b/g, "$1")
    .replace(/[¿?¡!«»"]/g, " ");
  // "¿El piso es de porcelanato?" asks: it does not order.
  if (/[¿?]/.test(phrase) && !ASKS_TO_DO.test(plain)) return undefined;
  const text = plain.replace(CORRECTS, "");
  const but = BUT.exec(text);
  if (but !== null) {
    const answer = without(text, but.index, talk);
    if (answer !== null) return answer && settled(answer, talk);
  }
  const answer = eachPart(text, talk) ?? one(text, talk, text !== plain);
  return answer && settled(answer, talk);
}

/** "¿Puede poner…?", "¿y si fuera…?", "¿cómo se vería…?": a question that asks for a change. */
const ASKS_TO_DO =
  /\b(?:pued\w*|podr\w*|podemos|pon\w*|pong\w*|cambi\w*|coloc\w*|coloq\w*|pint[aeo]\w*|saqu\w*|sac[ao]\w*|quit\w*|dej\w*|us[ae]\w*|haga|haz|quier\w*|quisiera|si|veria|quedaria)\b/;

/**
 * "El piso gris menos alrededor del mesón". Nobody here knows how to leave a part out, so that is what
 * is said, and what is offered is the rest. `null`: they are walls, and that has its own question.
 */
function without(text: string, at: number, talk: OrderTalk): FinishAnswer | undefined | null {
  const [head, tail] = [text.slice(0, at).trim(), text.slice(at).trim()];
  const surface = surfaceOf(head);
  if (surface === "walls" || (surface === undefined && talk.picked?.entity_type === "wall")) {
    return null;
  }
  const answer = one(head, talk, false);
  if (answer === undefined) return one(text, talk, false) && { kind: "partial", left: [tail] };
  if (answer.kind === "question") return { kind: "partial", left: [tail] };
  if (answer.kind === "partial") return { ...answer, left: [...answer.left, tail] };
  return {
    kind: "partial",
    left: [tail],
    ...(answer.ops.length > 0 ? { best: { label: answer.said, ops: answer.ops } } : {}),
  };
}

/** "Piso de porcelanato 20x20 y muros de cerámica blanca": each surface with what was said of it. */
function eachPart(text: string, talk: OrderTalk): FinishAnswer | undefined {
  const parts = text.split(NEXT_SURFACE);
  const surfaces = new Set(parts.map(surfaceOf));
  if (parts.length < 2 || surfaces.size < 2) return undefined;
  const says = (part: string): boolean => {
    const { tile, joint, laying, rest } = readSpec(part);
    const named = (rankMaterials(withoutPlace(rest))[0]?.score ?? 0) >= 3;
    return named || (tile ?? joint ?? laying ?? findColour(rest)) !== undefined;
  };
  if (!parts.every(says)) return undefined;
  const answers = parts.map((part) => one(part, talk, false));
  if (!answers.every((a) => a?.kind === "ops")) return { kind: "partial", left: [text] };
  return { kind: "ops", ops: answers.flatMap((a) => a.ops), said: "" };
}

function one(text: string, talk: OrderTalk, corrects: boolean): FinishAnswer | undefined {
  const picked = PIECES.includes(talk.picked?.entity_type ?? "")
    ? talk.picked?.entity_id
    : undefined;

  if (!PLAN_ORDER.test(text) && (CLEAR.test(text) || SAID_WITHOUT.test(text))) {
    const part = readPart(text, talk.plan, picked);
    if (part !== undefined) return clearPart(part, talk);
  }

  const spec = readSpec(text);
  // Without the joint: "junte las mesas" is for the plan, and "junta negra" is not.
  if (PLAN_ORDER.test(spec.rest) || NEW_THING.test(text) || swapsPiece(text)) return undefined;
  const left: string[] = [];
  const jointColour = spec.jointSaid === undefined ? undefined : findColour(spec.jointSaid);
  let rest = spec.rest;
  if (spec.jointSaid !== undefined) rest += ` ${jointColour ? jointColour.rest : spec.jointSaid}`;
  const said: Said = {
    ...spec,
    ...(spec.joint === undefined
      ? {}
      : { joint: { ...spec.joint, ...(jointColour ? { color: jointColour.hex } : {}) } }),
    ...(spec.joint === undefined && jointColour ? { joint: { color: jointColour.hex } } : {}),
  };

  const part = readPart(rest, talk.plan, picked);
  if (part === "several") return { kind: "partial", left: [text] };
  if (part !== undefined) rest = part.rest;
  const tiles = TILE_WORDS.test(rest) || /\bformato\b/.test(rest);
  rest = rest.replace(GENERIC, " ");

  const tone = TONE.exec(rest)?.[1];
  if (tone !== undefined) rest = rest.replace(TONE, " ");
  const wanted = otherFinish(rest) ?? whatIsWanted(rest) ?? rest;
  const colour = findColour(withoutPlace(wanted));
  const sized =
    said.tile !== undefined ||
    said.joint !== undefined ||
    said.laying !== undefined ||
    said.jointSaid !== undefined;
  // "Baldosa" says little by itself: of what it is depends on where it goes.
  const families = rankWanted(wanted.replace(TILE_WORDS, " "));
  const named = (families[0]?.score ?? 0) >= 3;
  if (said.odd !== undefined) {
    // "La cocina es de 5 x 4 metros" is about the room.
    if (!named && !tiles) return undefined;
    left.push(said.odd);
  }
  const change: Change = {
    said,
    colour: colour?.hex,
    tone,
    toTop: /\b(?:hasta|al|a)\b.*\b(?:cielo|techo|arriba|tope)\b/.test(rest),
    left,
  };

  let answer: FinishAnswer | undefined;
  let material: string | undefined;
  if (named || CLEAR.test(text) || SAID_WITHOUT.test(text)) {
    const found = finishTalk(rest.replace(families.length > 0 ? TILE_WORDS : /$^/, " "), talk);
    if (found === undefined) return undefined;
    const lost = found.kind === "question" && found.text === WHERE;
    const onLast = !SURFACE.test(rest) && piecesNamed(rest, talk.plan) === undefined;
    if (named && onLast && talk.last?.length && (lost || corrects)) {
      answer = onSame(rest, talk.last, change, talk) ?? merged(found, change, talk);
    } else if (lost && isSurface(families[0]?.key)) {
      answer = askWhere(change, talk, families[0]?.key);
    } else answer = merged(found, change, talk);
    material = families[0]?.key;
  } else {
    // "Suba la cenefa blanca 10" moves it.
    if (UP_DOWN.test(rest)) return undefined;
    // "El mesón es de 150 x 70" is about its size.
    if (said.tile !== undefined && !tiles && (THING.test(rest) || !talk.last?.length)) {
      if (!SURFACE.test(rest)) return undefined;
    }
    if (!sized && !tiles && colour === undefined && tone === undefined && !said.rotation) {
      return undefined;
    }
    const place = placeFor(rest, talk, corrects);
    if (place === undefined) return sized || tiles ? askWhere(change, talk) : undefined;
    if ("kind" in place) return place;
    const adjusted = adjust(place, change, talk, sized || tiles);
    if (adjusted === undefined) return { kind: "partial", left: [text] };
    answer = adjusted;
    const first = "ops" in answer ? answer.ops.find((op) => op.op === "finish.set") : undefined;
    material = first && "finish" in first ? first.finish.material : undefined;
  }
  if (part !== undefined) answer = onPart(answer, part, talk);
  if (answer.kind === "partial") return answer;

  const heights = (answer.kind === "ops" ? answer.ops : answer.options.flatMap((o) => o.ops)).some(
    (op) => op.op === "finish.set" && op.finish.up_to_z !== undefined,
  );
  left.push(
    ...unknownWords(
      (colour?.rest ?? withoutPlace(wanted)).replace(answer.kind === "question" ? BUT : /$^/, " "),
      talk.plan,
      material,
      heights || answer.kind === "question",
    ),
  );
  if (left.length === 0) return answer;
  // What was said not to be is never offered.
  if (left.includes("no")) {
    const refuses = answer.kind === "question" && answer.options.length === 0;
    return refuses ? answer : { kind: "partial", left: [text] };
  }
  const best = answer.kind === "ops" ? { label: answer.said, ops: answer.ops } : undefined;
  return { kind: "partial", left, ...(best === undefined ? {} : { best }) };
}

/** "No, de cerámica": another finish where the last one went. */
function onSame(
  rest: string,
  last: readonly string[],
  change: Change,
  talk: OrderTalk,
): FinishAnswer | undefined {
  const { picked: _picked, ...far } = talk;
  void _picked;
  const found = finishTalk(`${rest} en el piso`, { ...far, space: "*" });
  if (found === undefined) return undefined;
  const move = (ops: readonly { op: string }[]) => {
    const set = (ops as readonly FinishOp[]).find((op) => op.op === "finish.set");
    return set && "finish" in set
      ? last.map((target) => ({ op: "finish.set" as const, target, finish: set.finish }))
      : [];
  };
  return merged(
    found.kind === "ops"
      ? { kind: "ops", ops: move(found.ops), said: "" }
      : { ...found, options: found.options.map((o) => ({ ...o, ops: move(o.ops) })) },
    change,
    talk,
  );
}

type Said = Omit<Spec, "joint"> & {
  readonly joint?: NonNullable<Finish["joint"]> & Pick<NonNullable<Spec["joint"]>, "step">;
};
interface Change {
  readonly said: Said;
  readonly colour: string | undefined;
  readonly tone: string | undefined;
  /** "Hasta el cielo": a height that was there goes away. */
  readonly toTop: boolean;
  /** What the material cannot have is added here. */
  readonly left: string[];
}

const USUAL_JOINT_MM = 3;
/** Puts what was said on top of a finish. What its material does not admit is not lost: `left`. */
function withChange(base: Finish, { said, colour, tone, left }: Change): Finish {
  const can = admits(base.material);
  const out: Finish = { ...base };
  const own = finishName({ material: base.material }).toLowerCase();
  if (colour !== undefined) {
    if (can.color) out.color = colour;
    else if (findColour(own)?.hex !== colour) left.push("color");
  }
  if (tone !== undefined) {
    if (can.color) out.color = toned(out.color ?? hexOf(out), tone === "clar" ? 0.09 : -0.09);
    else left.push("tono");
  }
  if (said.tile !== undefined) {
    if (can.tile) out.tile = said.tile;
    else left.push("palmeta");
  }
  if (said.joint !== undefined) {
    const { step, ...joint } = said.joint;
    if (can.joint) {
      const now = out.joint?.mm ?? USUAL_JOINT_MM;
      const mm = step === "wider" ? Math.min(now * 2, 30) : Math.max(now / 2, 1);
      out.joint = { ...out.joint, ...joint, ...(step === undefined ? {} : { mm }) };
    } else if (said.joint.mm !== 0) left.push("junta");
  }
  if (said.laying !== undefined) {
    if (can.laying) out.laying = said.laying;
    else left.push("forma de poner");
  }
  if (said.rotation !== undefined) out.rotation = said.rotation;
  return out;
}

const hexOf = (finish: Finish): string => {
  const [r, g, b] = finishMaterial(finish)?.color ?? [0.7, 0.7, 0.7];
  return `#${[r, g, b]
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

/** The same answer, with the size, the joint and the colour in each finish it puts. */
function merged(answer: SceneAnswer, change: Change, talk: OrderTalk): FinishAnswer {
  const finishOf = (op: SetOp): Finish => {
    const named = normalFinish(op.finish);
    const there = currentAt(talk.scene, op.target) ?? zoneFinish(talk.plan, op.target);
    if (there?.material !== named.material) return withChange(named, change);
    // The same material again changes only what was said: "porcelanato gris oscuro" keeps its size.
    const same: Finish = { ...there, ...named };
    if (change.toTop) delete same.up_to_z;
    return withChange(same, change);
  };
  const dress = (ops: readonly { op: string }[]): FinishOp[] =>
    (ops as readonly FinishOp[]).map((op) =>
      op.op === "finish.set" ? { ...op, finish: finishOf(op) } : op,
    );
  if (answer.kind === "ops") return { ...answer, ops: dress(answer.ops) };
  return {
    ...answer,
    options: answer.options.map(({ label, ops }) => {
      const dressed = dress(ops);
      const set = ops.find((op) => op.op === "finish.set");
      const now = dressed.find((op) => op.op === "finish.set");
      const plainName = set && "finish" in set && materialOf(set.finish.material)?.name === label;
      return { label: plainName && now ? finishName(now.finish) : label, ops: dressed };
    }),
  };
}

function currentAt(scene: Pick<SceneDoc, "materials">, target: string): Finish | undefined {
  const { piece, slot } = targetParts(target);
  const keys = [target, piece, piece.split("/")[0] ?? piece, ...(slot ? [`*:${slot}`] : [])];
  const key = keys.find((k) => Object.hasOwn(scene.materials, k));
  const found = key === undefined ? undefined : scene.materials[key];
  return found && normalFinish(found);
}

interface Spot {
  readonly keys: readonly string[];
  /** Finishes of single faces or rooms that this one replaces. */
  readonly within: readonly string[];
  readonly yes?: { readonly text: string; readonly label: string };
}

/** What was named, or else what was being talked about, or else what is touched. */
function placeFor(
  text: string,
  talk: OrderTalk,
  corrects: boolean,
): Spot | FinishAnswer | undefined {
  const says = SURFACE.test(text) || piecesNamed(text, talk.plan) !== undefined;
  const last = talk.last?.length ? { keys: talk.last, within: [] } : undefined;
  if (!says && last && (corrects || talk.picked === undefined)) return last;
  const { target, doubt } = whichPlace(text, talk);
  if (target === undefined) {
    if (doubt !== undefined) return { kind: "question", text: doubt.text, options: [] };
    return says ? undefined : last;
  }
  return {
    keys: [target.key, ...target.more],
    within: target.within,
    ...(doubt === undefined ? {} : { yes: { text: doubt.text, label: doubt.yes } }),
  };
}

/** Changes the finish that is there. Where there is none, the usual one for that place. */
function adjust(
  { keys, within, yes }: Spot,
  change: Change,
  talk: OrderTalk,
  tiled: boolean,
): FinishAnswer | undefined {
  const finishFor = (key: string): Finish | undefined => {
    const now = currentAt(talk.scene, key) ?? zoneFinish(talk.plan, key);
    if (now !== undefined) {
      const can = admits(now.material);
      const fits = (!tiled || can.tile) && (change.colour === undefined || can.color);
      if (fits) return withChange(now, change);
      if (!tiled) return undefined;
    }
    const usual = usualFor(key, tiled, change.colour !== undefined, talk.plan);
    if (usual === undefined || (now === undefined && change.tone !== undefined)) return undefined;
    // A grey floor that gets tiles keeps on being grey.
    const colour = now !== undefined && admits(now.material).color ? now.color : undefined;
    return withChange({ material: usual, ...(colour ? { color: colour } : {}) }, change);
  };
  const [first = ""] = keys;
  // "El piso gris claro" may be tiles, resin or cement: only the person knows.
  const there = currentAt(talk.scene, first) ?? zoneFinish(talk.plan, first);
  if (!tiled && slotOf(first) === "floor" && there === undefined) {
    if (change.colour === undefined) return undefined;
    return {
      kind: "question",
      text: "¿De qué material lo quiere?",
      options: ["porcelanato", "epoxico", "microcemento"].filter(materialOf).map((material) => {
        const finish = withChange({ material }, change);
        return {
          label: finishName(finish),
          ops: keys.map((target): FinishOp => ({ op: "finish.set", target, finish })),
        };
      }),
    };
  }
  const ops: FinishOp[] = within.map((target) => ({ op: "finish.clear", target }));
  for (const target of keys) {
    const finish = finishFor(target);
    if (finish === undefined) return undefined;
    ops.push({ op: "finish.set", target, finish });
  }
  if (yes === undefined) return { kind: "ops", ops, said: "" };
  return { kind: "question", text: yes.text, options: [{ label: yes.label, ops }] };
}

const zoneFinish = (plan: PlanDoc, key: string): Finish | undefined => plan.zones?.[key]?.finish;

function slotOf(target: string): "floor" | "walls" | "ceiling" | "piece" {
  const { piece, slot } = targetParts(target);
  if (slot === "floor" || /^z\d+$/.test(piece)) return "floor";
  if (slot === "ceiling") return "ceiling";
  return slot === undefined ? "piece" : "walls";
}

function usualFor(
  target: string,
  tiled: boolean,
  coloured: boolean,
  plan: PlanDoc,
): string | undefined {
  const slot = slotOf(target);
  if (tiled) return slot === "floor" ? "porcelanato" : slot === "walls" ? "ceramica" : undefined;
  if (!coloured) return undefined;
  if (slot !== "piece" || plan.soffits[target] || plan.ceilings[target]) return "pintura";
  return plan.equipment[target] ? "pintura-electrostatica" : "pintura-satinada";
}

/** The same change in the floor or in the walls. What is there now keeps what was not said. */
function askWhere(change: Change, talk: OrderTalk, named?: string): FinishAnswer {
  const inside = talk.picked?.spaces[0] ?? talk.space ?? "*";
  const option = (label: string, target: string, usual: string): FinishOption => {
    const now = currentAt(talk.scene, target);
    const keeps = now !== undefined && (named === undefined || now.material === named);
    const base = keeps && admits(now.material).tile ? now : { material: named ?? usual };
    return { label, ops: [{ op: "finish.set", target, finish: withChange(base, change) }] };
  };
  const walls = option("En los muros", `${inside}:walls`, "ceramica");
  return {
    kind: "question",
    text: "¿Dónde la pongo?",
    options:
      named !== undefined && PAINTED.test(named)
        ? [walls, option("En el cielo", `${inside}:ceiling`, named)]
        : [option("En el piso", `${inside}:floor`, "porcelanato"), walls],
  };
}
const PAINTED = /^(?:pintura|yeso|cielo|pvc)/;
const POURED = /^(?:epoxico|microcemento|hormigon|vinilico|goma|piso)/;
/** Of a room, and not of a piece: copper with nothing touched is not offered for the floor. */
const isSurface = (id = ""): boolean => admits(id).tile || PAINTED.test(id) || POURED.test(id);

/** The finish goes on a part, and not on the whole piece. */
function onPart(answer: FinishAnswer, part: SaidPart, talk: OrderTalk): FinishAnswer {
  if (answer.kind === "partial") return answer;
  const { solids } = planSolids(talk.plan);
  let missing = false;
  const move = (ops: readonly FinishOp[]): FinishOp[] =>
    ops.flatMap((op): FinishOp[] => {
      if (op.op !== "finish.set" || targetParts(op.target).slot !== undefined) return [op];
      const own = partsIn(solids, op.target, part.parts);
      if (own.length === 0) missing = true;
      return own.map((name) => ({ ...op, target: `${op.target}/${name}` }));
    });
  if (answer.kind === "ops") {
    const ops = move(answer.ops);
    if (!missing) return { ...answer, ops };
    return {
      kind: "question",
      text: `En esa pieza no tengo ${part.name} por separado. ¿Se lo pongo a la pieza entera?`,
      options: [{ label: "A la pieza entera", ops: answer.ops }],
    };
  }
  return { ...answer, options: answer.options.map((o) => ({ ...o, ops: move(o.ops) })) };
}

function clearPart(part: SaidPart | "several", talk: OrderTalk): FinishAnswer | undefined {
  if (part === "several") return { kind: "partial", left: ["varias partes"] };
  const { target } = whichPlace(part.rest, talk);
  if (target === undefined) return undefined;
  const ops = [target.key, ...target.more]
    .flatMap((piece) => part.parts.map((name) => `${piece}/${name}`))
    .filter((key) => Object.hasOwn(talk.scene.materials, key))
    .map((key): FinishOp => ({ op: "finish.clear", target: key }));
  // "Quite el respaldo" takes away the part itself, and that is not a finish.
  return ops.length === 0 ? undefined : { kind: "ops", ops, said: "" };
}

/** Words of asking, of courtesy and of joining: they do not change what is asked. */
const FILLER = new Set(
  (
    "a al algo ahi ahora aqui aca alla asi bien bueno ya como con cual cuando color colores colocar " +
    "coloca coloque colocale coloquele cambia cambie cambiar cambiame cambiele cambialo cambielo por " +
    "da dale de deja deje dejar dejalo dejelo dejame del el ella ellos en entonces era es esa ese eso " +
    "esta este esto favor fuera gracias gusta gustaria ha hace hacer haz haga hay hasta la las le les " +
    "lo los me mejor mi mismo misma misma muy necesito nos o ok oiga oye para pero pinta pinte " +
    "pintar pintalo pintelo pon ponga poner ponle pongale ponerle ponme pongame ponerlo ponlo pongalo " +
    "porfa porfavor podria podrias podemos puede puedes pueden puedo que quede quedar queda queremos " +
    "quiere quiero quisiera sea sean ser si solo son su sus tal tambien tenga tengan tener tiene tipo " +
    "toda todas todo todos tu un una uno unas unos usa use usar vaya va y yo cocina recinto espacio " +
    "zona parte pieza entero entera completo completa todavia material terminacion terminaciones " +
    "revestimiento revestimientos recubrimiento acabado superficie tono metro metros mts alto altura " +
    "piso pisos suelo muro muros pared paredes cielo cielos techo diferente otro otra nuevo nueva " +
    "listo perfecto claro bonito bonita lindo linda mm cm m media desde entre " +
    "arriba tope sobre sube suba subir subale baja baje poco hacia dije digo decia pedi cambiemos " +
    "pongamos pone ponen colocamos usemos sacando saca saque sin"
  ).split(" "),
);

/** "Póngale", "sáquelo", "cámbiemela": the orders about finishes, however they end. */
const VERB = /^(?:pon|saqu|sac|quit|retir|cambi|reempla|dej|pint|coloc|coloqu|ech|us)\w*$/;

/** What nobody has read yet. A number that is not a size nor a height is always one of them. */
function unknownWords(
  text: string,
  plan: PlanDoc,
  material: string | undefined,
  heights: boolean,
): string[] {
  const labels = new Set(
    Object.values(plan.equipment)
      .flatMap(({ label }) => plainWords(label))
      .concat(Object.values(plan.spaces).flatMap(({ name }) => plainWords(name)))
      .map(stem),
  );
  return plainWords(text).filter((word) => {
    if (FILLER.has(word) || VERB.test(word) || THING.test(word) || labels.has(stem(word)))
      return false;
    if (/^\d/.test(word)) return !heights;
    if (heights && NUMBERS.has(word)) return false;
    return !rankMaterials(word).some(({ key }) => key === material);
  });
}
const NUMBERS = new Set(
  (
    "un uno dos tres cuatro cinco seis siete ocho nueve diez veinte treinta cuarenta cincuenta sesenta " +
    "setenta ochenta noventa cien ciento doscientos medio media"
  ).split(" "),
);
const plainWords = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .match(/[a-z]+|\d+(?:[.,]\d+)?/g) ?? [];
const stem = (word: string): string => word.replace(/(?:es|s)$/, "");

/** In terms of what the plan keeps, with the words for what it really does. */
function settled(answer: FinishAnswer, { plan, scene }: OrderTalk): FinishAnswer {
  if (answer.kind === "question") {
    const options = answer.options.map((o) => ({ ...o, ops: planOps(plan, o.ops) }));
    return { ...answer, options };
  }
  if (answer.kind === "partial") {
    if (answer.best === undefined) return answer;
    const ops = planOps(plan, answer.best.ops);
    return { ...answer, best: { label: finishesSaid(plan, ops) ?? answer.best.label, ops } };
  }
  const said = finishesSaid(plan, answer.ops) ?? answer.said;
  const same = answer.ops.every(
    (op) =>
      op.op === "finish.set" &&
      JSON.stringify(sorted(currentExactly(scene, plan, op.target))) ===
        JSON.stringify(sorted(op.finish)),
  );
  if (same) return { kind: "ops", ops: [], said: `Ya está así: ${said}` };
  return { kind: "ops", ops: planOps(plan, answer.ops), said };
}

function currentExactly(scene: SceneDoc, plan: PlanDoc, target: string): Finish | undefined {
  const own = Object.hasOwn(scene.materials, target) ? scene.materials[target] : undefined;
  const found = own ?? zoneFinish(plan, target);
  return found && normalFinish(found);
}
const sorted = (finish: Finish | undefined): unknown =>
  finish && [
    finish.material,
    finish.color,
    finish.tile?.w,
    finish.tile?.h,
    finish.joint?.mm,
    finish.joint?.color,
    finish.laying,
    finish.rotation,
    finish.up_to_z,
  ];

/**
 * A space without a name changes of id: what the plan keeps under the old one goes away with it, or
 * it would show up again when the new one is taken off.
 */
export function planOps(plan: PlanDoc, ops: readonly FinishOp[]): FinishOp[] {
  const old = new Map<string, string[]>();
  for (const [from, to] of movedTargets(plan)) old.set(to, [...(old.get(to) ?? []), from]);
  const kept = { ...partFinishes(plan), ...plan.finishes };
  return ops.flatMap((op): FinishOp[] => {
    if (op.op !== "finish.set" && op.op !== "finish.clear") return [op];
    const gone = (old.get(op.target) ?? []).map((target): FinishOp => ({
      op: "finish.clear",
      target,
    }));
    if (op.op === "finish.clear" && !Object.hasOwn(kept, op.target)) return gone;
    return [...gone, op];
  });
}
