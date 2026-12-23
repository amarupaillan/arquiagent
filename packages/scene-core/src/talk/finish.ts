import type { PlanDoc } from "@arquiagent/plan-contract";

import { materialOf, rankMaterials } from "../materials.ts";
import { type Finish, type SceneDoc, type SceneOp, targetParts } from "../scene.ts";
import type { EntityType, FaceName } from "../types.ts";
import { heightIn } from "./height.ts";
import { piecesNamed, THING } from "./named.ts";

/** What the person was touching when they spoke. */
export interface Picked {
  readonly entity_id: string;
  readonly entity_type: EntityType;
  readonly face?: FaceName;
  /** Spaces that the touched face looks into. */
  readonly spaces: readonly string[];
  /** Area of floor with its own finish, when that is what was touched. */
  readonly zone?: string;
}

export interface FinishTalk {
  readonly scene: SceneDoc;
  /** To find a piece by its name. Without it, a phrase is always about what was touched. */
  readonly plan?: PlanDoc;
  readonly picked?: Picked;
  /**
   * The space the person is in or looking at: for "el piso" with nothing touched. "*" is every space:
   * seen from outside, painting only one of them looks as if nothing had happened.
   */
  readonly space?: string;
  /** Faces of walls that look into a space, as "w1:left". */
  readonly facesOf?: (space: string) => readonly string[];
}

export interface SceneOption {
  readonly label: string;
  readonly ops: readonly SceneOp[];
}

export type SceneAnswer =
  | { readonly kind: "ops"; readonly ops: readonly SceneOp[]; readonly said: string }
  | { readonly kind: "question"; readonly text: string; readonly options: readonly SceneOption[] };

/** Words of an order that changes the plan. Those are not for this file, whatever else they name. */
export const PLAN_ORDER =
  /\b(muev\w*|mover\w*|corr[aei]\w*|gir[ae]\w*|rot[ae]\w*|bot[ae]\w*|borr\w*|demol\w*|derrib\w*|agrand\w*|achi[cq]\w*|ensanch\w*|alarg\w*|acort\w*|tir[ae]\w*|peg[au]\w*|junt[ae]\w*|aline\w*|centr[ae]\w*|agreg\w*|levant\w*|constru\w*|traslad\w*|llev[ae]\w*)\b/;
/** Up and down move things, except when what goes up is the finish: "suba la cerámica a 2,40". */
export const UP_DOWN = /\b(sub[aei]\w*|baj[ae]\w*)\b/;
export const CLEAR = /\b(sac[ao]\w*|saqu\w*|quit\w*|retir\w*|elimin\w*)\b/;
/** What a finish is called without saying which one. */
const FINISH_WORDS =
  "(?:ceramicas?|azulejos?|baldosas?|palmetas?|porcelanatos?|pinturas?|terminacion(?:es)?|revestimientos?|recubrimientos?|enchapes?|estucos?|colou?r(?:es)?)";
export const FINISH = new RegExp(`\\b${FINISH_WORDS}\\b`);
/** "sin cerámica", but not "sin brillo". */
export const SAID_WITHOUT = new RegExp(`\\bsin\\s+${FINISH_WORDS}\\b`);
/** "Saque la cerámica y ponga pintura": what goes there after what was taken off. */
const INSTEAD =
  /\b(?:sac|saqu|quit|retir|elimin)\w*\b.*?\b((?:pon\w*|pint[ae]\w*|colo[cq]\w*|ech\w*|us[ae]\w*|dej\w*)\b.*)$/;
const WITHOUT_AND = new RegExp(`\\bsin\\s+${FINISH_WORDS}\\b[^,;.]*?(?=[,;.]|\\sy\\s|$)`, "g");
export const SURFACE = /\b(pisos?|suelo|cielos?|techo|muros?|pared(?:es)?)\b/;
const NO =
  /\bno\s+(?:(?:le|les|la|lo|las|los|me|se)\s+)*(?:pon\w*|quier\w*|us[ae]\w*|coloq\w*|pint\w*|dej\w*)\b/;
export const EVERY = /\b(tod[oa]s?|resto|completa?)\b/;
/** "Menos el de la puerta", and not "menos ancha" nor "más o menos". */
export const BUT =
  /(?<!\bo\s)\b(?:menos|excepto|salvo)\b(?!\s+(?:anch|grues|brill|oscur|clar|intens|fuert)\w*)/;
