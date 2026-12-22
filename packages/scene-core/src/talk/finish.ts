import { materialOf, rankMaterials } from "../materials.ts";
import { type Finish, type SceneDoc, type SceneOp, targetParts } from "../scene.ts";
import type { EntityType, FaceName } from "../types.ts";
import { heightIn } from "./height.ts";

/** What the person was touching when they spoke. */
export interface Picked {
  readonly entity_id: string;
  readonly entity_type: EntityType;
  readonly face?: FaceName;
  /** Spaces that the touched face looks into. */
  readonly spaces: readonly string[];
}

export interface FinishTalk {
  readonly scene: SceneDoc;
  readonly picked?: Picked;
  /** The space the person is in or looking at: for "el piso" with nothing touched. */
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
const PLAN_ORDER =
  /\b(muev\w*|mover\w*|corr[aei]\w*|gir[ae]\w*|rot[ae]\w*|bot[ae]\w*|borr\w*|demol\w*|derrib\w*|agrand\w*|achi[cq]\w*|ensanch\w*|alarg\w*|acort\w*|tir[ae]\w*|peg[au]\w*|junt[ae]\w*|aline\w*|centr[ae]\w*|agreg\w*|levant\w*|constru\w*|traslad\w*|llev[ae]\w*)\b/;
/** Up and down move things, except when what goes up is the finish: "suba la cerámica a 2,40". */
const UP_DOWN = /\b(sub[aei]\w*|baj[ae]\w*)\b/;
const CLEAR = /\b(sac[ao]\w*|saqu\w*|quit\w*|retir\w*|elimin\w*)\b/;
/** "sin cerámica", but not "sin brillo". */
/** What a finish is called without saying which one. */
const FINISH_WORDS =
  "(?:ceramicas?|azulejos?|baldosas?|palmetas?|porcelanatos?|pinturas?|terminacion(?:es)?|revestimientos?|recubrimientos?|enchapes?|estucos?|colou?r(?:es)?)";
const FINISH = new RegExp(`\\b${FINISH_WORDS}\\b`);
const SAID_WITHOUT = new RegExp(`\\bsin\\s+${FINISH_WORDS}\\b`);
const SURFACE = /\b(pisos?|suelo|cielos?|techo|muros?|pared(?:es)?)\b/;
const NO =
  /\bno\s+(?:(?:le|les|la|lo|las|los|me|se)\s+)*(?:pon\w*|quier\w*|us[ae]\w*|coloq\w*|pint\w*|dej\w*)\b/;
const EVERY = /\b(tod[oa]s?|resto|completa?)\b/;
/** Things of the plan with a body of their own. "Un mesón de acero" is a new piece, not a finish. */
const THING =
  /\b(meson(?:es)?|campanas?|muros?|tabiques?|pared|puertas?|ventanas?|cenefas?|pilar(?:es)?|columnas?|ductos?|vigas?|refrigerador(?:es)?|congelador(?:es)?|freezer|hornos?|lavaplatos|lavafondos|lavamanos|lavavajillas|freidoras?|planchas?|anafes?|mesas?|repisas?|estantes?|muebles?|equipos?|vitrinas?|maquinas?|fogon(?:es)?)\b/;
const NEW_THING = new RegExp(
  `\\b(?:un|una|unos|unas|otro|otra|pon(?:ga|gale|le|er)?|coloque|coloca|instale|instala)\\s+(?:nuevo\\s+|nueva\\s+)?${THING.source}`,
);
/** Furniture and openings, that have to be touched to take a finish. */
const PIECES = ["equipment", "element", "opening", "soffit"];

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
  if (PLAN_ORDER.test(plain) || NEW_THING.test(plain)) return undefined;
  const named = FINISH.test(plain);
  const known = (rankMaterials(withoutPlace(plain))[0]?.score ?? 0) >= 3;
  if (UP_DOWN.test(plain) && !named && (!known || THING.test(plain))) return undefined;
  const target = targetOf(plain, talk);

  if (CLEAR.test(plain) || SAID_WITHOUT.test(plain)) {
    // "Quite la puerta" takes the door away: only a finish is taken off here.
    if (!named || target === undefined) return undefined;
    const set = nearest(talk.scene, target);
    if (set === undefined) return undefined;
    return {
      kind: "ops",
      ops: [{ op: "finish.clear", target: set }],
      said: `Le saqué la terminación a ${target.name}.`,
    };
  }

  const wanted = whatIsWanted(plain);
  if (wanted === undefined) {
    return { kind: "question", text: "Entendido, no cambié nada.", options: [] };
  }
  const ranked = rankMaterials(withoutPlace(wanted));
  const top = ranked[0]?.score ?? 0;
  const upTo = /\b(?:hasta|(?:sub|baj)\w*\b.*\ba)\b(.*)$/.exec(plain)?.[1];
  const height = upTo === undefined ? undefined : heightIn(upTo);
  const whole = upTo !== undefined && /\b(cielo|techo|arriba|tope)\b/.test(upTo);

