import type { Direction } from "@arquiagent/plan-contract";

import { nameTokens, type Piece } from "./pieces.ts";
import { plain, type Quantity, tokenize } from "./quantities.ts";

/**
 * Lo que una frase dice de verdad, sin IA: qué piezas nombra y con qué papel, hacia qué lado, qué
 * medidas y qué cosas pidió NO hacer. `check.ts` lo compara con lo que respondió el modelo. Ante la
 * duda, algo no cuenta como dicho: así se pregunta en vez de mover mal.
 */
export interface Mention {
  /** Dónde está en la frase. */
  at: number;
  /** Piezas a las que puede referirse por el nombre. Vacío: habla de algo que no está en el plano. */
  candidates: Piece[];
  /** `object`: sobre lo que se actúa ("corre la campana"). `reference`: "hacia la campana". */
  role: "object" | "reference";
  /** "las puertas": se refiere a todas. */
  plural: boolean;
  /** "la otra puerta". */
  other: boolean;
  /** "una puerta": cualquiera, o una que todavía no existe. */
  any: boolean;
  side: Direction | null;
  state: "new" | "existing" | "demolish" | null;
  /** "La ventana de 80": esa medida dice cuál es o cómo queda, no cuánto correrla. */
  sized: boolean;
}

export interface Clause {
  /** Palabras sin tildes; cada medida queda como `#`. */
  words: string[];
  text: string;
  quantities: Quantity[];
  /** Lados hacia donde hay que mover o girar. No cuenta "la puerta de la derecha". */
  sides: Set<Direction>;
  mentions: Mention[];
  /** "Borra la silla", y en el plano no hay ninguna silla. */
  unknownObject: boolean;
  /** Palabras que nadie supo leer. Si hay alguna, la frase puede decir algo más. */
  extra: string[];
  /**
   * La prueba de que es una orden y no un reclamo, una pregunta o un comentario. null: no hay prueba,
   * aunque se entiendan todas las palabras. `more`: "la ventana 20 más ancha".
   */
  order: "imperative" | "infinitive" | "more" | null;
  /** Aparte del verbo, solo dice de qué pieza habla. Lo único que se acepta para borrar sin IA. */
  onlyNames: boolean;
}

export interface Phrase {
  /** Lo que sí pidió, una parte por cada orden. */
  clauses: Clause[];
  /** Pidió no hacer algo ("no borres la campana"). */
  refused: boolean;
}

export function readPhrase(said: string, pieces: readonly Piece[]): Phrase {
  const { words, quantities } = wordsOf(said, pieces);
  const phrase: Phrase = { clauses: [], refused: false };
  let before: Mention[] = [];
  for (const [from, to] of split(words)) {
    const part = words.slice(from, to);
    const clause = readClause(part, quantities.slice(from, to), pieces);
    const objects = clause.mentions.filter((item) => item.role === "object");
    // "Corre la campana 50 y gírala": la segunda parte sigue hablando de la campana.
    if (objects.length === 0 && part.some(hasClitic)) clause.mentions.push(...before);
    else before = objects;
    if (isRefused(part)) phrase.refused = true;
    else if (part.length > 0) phrase.clauses.push(clause);
  }
  return phrase;
}

/** Todas las partes como si fueran una sola. */
export function joined(clauses: readonly Clause[]): Clause {
  return {
    words: clauses.flatMap((clause) => [...clause.words, ","]),
    text: clauses.map((clause) => clause.text).join(" , "),
    quantities: clauses.flatMap((clause) => clause.quantities),
    sides: new Set(clauses.flatMap((clause) => [...clause.sides])),
    mentions: clauses.flatMap((clause) => clause.mentions),
    unknownObject: clauses.some((clause) => clause.unknownObject),
    extra: clauses.flatMap((clause) => clause.extra),
    order: null,
    onlyNames: false,
  };
}

// ---------- Palabras ----------

type Slot = Quantity | null;