/** What is asked when the finish is clear and its place is not. */
export const WHERE = "¿Dónde la pongo? Toque un muro, el piso o el cielo.";
const SURFACE_NAMES = "(?:pisos?|suelo|cielos?|techo|muros?|pared(?:es)?)";
/** Between "piso de porcelanato gris" and "muros de cerámica blanca". */
export const NEXT_SURFACE = new RegExp(
  `\\s*(?:[,;]|\\by\\b)\\s*(?=(?:(?:en|para|a|al|con|tod[oa]s)\\s+)*(?:(?:el|los|la|las)\\s+)?${SURFACE_NAMES}\\b)`,
);
/** A height as it starts, and not a tile of 20x20, an angle or two coats of paint. */
const HEIGHT =
  "(?:(?:\\d+(?:[.,]\\d+)?|un|uno|dos|tres|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscientos|medio)\\b(?!\\s*(?:x|por|grados?|manos?|capas?|colou?res|tonos?|lados?|muros?|paredes)\\b)|metro\\b|media\\s+altura)";
const UP_TO = [
  /\b(?:hasta|(?:sub|baj)\w*\b.*\ba)\b(.*)$/,
  new RegExp(`\\ba\\s+(?:una\\s+altura\\s+de\\s+)?(${HEIGHT}.*)$`),
  new RegExp(`.*\\b(?:de|con)\\s+(${HEIGHT}.*?)\\s+(?:de\\s+)?(?:alto|altura)\\b`),
  new RegExp(`\\b(?:alto|altura)\\s+(?:de\\s+)?(${HEIGHT}.*)$`),
];
/** Where it starts, when that is not the floor: "entre 0,90 y 1,50", "desde 0,90 hasta 2,10". */
const FROM = [
  new RegExp(`\\bentre\\s+(?:los\\s+|las\\s+)?${HEIGHT}.*?\\sy\\s+(.*)$`),
  new RegExp(`\\b(?:desde|de)\\s+(?:los\\s+|las\\s+)?${HEIGHT}.*?\\s(?:a|hasta)\\s+(.*)$`),
  new RegExp(`\\b(?:desde|sobre|arriba\\s+de)\\s+(?:los\\s+|las\\s+)?${HEIGHT}()`),
];
export const NEW_THING = new RegExp(
  `\\b(?:un|una|unos|unas|otro|otra|pon(?:ga|gale|le|er)?|coloque|coloca|instale|instala)\\s+(?:nuevo\\s+|nueva\\s+)?${THING.source}`,
);
/** "Cambia la campana por una de acero", and not "cambia la cerámica por pintura". */
const SWAP =
  /\b(?:cambi\w*|reempla[cz]\w*|sustitu\w*)\s+(?:(.*?)\s+)?por\s+((?:un|una|uno|otr[oa])\b)?(.*)$/;
/** Furniture and openings, that have to be touched to take a finish. */
export const PIECES = ["equipment", "element", "opening", "soffit"];

/**
 * Reads an order about finishes: "ponle cerámica blanca hasta dos metros diez", "el piso de
 * porcelanato gris", "sácale la cerámica". It is code, not a model: instant, free and the same every
 * time. `undefined` means the phrase is about something else and goes on to the plan orders.
 */