  // "Súbale la cerámica hasta 2,40": the one that is there, with another height.
  if (named && top < 3 && target !== undefined && (height !== undefined || whole)) {
    const set = nearest(talk.scene, target);
    const old = set === undefined ? undefined : talk.scene.materials[set];
    if (set !== undefined && old !== undefined) {
      const finish: Finish = {
        material: old.material,
        ...(old.rotation === undefined ? {} : { rotation: old.rotation }),
        ...(height === undefined ? {} : { up_to_z: height }),
      };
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
  if (
    !SURFACE.test(plain) &&
    THING.test(plain) &&
    !PIECES.includes(talk.picked?.entity_type ?? "")
  ) {
    return { kind: "question", text: "Toque esa pieza y dígalo de nuevo.", options: [] };
  }
  if (target === undefined) {
    return {
      kind: "question",
      text: "¿Dónde la pongo? Toque un muro, el piso o el cielo.",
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
    const ops: SceneOp[] = [{ op: "finish.set", target: target.key, finish }];
    // A choice for a whole space is also for the walls that had their own.
    if (target.every) {
      for (const own of target.within) ops.unshift({ op: "finish.clear", target: own });
    }
    return { ops, name: materialOf(key)?.name ?? key };
  };

  const tied = ranked.filter((m) => m.score === top);
  const there = nearest(talk.scene, target);
  const already = there === undefined ? undefined : talk.scene.materials[there]?.material;
  const best = [
    // "Suba la cerámica a 2,40" is about the one that is there.
    tied.filter((m) => upTo !== undefined && m.key === already),
    // "Pintura blanca" is the whole name of one, and only part of "Pintura blanco invierno".
    tied.filter((m) => saysAll(wanted, materialOf(m.key)?.name ?? "")),
    tied,
  ].find((some) => some.length > 0) as typeof tied;
  if (best.length > 1) {
    return {
      kind: "question",
      text: "¿Cuál de estas?",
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
  const until = height === undefined ? "" : ` hasta ${metres(height)}`;
  return { kind: "ops", ops, said: `${name} en ${target.name}${until}.` };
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
function whatIsWanted(plain: string): string | undefined {
  const swapped = /\b(?:cambi\w*|reemplac\w*)\b.*?\bpor\b(.*)$/.exec(plain)?.[1];
  if (swapped !== undefined) return swapped;
  const text = plain.replace(/\ben (?:vez|lugar) de\b[^,]*,?/g, " ");
  if (!NO.test(text)) return text;
  const rest = text
    .split(/[,;.]\s|\bsino\b|\bmejor\b/)
    .filter((part) => !NO.test(part))
    .join(" ");
  return rankMaterials(withoutPlace(rest)).length > 0 ? rest : undefined;
}

interface Target {
  readonly key: string;
  readonly name: string;
  readonly every: boolean;
  /** Finishes already given to single walls of that space. */
  readonly within: readonly string[];
}

function targetOf(
  plain: string,
  { picked, space, scene, facesOf }: FinishTalk,
): Target | undefined {
  // "Desde el piso hasta el cielo" says how high, not where.
  plain = plain.replace(/\b(?:hasta|desde)\s+(?:el\s+|la\s+)?(?:cielo|techo|piso|suelo)\b/g, " ");
  const inside = picked?.spaces[0] ?? space;
  const of = (slot: "walls" | "floor" | "ceiling", name: string): Target | undefined =>
    inside === undefined
      ? undefined
      : {
          key: `${inside}:${slot}`,
          name,
          every: slot === "walls",
          within:
            slot === "walls"
              ? (facesOf?.(inside) ?? []).filter((k) => Object.hasOwn(scene.materials, k))
              : [],
        };
  if (/\b(pisos?|suelo)\b/.test(plain)) return of("floor", "el piso");
  if (/\b(cielos?|techo)\b/.test(plain) && picked?.entity_type !== "soffit") {
    return of("ceiling", "el cielo");
  }
  if (/\b(muros|paredes)\b/.test(plain)) return of("walls", "los muros del recinto");
  if (picked === undefined) return undefined;
  const one = (key: string, name: string): Target => ({ key, name, every: false, within: [] });
  switch (picked.entity_type) {
    case "wall":
      if (EVERY.test(plain)) return of("walls", "los muros del recinto");
      return one(
        picked.face === undefined ? picked.entity_id : `${picked.entity_id}:${picked.face}`,
        "este muro",
      );
    case "floor":
      return one(`${picked.entity_id}:floor`, "el piso");
    case "ceiling":
      return one(picked.entity_id, "el cielo");
    case "soffit":
      return one(picked.entity_id, "la cenefa");
    case "opening":
      return one(picked.entity_id, "esta pieza");
    default:
      return one(picked.entity_id, "esta pieza");
  }
}

/** The finish that is being seen there: the one of the wall, or else the one of its space. */
function nearest(scene: SceneDoc, target: Target): string | undefined {
  return [target.key, targetParts(target.key).piece].find((k) => Object.hasOwn(scene.materials, k));
}

/** "en el piso" says where, not what: a finish must not win for being a floor. */
const withoutPlace = (plain: string): string =>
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