/** "La cocina de 6 quemadores": ese 6 es parte de un nombre, no una medida. */
function wordsOf(said: string, pieces: readonly Piece[]): { words: string[]; quantities: Slot[] } {
  const inNames = new Set(
    pieces.flatMap((piece) =>
      tokenize(piece.name).flatMap((token, index, all) => {
        const next = all[index + 1];
        return token.kind === "quantity" && next?.kind === "word"
          ? [`${token.value} ${stem(next.text)}`]
          : [];
      }),
    ),
  );
  const tokens = tokenize(said.normalize("NFC").replace(/\p{L}+/gu, toldApart));
  const words: string[] = [];
  const quantities: Slot[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    const next = tokens[at + 1];
    if (!token) continue;
    if (token.kind === "word") {
      words.push(token.text);
      quantities.push(null);
    } else if (next?.kind === "word" && inNames.has(`${token.value} ${stem(next.text)}`)) {
      if (words.at(-1) === "de") {
        words.pop();
        quantities.pop();
      }
      at += 1;
    } else {
      words.push("#");
      quantities.push(token);
    }
  }
  // "La muralla que está marcada para botar": dice cuál es, no pide botarla.
  for (let at = 0; at < words.length; at += 1) {
    const found =
      /^(?:que esta (?:marcad[ao] )?(?:para|por)|por) (?:botar|demoler|derribar)\b/.exec(
        words.slice(at, at + 5).join(" "),
      );
    if (!found) continue;
    const length = found[0].split(" ").length;
    words.splice(at, length, TO_DEMOLISH);
    quantities.splice(at, length, null);
  }
  return { words, quantities };
}
const TO_DEMOLISH = "porbotar";

const stem = (word: string): string => nameTokens(word)[0] ?? word;

// ---------- Verbos ----------

const STEMS =
  "corr|muev|mov|desplaz|desplac|tir|empuj|arrim|acerc|acerqu|alej|separ|despeg|despegu|peg|pegu|" +
  "junt|met|coloc|coloqu|dej|llev|sub|baj|gir|rot|volte|borr|elimin|quit|sac|saqu|suprim|bot|demol|" +
  "demuel|derrib|tumb|cambi|reemplaz|reemplac|sustitu|agrand|achic|achiqu|ensanch|angost|alarg|" +
  "alargu|acort|aument|reduc|reduzc|estir|encog|encoj|cort|redond|redonde|repart|distribu|aline|" +
  "centr|marc|marqu";
const VERB = new RegExp(
  `^(?:(?:${STEMS})(?:a|e|as|es|an|en|ar|er|ir)|pon|pong(?:a|as|an)|poner|haz|hag(?:a|as|an)|hacer|` +
    "dar?|trae|traig(?:a|as|an)|traer)((?:me|te|se|nos)?(?:l[aeo]s?)?)$",
);
const INFINITIVE = /[aei]r(?:me|te|se|nos)?(?:l[aeo]s?)?$/;

export const isVerb = (word: string): boolean => VERB.test(word);
const hasClitic = (word: string): boolean => /l[ao]s?$/.test(VERB.exec(word)?.[1] ?? "");
/** "Súbele 10 a la campana". */
const hasIndirect = (word: string): boolean => /les?$/.test(VERB.exec(word)?.[1] ?? "");

const NOT = new Set(["no", "sin", "ni", "tampoco", "nunca", "jamas"]);
/** Lo que puede ir entre el "no" y el verbo: "no me la vaya a borrar". */
const BETWEEN = new Set(
  (
    "me te se nos la lo las los le les quiero quise hay que vaya vayas a tiene tienes tienen debe " +
    "debes hace falta necesito deje dejes puede puedes quisiera ir"
  ).split(" "),
);
const STAYS = /\bdej[ae][a-z]* (?:.* )?(?:igual|quiet[ao]|tranquil[ao]|como esta|donde esta|asi)\b/;