export function finishTalk(phrase: string, talk: FinishTalk): SceneAnswer | undefined {
  const plain = phrase
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();
  if (PLAN_ORDER.test(plain) || NEW_THING.test(plain) || swapsPiece(plain)) return undefined;
  const named = FINISH.test(plain);
  const known = (rankMaterials(withoutPlace(plain))[0]?.score ?? 0) >= 3;
  if (UP_DOWN.test(plain) && !named && (!known || THING.test(plain))) return undefined;
  const several = eachSurface(plain, talk);
  if (several !== undefined) return several;
  const { target, doubt } = whichPlace(plain, talk);

  const instead = known ? otherFinish(plain) : undefined;
  if (instead === undefined && (CLEAR.test(plain) || SAID_WITHOUT.test(plain))) {
    // "Quite la puerta" takes the door away: only a finish is taken off here.
    if (!named) return undefined;
    if (target === undefined) return doubt && ask(doubt);
    const sets = [target.key, ...target.more].flatMap((key) => nearest(talk.scene, key) ?? []);
    if (sets.length === 0) return undefined;
    const ops = [...new Set(sets)].map((set): SceneOp => ({ op: "finish.clear", target: set }));
    if (doubt !== undefined) return ask(doubt, ops);
    return {
      kind: "ops",
      ops,
      said: `Le saqué la terminación a ${target.name}.`,
    };
  }

  const wanted = instead ?? whatIsWanted(plain);
  if (wanted === undefined) {
    return { kind: "question", text: "Entendido, no cambié nada.", options: [] };
  }
  const ranked = rankWanted(wanted);
  const top = ranked[0]?.score ?? 0;
  const from = FROM.map((r) => r.exec(plain)).find((m) => m !== null)?.[1];
  const upTo = from ?? UP_TO.map((r) => r.exec(plain)).find((m) => m !== null)?.[1];
  const height = upTo === undefined ? undefined : heightIn(upTo);
  const whole = upTo !== undefined && /\b(cielo|techo|arriba|tope)\b/.test(upTo);

  // "Súbale la cerámica hasta 2,40": the one that is there, with another height.
  if (named && top < 3 && target && !doubt && (height !== undefined || whole)) {
    const set = nearest(talk.scene, target.key);
    const old = set === undefined ? undefined : talk.scene.materials[set];
    if (set !== undefined && old !== undefined) {
      const finish: Finish = { ...old };
      delete finish.up_to_z;
      if (height !== undefined) finish.up_to_z = height;
      const until = height === undefined ? "hasta el cielo" : `hasta ${metres(height)}`;
      return {
        kind: "ops",
        ops: [{ op: "finish.set", target: set, finish }],
        said: `${materialOf(old.material)?.name ?? old.material} ${until}.`,
      };
    }
  }
  // Under 3 no word of the name of any finish was said.
  if (top < 3) return undefined;
  if (target === undefined && doubt !== undefined) return ask(doubt);
  if (
    talk.plan === undefined &&
    !SURFACE.test(plain) &&
    THING.test(plain) &&
    !PIECES.includes(talk.picked?.entity_type ?? "")
  ) {
    return { kind: "question", text: "Toque esa pieza y dígalo de nuevo.", options: [] };
  }
  // "En el muro", with an oven touched: which one was never said.
  const elsewhere = ONE_WALL.test(plain) && talk.picked?.entity_type !== "wall";
  const place = elsewhere ? targetOf("los muros", talk) : target;
  if (place === undefined) {
    return {
      kind: "question",
      text: WHERE,
      options: [],
    };
  }

  const turn = /\bdiagonal\b|\b45\b/.test(plain) ? 45 : undefined;
  const make = (key: string, height: number | undefined): { ops: SceneOp[]; name: string } => {
    const finish: Finish = {
      material: key,
      ...(turn === undefined ? {} : { rotation: turn }),
      ...(height === undefined ? {} : { up_to_z: height }),
    };
    const ops = [place.key, ...place.more].map((target): SceneOp => ({
      op: "finish.set",
      target,
      finish,
    }));
    // A choice for a whole space is also for the walls that had their own.
    if (place.every) {
      for (const own of place.within) ops.unshift({ op: "finish.clear", target: own });
    }
    return { ops, name: materialOf(key)?.name ?? key };
  };

  const tied = ranked.filter((m) => m.score === top);
  const there = nearest(talk.scene, place.key);
  const already = there === undefined ? undefined : talk.scene.materials[there]?.material;
  const best = [
    // "Suba la cerámica a 2,40" is about the one that is there.
    tied.filter((m) => upTo !== undefined && m.key === already),
    // "Pintura blanca" is the whole name of one, and only part of "Pintura blanco invierno".
    tied.filter((m) => saysAll(wanted, materialOf(m.key)?.name ?? "")),
    tied,
  ].find((some) => some.length > 0) as typeof tied;
  if (best.length > 1) {
    if (doubt !== undefined && place.more.length > 0) return ask(doubt);
    return {
      kind: "question",
      text: doubt?.text ?? "¿Cuál de estas?",
      options: best.slice(0, 4).map(({ key }) => {
        const { ops, name } = make(key, height);
        return { label: name, ops };
      }),
    };
  }
  const key = best[0]?.key ?? "";
  if (upTo !== undefined && height === undefined && !whole) {
    return {
      kind: "question",
      text: "¿Hasta qué altura?",
      options: [1200, 1500, 2100, undefined].map((h) => ({
        label: h === undefined ? "Hasta el cielo" : metres(h),
        ops: make(key, h).ops,
      })),
    };
  }
  const { ops, name } = make(key, height);
  if (doubt !== undefined) return ask(doubt, ops);
  if (from !== undefined) {
    const label = height === undefined ? "Todo el alto" : `Desde el piso hasta ${metres(height)}`;
    return {
      kind: "question",
      text: "Por ahora las terminaciones parten del piso. ¿La pongo así?",
      options: [{ label, ops }],
    };
  }
  if (elsewhere) {
    return {
      kind: "question",
      text: "¿En qué muro? Tóquelo y dígalo de nuevo.",
      options: [{ label: "En todos los muros", ops }],
    };
  }
  if (place.every && BUT.test(plain)) {
    // The label comes from where it really goes: the floor is not "los muros".
    const slot = targetParts(place.key).slot;
    const label =
      slot === "floor" ? "En todo el piso" : slot === "ceiling" ? "En todo el cielo" : undefined;
    return {
      kind: "question",
      text:
        label === undefined
          ? "Todavía no sé dejar un muro fuera. La pongo en todos y después cambia ese."
          : "Todavía no sé dejar una parte fuera. La pongo entera y después cambia esa parte.",
      options: [{ label: label ?? "En todos los muros", ops }],
    };
  }
  const until = height === undefined ? "" : ` hasta ${metres(height)}`;
  return { kind: "ops", ops, said: `${name} en ${place.name}${until}.` };
}

