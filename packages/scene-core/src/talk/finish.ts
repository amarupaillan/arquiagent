import { materialOf, rankMaterials } from "../materials.ts";
import type { Finish, SceneDoc, SceneOp } from "../scene.ts";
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
  /\b(muev\w*|corr\w*|gir\w*|rot[ae]\w*|bot[ae]\w*|borr\w*|elimin\w*|demol\w*|agrand\w*|achi[cq]\w*|ensanch\w*|alarg\w*|acort\w*|sub[ea]\w*|baj[ae]\w*|tir[ae]\w*|peg[au]\w*|junt\w*|aline\w*|centr\w*|agreg\w*|esquina)\b/;
const CLEAR = /\b(saca\w*|quit\w*|sin)\b/;
const EVERY = /\b(tod[oa]s?|resto|completa?)\b/;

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
  if (PLAN_ORDER.test(plain)) return undefined;
  const target = targetOf(plain, talk);

  const ranked = rankMaterials(withoutPlace(plain));
  const top = ranked[0]?.score ?? 0;
  if (CLEAR.test(plain)) {
    if (target === undefined) return undefined;
    const set = nearest(talk.scene, target);
    if (set === undefined) return undefined;
    return {
      kind: "ops",
      ops: [{ op: "finish.clear", target: set }],
      said: `Le saqué la terminación a ${target.name}.`,
    };
  }
  // Under 3 no word of the name of any finish was said.
  if (top < 3) return undefined;
  if (target === undefined) {
    return {
      kind: "question",
      text: "¿Dónde la pongo? Toque un muro, el piso o el cielo.",
      options: [],
    };
  }

  const upTo = /\bhasta\b(.*)$/.exec(plain)?.[1];
  const height = upTo === undefined ? undefined : heightIn(upTo);
  const turn = /\bdiagonal\b|\b45\b/.test(plain) ? 45 : undefined;
  const make = (key: string): { ops: SceneOp[]; name: string } => {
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

  const best = ranked.filter((m) => m.score === top);
  if (best.length > 1) {
    return {
      kind: "question",
      text: "¿Cuál de estas?",
      options: best.slice(0, 4).map(({ key }) => {
        const { ops, name } = make(key);
        return { label: name, ops };
      }),
    };
  }
  const { ops, name } = make(best[0]?.key ?? "");
  const until = height === undefined ? "" : ` hasta ${metres(height)}`;
  return { kind: "ops", ops, said: `${name} en ${target.name}${until}.` };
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
  return [target.key, target.key.split(":")[0] ?? ""].find((k) =>
    Object.hasOwn(scene.materials, k),
  );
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