/** ¿Pide no hacer lo que nombra? "No, córrela" no: ahí el "no" contesta otra cosa. */
function isRefused(words: readonly string[]): boolean {
  if (STAYS.test(words.join(" "))) return true;
  const at = words.findIndex(isVerb);
  if (at < 0) return false;
  const verb = words[at] as string;
  let back = at - 1;
  while (back >= 0 && BETWEEN.has(words[back] as string)) back -= 1;
  const found = words[back];
  // "Córrela" con el pronombre al final solo se usa para pedir, nunca para prohibir.
  const orders = VERB.exec(verb)?.[1] !== "" && !INFINITIVE.test(verb);
  if (found !== undefined && NOT.has(found)) return !orders;
  return words[back] === "de" && /^(?:vez|lugar)$/.test(words[back - 1] ?? "");
}

/** Lo que ya pasó no es una orden: "borraste", "borró", "borré". Queda como una palabra aparte. */
const TOLD = "yapaso";
const PAST = new RegExp(
  `^(?:(?:${STEMS}|pus|hic|traj)(?:é|ó|ió|í|aste|iste|aron|ieron|aba|abas|aban|ía|ían)|` +
    "borro|elimino|saco|quito|boto)$",
);
const toldApart = (word: string): string => (PAST.test(word.toLowerCase()) ? TOLD : word);
/** ¿Cuenta algo que ya pasó? Sin tilde, "borre" es una orden; con tilde, no. */
export const tellsPast = (said: string): boolean =>
  (said.normalize("NFC").match(/\p{L}+/gu) ?? []).some((word) => toldApart(word) === TOLD);