/** "Cambia X por Y": a new piece when X is one, or when Y is "una de acero" and not a finish. */
export function swapsPiece(plain: string): boolean {
  const [, old = "", one, rest = ""] = SWAP.exec(plain) ?? [];
  if (FINISH.test(old) || SURFACE.test(old)) return false;
  return /\bcocinas?\b/.test(old) || THING.test(old) || (one !== undefined && !FINISH.test(rest));
}

/** What to ask before touching anything, and the way to say yes. */
export interface Doubt {
  readonly text: string;
  readonly yes: string;
}
const ask = ({ text, yes }: Doubt, ops?: readonly SceneOp[]): SceneAnswer => ({
  kind: "question",
  text,
  options: ops === undefined ? [] : [{ label: yes, ops }],
});

/** Where it goes: a surface that is named, a piece that is named, or else what was touched. */
export function whichPlace(plain: string, talk: FinishTalk): { target?: Target; doubt?: Doubt } {
  const touched = targetOf(plain, talk);
  const here = touched === undefined ? {} : { target: touched };
  if (talk.plan === undefined || SURFACE.test(withoutLimits(plain))) return here;
  const named = piecesNamed(plain, talk.plan);
  if (named === undefined) return here;
  if (named.several) {
    return {
      doubt: { text: "Vamos de a una: dígame primero una pieza y después la otra.", yes: "" },
    };
  }
  const { found, plural } = named;
  if (!plural && found.some((piece) => piece.id === talk.picked?.entity_id)) return here;
  const [first, ...others] = found;
  if (first === undefined) {
    return PIECES.includes(talk.picked?.entity_type ?? "")
      ? {
          ...here,
          doubt: {
            text: "No encuentro esa pieza en el plano. ¿Es la que tocó?",
            yes: "Sí, esa",
          },
        }
      : {
          doubt: {
            text: "No encuentro esa pieza en el plano. Tóquela y dígalo de nuevo.",
            yes: "",
          },
        };
  }
  const target: Target = {
    key: first.id,
    more: others.map((piece) => piece.id),
    name: others.length === 0 ? first.name : `las ${found.length} piezas`,
    every: false,
    within: [],
  };
  if (plural || others.length === 0) return { target };
  return {
    target,
    doubt: {
      text: `Hay ${found.length} así. Toque la pieza que quiere y dígalo de nuevo.`,
      yes: `En las ${found.length}`,
    },
  };
}

/** What goes there once the old one is off, or `undefined` when nothing else was asked for. */
export function otherFinish(plain: string): string | undefined {
  const rest = SAID_WITHOUT.test(plain)
    ? plain.replace(WITHOUT_AND, " ")
    : INSTEAD.exec(plain)?.[1];
  if (rest === undefined || NO.test(rest)) return undefined;
  return (rankMaterials(withoutPlace(rest))[0]?.score ?? 0) >= 3 ? rest : undefined;
}

export const surfaceOf = (plain: string): string | undefined =>
  /\b(pisos?|suelo)\b/.test(plain)
    ? "floor"
    : /\b(cielos?|techo)\b/.test(plain)
      ? "ceiling"
      : /\b(muros?|pared(?:es)?)\b/.test(plain)
        ? "walls"
        : undefined;

/**
 * "Piso de porcelanato gris y muros de cerámica blanca": each surface with its own, or the same one
 * for all when it is said once. `undefined` when only one surface is named.
 */
function eachSurface(plain: string, talk: FinishTalk): SceneAnswer | undefined {
  const parts = withoutLimits(plain).split(NEXT_SURFACE);
  const named = new Set(parts.map(surfaceOf).filter((s) => s !== undefined));
  if (named.size < 2) return undefined;
  const unclear: SceneAnswer = {
    kind: "question",
    text: "Vamos de a uno: dígame primero una superficie y después la otra.",
    options: [],
  };
  if ([CLEAR, SAID_WITHOUT, NO, BUT].some((r) => r.test(plain))) return unclear;
  // What it is, without where nor how high: "hasta 2,10" is not a tile of 10.
  const what = (part: string): string =>
    UP_TO.reduce((text, r) => text.replace(r, " "), withoutPlace(part));
  const says = (part: string): boolean => (rankMaterials(what(part))[0]?.score ?? 0) >= 3;
  const shared = parts.filter(says);
  if (shared.length === 0) return undefined;
  const answers = plain
    .split(NEXT_SURFACE)
    .map((part) =>
      finishTalk(says(part) || shared.length > 1 ? part : `${what(shared[0] ?? "")} ${part}`, talk),
    );
  if (!answers.every((a) => a?.kind === "ops")) return unclear;
  return {
    kind: "ops",
    ops: answers.flatMap((a) => a.ops),
    said: answers.map((a) => a.said).join(" "),
  };
}

/** Whether every word of the name was said, whatever its gender or number. */
function saysAll(phrase: string, name: string): boolean {
  const stems = (text: string): string[] =>
    (
      text
        .normalize("NFD")
        .replace(/\p{Mn}/gu, "")
        .toLowerCase()
        .match(/[a-z]+|\d+/g) ?? []
    ).map((w) => w.replace(/(as|os|a|o|s)$/, ""));
  const said = new Set(stems(phrase));
  return stems(name).every((w) => said.has(w));
}

/**
 * The part of the phrase that says what is wanted: "cambie la cerámica por pintura" wants paint, and
 * "no quiero pintura, ponga cerámica" wants tiles. `undefined` when it only says what is not wanted.
 */
export function whatIsWanted(plain: string): string | undefined {
  const swapped = /\b(?:cambi\w*|reempla[cz]\w*)\b.*?\bpor\b(.*)$/.exec(plain)?.[1];
  if (swapped !== undefined) return swapped;
  const text = plain.replace(/\ben (?:vez|lugar) de\b[^,]*,?/g, " ");
  if (!NO.test(text)) return text;
  const rest = text
    .split(/[,;.]\s|\bsino\b|\bmejor\b/)
    .filter((part) => !NO.test(part))
    .join(" ");
  return rankMaterials(withoutPlace(rest)).length > 0 ? rest : undefined;
}

/** "Desde el piso hasta el cielo" says how high, not where. */
const withoutLimits = (plain: string): string =>
  plain
    .replace(/\bdel?\s+(?:piso|suelo)\s+(?:al?|hasta\s+el)\s+(?:cielo|techo)\b/g, " ")
    .replace(/\b(?:hasta|desde)\s+(?:el\s+|la\s+)?(?:cielo|techo|piso|suelo)\b/g, " ");