/** Cuenta cómo está algo y no pide nada: "la ventana está 20 a la derecha". */
export const describes = ({ text, words }: Pick<Clause, "text" | "words">): boolean =>
  /\b(?:esta (?=#|a |al |de |en |mas |muy |mal\b)|estaba|quedo\b|era\b|tenia\b)/.test(text) &&
  !words.some(isVerb);

/** Lo que dijo otro, lo que se pregunta por qué o lo que todavía está pensando. */
export const wonders = (said: string): boolean =>
  /\b(?:dice|dicen|dijo|dijeron|decia|segun) |\bpor que (?!favor)|\bhabria que\b|\b(?:quizas?|tal vez|a lo mejor|no se si|que pasa si|estoy pensando|estaba pensando)\b/.test(
    plain(said),
  );

/** "Borra el de la derecha": habla de otra pieza, no de la que tiene elegida. */
export const pointsElsewhere = (text: string): boolean =>
  /(?<!\ba )\b(?:el|la|los|las) de (?:la )?(?:derecha|izquierda|arriba|abajo)\b/.test(text);

// ---------- Partes ----------

const JOINTS = new Set([",", ";", ".", "y", "e", "pero", "despues", "luego", "ademas", "sino"]);
const SIDE_OR_SIZE =
  /\b(?:derech[ao]|izquierd[ao]|arriba|abajo|anch[oa]|fondo|alt[oa]|largo|espesor|antepecho)\b/;

/** Dónde empieza y termina cada orden de la frase. */
function split(words: readonly string[]): Array<[number, number]> {
  const cuts = [0];
  const last = (): number => cuts.at(-1) as number;
  const jointBefore = (at: number, from: number): number => {
    let joint = at - 1;
    while (joint > from && !JOINTS.has(words[joint] as string)) joint -= 1;
    return joint > from ? joint : -1;
  };
  let verb = -1;
  for (let at = 0; at < words.length; at += 1) {
    // "Más angosta" no es la orden de angostar.
    if (words[at] === TOLD || (isVerb(words[at] as string) && words[at - 1] !== "mas")) {
      if (verb >= last()) {
        let start = jointBefore(at, verb);
        if (start < 0) {
          start = at;
          while (start - 1 > verb && startsVerb(words[start - 1] as string)) start -= 1;
        }
        cuts.push(start);
      }
      verb = at;
    } else if (JOINTS.has(words[at] as string)) {
      // "50 a la derecha y 30 hacia arriba": dos medidas completas, dos órdenes.
      const [left, right] = [words.slice(last(), at), wordsUntilJoint(words, at + 1)];
      if ([left, right].every((side) => side.includes("#") && SIDE_OR_SIZE.test(side.join(" ")))) {
        cuts.push(at);
        verb = -1;
      }
    }
  }
  return cuts.map((from, index) => [from, cuts[index + 1] ?? words.length]);
}
const startsVerb = (word: string): boolean => NOT.has(word) || BETWEEN.has(word);
function wordsUntilJoint(words: readonly string[], from: number): string[] {
  const end = words.findIndex((word, index) => index >= from && JOINTS.has(word));
  return words.slice(from, end < 0 ? undefined : end);
}

function readClause(
  words: readonly string[],
  slots: readonly Slot[],
  pieces: readonly Piece[],
): Clause {
  const { mentions, unknownObject, nouns } = readMentions(words, pieces);
  const sides = readSides(words, nouns);
  const measures = slots.flatMap((quantity, at) => (quantity ? [{ at, value: quantity }] : []));
  return {
    words: [...words],
    text: words.join(" "),
    quantities: corrected(measures, words),
    sides: new Set(corrected(sides, words)),
    mentions: lastSaid(mentions, words),
    unknownObject,
    extra: words.filter((word, at) => !nouns.has(at) && !isPlain(word)),
    ...proofOf(words, nouns),
  };
}

// ---------- ¿Es una orden? ----------

/** Formas con que se pide: "corre", "corra", "correr", "córrela". No "corres", "corren" ni "se corre". */
const ORDER = new RegExp(
  `^(?:(?:${STEMS})(?:a|e|ar|er|ir)|pon|ponga|poner|haz|haga|hacer|dar?|trae|traiga|traer)` +
    "(?:me|nos)?((?:l[aeo]s?)?)$",
);
const COURTESY = new Set(", . ; ! ¡ porfa porfavor favor".split(" "));
const OPENERS = new Set(
  "y e pero oye oiga ya mira ahora bueno entonces ok eh tambien despues luego ademas".split(" "),
);
/** Con esto al final, la frase quedó a medias. */
const HANGING = new Set("la el las los un una unos unas mi que o por como".split(" "));
/** "Borra el muro de la izquierda, el de arriba": se corrige o son dos. No se sabe cuál. */
const ANOTHER = /(?:,|\by\b) (?:el|la|los|las) (?:de|del)\b/;
const SIZE_NOUNS = /^(?:ancho|largo|alto)$/;

/**
 * Entender cada palabra no basta: "borra la puerta" pide y "él borra la puerta" cuenta. Solo es una
 * orden si parte con un verbo de pedir, si el verbo lleva el pronombre pegado ("la puerta bórrala")
 * o si dice cuánto más ("la ventana 20 más ancha").
 */
function proofOf(
  all: readonly string[],
  nouns: ReadonlySet<number>,
): Pick<Clause, "order" | "onlyNames"> {
  const none = { order: null, onlyNames: false };
  const said = all
    .map((word, at) => ({ word, noun: nouns.has(at) }))
    .filter(({ word }, at) => !COURTESY.has(word) && !(word === "por" && all[at + 1] === "favor"));
  while (said[0] && !said[0].noun && OPENERS.has(said[0].word)) said.shift();
  const words = said.map((item) => item.word);
  const last = words.at(-1);
  if (last === undefined || HANGING.has(last) || LINKS.has(last) || JOINTS.has(last)) return none;
  const doubtful = said.some(({ word, noun }, at) => {
    // "La ventana está 20 a la derecha", dictado sin tilde.
    if (/^estas?$/.test(word)) return !said[at + 1]?.noun;
    // "La puerta chica" dice cuál es, y el plano no sabe cuál es la chica.
    if (noun || !(SIZED.test(word) || /^(?:chic[ao]|grande)$/.test(word)) || isVerb(word)) {
      return false;
    }
    const before = words[at - 1] ?? "";
    return !(
      /^(?:mas|menos)$/.test(before) ||
      (SIZE_NOUNS.test(word) && /^(?:de|el)$/.test(before))
    );
  });
  if (doubtful) return none;

  const names = ({ word, noun }: (typeof said)[number]): boolean =>
    noun ||
    ARTICLES.has(word) ||
    word === TO_DEMOLISH ||
    word === "existente" ||
    /^(?:de|del)$/.test(word) ||
    sideOf(word) !== null;
  const verb = words.findIndex((word, at) => isVerb(word) && words[at - 1] !== "mas");
  if (verb < 0) {
    const more = /# mas [a-z]|\bmas [a-z ]*#/.test(words.join(" "));
    const known = said.every(
      (item) => names(item) || SIZED.test(item.word) || /^(?:#|mas|a|hacia|para)$/.test(item.word),
    );
    return more && known ? { order: "more", onlyNames: false } : none;
  }
  const form = ORDER.exec(words[verb] as string);
  if (!form) return none;
  const infinitive = INFINITIVE.test(words[verb] as string);
  const before = said.slice(0, verb);
  if (verb > 0) {
    // "La puerta corre 20" cuenta algo; "la puerta córrela 20" lo pide.
    const calm = before.every(
      (item) => names(item) || /^(?:mas|cielo|techo)$/.test(item.word) || SIZED.test(item.word),
    );
    if (infinitive || !/^l[ao]/.test(form[1] ?? "") || !calm) return none;
  }
  return {
    order: infinitive ? "infinitive" : "imperative",
    onlyNames: !ANOTHER.test(all.join(" ")) && [...before, ...said.slice(verb + 1)].every(names),
  };
}

/**
 * "Al muro de arriba, perdón, al de la derecha": vale lo último, y el "al de la derecha" sigue
 * hablando de un muro. "La campana, no el mesón" no es una corrección: niega lo que sigue.
 */
function lastSaid(mentions: readonly Mention[], words: readonly string[]): Mention[] {
  let kept = [...mentions];
  words.forEach((word, mark) => {
    const after = words[mark + 1] ?? "";
    if (word === "no" && words[mark - 1] === "," && ARTICLES.has(after)) {
      const denied = kept.find((item) => item.at > mark);
      if (denied && denied.at - mark <= 3) kept = kept.filter((item) => item !== denied);
      return;
    }
    const corrects =
      /^(?:perdon|digo|corrijo)$/.test(word) || (word === "no" && /^(?:,|mejor)$/.test(after));
    if (!corrects) return;
    const before = kept.filter((item) => item.at < mark);
    const later = kept.filter((item) => item.at > mark);
    if (later.length > 0) {
      kept = [...before.filter((old) => later.every((item) => item.role !== old.role)), ...later];
      return;
    }
    const last = before.at(-1);
    const rest = words.slice(mark + 1).join(" ");
    const side = sideOf(/\b(?:la|el|al) (?:de )?(?:la )?([a-z]+)$/.exec(rest)?.[1]);
    const which = /\b(?:la|el|al) de(?:l)? /.test(rest);
    if (last && side && which) kept = [...before.slice(0, -1), { ...last, side, state: null }];
  });
  return kept;
}

const PLAIN = new Set(
  (
    "# , . ; ! ¡ a al de del en con contra hacia para pa por que y me te se le unos unas como mas " +
    "atras adelante menos aproximadamente lado media cuarto vuelta grados cenefa cielo techo oye oiga ya mira ahora " +
    "bueno entonces ok eh tambien despues luego favor porfa porfavor quede queden sea sean mida tenga " +
    "nuevo nueva existente chica chico grande poco poquito poquitito tantito"
  ).split(" "),
);
const SIZED =
  /^(?:anch[oa]|angost[oa]|larg[oa]|cort[oa]|alt[oa]|baj[oa]|grues[oa]|delgad[oa]|profund[oa])$/;
const isPlain = (word: string): boolean =>
  PLAIN.has(word) ||
  word === TO_DEMOLISH ||
  ARTICLES.has(word) ||
  PARTS.has(word) ||
  SIZED.test(word) ||
  sideOf(word) !== null ||
  isVerb(word);

/** "50, no, 60" y "a la izquierda, perdón, a la derecha": vale lo que dijo al final. */
function corrected<T>(
  found: ReadonlyArray<{ at: number; value: T }>,
  words: readonly string[],
): T[] {
  let kept = [...found];
  words.forEach((word, at) => {
    const [before, after] = [words[at - 1], words[at + 1]];
    if (word === "no" && before === "," && after === "#") {
      // "60, no 50": lo negado es lo que sigue.
      kept = kept.filter((item) => item.at !== at + 1);
      return;
    }
    const marks =
      /^(?:perdon|digo|corrijo|mejor)$/.test(word) ||
      (word === "no" && (before === "," || after === ","));
    if (marks && kept.some((item) => item.at > at)) kept = kept.filter((item) => item.at > at);
  });
  return kept.map((item) => item.value);
}

// ---------- Lados ----------

const SIDE: Readonly<Record<string, Direction>> = {
  derecha: "right",
  derecho: "right",
  izquierda: "left",
  izquierdo: "left",
  arriba: "up",
  abajo: "down",
};
export const sideOf = (word: string | undefined): Direction | null =>
  word !== undefined && Object.hasOwn(SIDE, word) ? (SIDE[word] as Direction) : null;

/** "Hacia el fondo", "para atrás", "hacia adelante": se aleja o se acerca de quien mira. */
export const INTO_DEPTH = /\b(?:hacia|para|pa) (?:el fondo|atras|adelante)\b/;
function depthOf(words: readonly string[], at: number): Direction | null {
  const [word, before, second] = [words[at], words[at - 1], words[at - 2]];
  const toward = /^(?:hacia|para|pa)$/;
  if (word === "fondo") return before === "el" && toward.test(second ?? "") ? "up" : null;
  if (!toward.test(before ?? "")) return null;
  return word === "atras" ? "up" : word === "adelante" ? "down" : null;
}

function readSides(
  words: readonly string[],
  nouns: ReadonlySet<number>,
): Array<{ at: number; value: Direction }> {
  const found: Array<{ at: number; value: Direction }> = [];
  words.forEach((word, at) => {
    const verb = /^(sub|baj)[ae]/.exec(word);
    if (verb && isVerb(word)) found.push({ at, value: verb[1] === "sub" ? "up" : "down" });
    const deep = depthOf(words, at);
    if (deep) found.push({ at, value: deep });
    const side = sideOf(word);
    if (!side) return;
    const [before, second] = [words[at - 1], words[at - 2]];
    // "La puerta de la derecha", "la puerta derecha", "la de arriba": dice cuál, no hacia dónde.
    if (before === "de" || nouns.has(at - 1)) return;
    if (before === "la" && !/^(?:a|hacia|para|pa|mas|por)$/.test(second ?? "")) return;
    if (before === "lado" && second !== "al" && second !== "el") return;
    // "A la derecha del muro" es un lugar.
    const after = words[at + 1];
    if (
      (after === "de" || after === "del") &&
      !/^(?:la|todo|plano|pantalla)$/.test(words[at + 2] ?? "")
    ) {
      return;
    }
    if (after === "de" && words[at + 2] === "la" && words[at + 3] !== "pantalla") return;
    found.push({ at, value: side });
  });
  return found;
}

// ---------- Piezas ----------

const ARTICLES = new Set(
  (
    "la el las los un una unos unas ese esa esos esas este esta estos estas mi mis otra otro otras " +
    "otros todas todos ambas ambos misma mismo nueva nuevo dos tres"
  ).split(" "),
);
const PLURAL = new Set(
  "las los esas esos estas estos todas todos ambas ambos otras otros dos".split(" "),
);
const LINKS = new Set(
  "a al con contra de del hasta hacia sobre bajo entre desde en para pa por donde junto".split(" "),
);
/** "El ancho DE la puerta": se actúa sobre la puerta. */
const PARTS = new Set(
  (
    "ancho fondo alto altura largo espesor grosor profundidad antepecho dintel borde canto cielo " +
    "tamano medida mitad doble"
  ).split(" "),
);
const FILLERS = new Set("y ya ahora oye bueno despues luego tambien , .".split(" "));
/** Nombres de tipo: si no hay ninguna, no se busca la palabra dentro de otro nombre. */
const KINDS = new Set(
  ["puerta", "ventana", "paso", "muro", "cenefa", "pilar", "viga", "ducto", "zocalo", "nota"].map(
    stem,
  ),
);
const VAGUE = new Set(
  "cosa pieza equipo mueble artefacto dibujo elemento objeto recinto".split(" ").map(stem),
);

function readMentions(
  words: readonly string[],
  pieces: readonly Piece[],
): { mentions: Mention[]; unknownObject: boolean; nouns: Set<number> } {
  const mentions: Mention[] = [];
  const nouns = new Set<number>();
  const indirect = words.some(hasIndirect);
  let unknownObject = false;
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] as string;
    if (word === "#" || sideOf(word) || isVerb(word) || PARTS.has(word) || ARTICLES.has(word))
      continue;
    const token = nameTokens(word)[0];
    if (token === undefined) continue;
    let candidates = namedBy(token, pieces);
    let from = at - 1;
    while (from >= 0 && ARTICLES.has(words[from] as string)) from -= 1;
    if (candidates.length === 0 && !KINDS.has(token)) {
      const bare = isVerb(words[from] ?? "") && !hasClitic(words[from] as string);
      if (bare && from < at - 1 && !VAGUE.has(token)) unknownObject = true;
      continue;
    }
    nouns.add(at);
    // El resto del nombre ("horno convector", "mesón de obra") deja solo a las que lo llevan.
    let end = at;
    for (;;) {
      let next = end + 1;
      while (/^(?:de|del|la|el|con)$/.test(words[next] ?? "")) next += 1;
      const more =
        words[next] && !sideOf(words[next]) ? nameTokens(words[next] as string)[0] : undefined;
      const narrowed = candidates.filter(
        (piece) => more && nameTokens(piece.name).slice(1).includes(more),
      );
      if (narrowed.length === 0) break;
      candidates = narrowed;
      end = next;
      nouns.add(end);
    }
    const articles = words.slice(from + 1, at);
    mentions.push({
      at,
      candidates,
      role: roleOf(words, from, indirect),
      plural: articles.some((article) => PLURAL.has(article)),
      other: articles.some((article) => /^otr/.test(article)),
      any: articles.some((article) => /^un[oa]?s?$/.test(article)),
      side: sideAfter(words, end),
      state: stateAround(articles, words[end + 1]),
      sized: words[end + 1] === "de" && words[end + 2] === "#",
    });
    at = end;
  }
  return { mentions, unknownObject, nouns };
}

function namedBy(token: string, pieces: readonly Piece[]): Piece[] {
  const heads = pieces.filter((piece) => nameTokens(piece.name)[0] === token);
  return heads.length > 0 || KINDS.has(token)
    ? heads
    : pieces.filter((piece) => nameTokens(piece.name).includes(token));
}

function roleOf(words: readonly string[], link: number, indirect: boolean): Mention["role"] {
  const word = words[link];
  if (word === undefined || !LINKS.has(word)) return "object";
  if (word === "de" || word === "del")
    return PARTS.has(words[link - 1] ?? "") ? "object" : "reference";
  if (word !== "a" && word !== "al") return "reference";
  // "Súbele 10 a la campana" y "a la campana súbela": es sobre la campana.
  if (indirect) return "object";
  const first = words.slice(0, link).every((item) => FILLERS.has(item));
  return first && words.slice(link).some(hasClitic) ? "object" : "reference";
}

function sideAfter(words: readonly string[], end: number): Direction | null {
  const [one, two, three] = [words[end + 1], words[end + 2], words[end + 3]];
  if (one === "de" && two === "la") return sideOf(three);
  if (one === "de") return sideOf(two);
  if (one === "del") return two === "fondo" ? "up" : two === "lado" ? sideOf(three) : null;
  return sideOf(one);
}

function stateAround(articles: readonly string[], after: string | undefined): Mention["state"] {
  if ([...articles, after].some((word) => /^nuev[ao]s?$/.test(word ?? ""))) return "new";
  if (after === TO_DEMOLISH) return "demolish";
  return /^existentes?$/.test(after ?? "") ? "existing" : null;
}