const ONE_WALL = /\b(muro|pared)\b/;

/** Key of a finish for what was touched. */
export function targetAt({ entity_id, entity_type, face, spaces }: Picked): string {
  if (entity_type === "floor") return `${spaces[0] ?? entity_id}:floor`;
  // A ceiling that the plan does not name goes by its space, as the floor does.
  if (entity_type === "ceiling" && spaces.includes(entity_id)) return `${entity_id}:ceiling`;
  return entity_type === "wall" && face !== undefined ? `${entity_id}:${face}` : entity_id;
}

export interface Target {
  readonly key: string;
  /** Other pieces that take the same finish: "los mesones". */
  readonly more: readonly string[];
  readonly name: string;
  readonly every: boolean;
  /** Finishes already given to single walls of that space. */
  readonly within: readonly string[];
}

function targetOf(
  plain: string,
  { picked, space, scene, facesOf }: FinishTalk,
): Target | undefined {
  plain = withoutLimits(plain);
  const inside = picked?.spaces[0] ?? space;
  const all = inside === "*";
  const of = (slot: "walls" | "floor" | "ceiling", name: string): Target | undefined =>
    inside === undefined
      ? undefined
      : {
          key: `${inside}:${slot}`,
          more: [],
          name,
          every: slot === "walls" || all,
          within: Object.keys(scene.materials).filter((k) =>
            all
              ? k !== `*:${slot}` &&
                (k.endsWith(`:${slot}`) || (slot === "walls" && /:(?:left|right)$/.test(k)))
              : slot === "walls" && (facesOf?.(inside) ?? []).includes(k),
          ),
        };
  if (
    picked?.zone !== undefined &&
    !/\btodo\b|\b(cielos?|techo|muros?|pared(?:es)?)\b/.test(plain)
  ) {
    return { key: picked.zone, more: [], name: "esa zona del piso", every: false, within: [] };
  }
  if (/\b(pisos?|suelo)\b/.test(plain)) return of("floor", "el piso");
  if (/\b(cielos?|techo)\b/.test(plain) && picked?.entity_type !== "soffit") {
    return of("ceiling", "el cielo");
  }
  if (/\b(muros|paredes)\b/.test(plain))
    return of("walls", all ? "los muros" : "los muros del recinto");
  if (picked === undefined) return undefined;
  if (picked.entity_type === "wall" && EVERY.test(plain) && !ONE_WALL.test(plain)) {
    return of("walls", all ? "los muros" : "los muros del recinto");
  }
  const names: Partial<Record<EntityType, string>> = {
    wall: "este muro",
    floor: "el piso",
    ceiling: "el cielo",
    soffit: "la cenefa",
  };
  const name = names[picked.entity_type] ?? "esta pieza";
  return { key: targetAt(picked), more: [], name, every: false, within: [] };
}

/** The finish that is being seen there: the one of the wall, or else the one of its space. */
export function nearest(scene: SceneDoc, key: string): string | undefined {
  return [key, targetParts(key).piece].find((k) => Object.hasOwn(scene.materials, k));
}

/** What it is made of. "A metro y medio" is a height, though there is a tile called "metro". */
export function rankWanted(wanted: string): ReturnType<typeof rankMaterials> {
  const what = withoutPlace(wanted).replace(new RegExp(THING.source, "g"), " ");
  const bare = rankMaterials(UP_TO.reduce((text, r) => text.replace(r, " "), what));
  return (bare[0]?.score ?? 0) >= 3 ? bare : rankMaterials(what);
}

/** "en el piso" says where, not what: a finish must not win for being a floor. */
export const withoutPlace = (plain: string): string =>
  plain
    .replace(
      /\b(en|a|al|para|de|del)\s+(el|la|los|las|este|esta|todo|toda|todos|todas)?\s*(los|las|el|la)?\s*(muros?|pared(es)?|pisos?|suelo|cielos?|techo|cocina|recinto|cenefa)\b/g,
      " ",
    )
    .replace(
      /\b(el|los|este|esta|ese|esa)\s+(muros?|pared(es)?|pisos?|suelo|cielos?|techo)\b/g,
      " ",
    );

const metres = (mm: number): string => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;
