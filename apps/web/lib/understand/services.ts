import type { ServiceKind } from "@arquiagent/ops-schema";
import type { Command, Hit, PlanDoc, View } from "@arquiagent/plan-contract";

import { pointsOn } from "@arquiagent/plan-core";

import { textOf } from "./new-wall.ts";
import { targetsOf } from "./parts.ts";
import { tellsPast, wonders } from "./phrase.ts";
import { type LengthUnit, plain, type Quantity, toMm } from "./quantities.ts";
import type { Selected } from "./types.ts";

/**
 * Instalaciones, sin IA: "ponle gas a la freidora", "la freidora necesita gas de 3/4 según la ficha",
 * "conecta el desagüe al lavafondos". Si una palabra no se entiende, no contesta y la frase sigue su
 * camino.
 */
export type WorksOrder =
  | { kind: "clear"; commands: Command[] }
  /** Falta elegir: una orden por cada respuesta. */
  | { kind: "ask"; text: string; commands: Command[] };

export interface WorksInput {
  said: string;
  doc: PlanDoc;
  view: View;
  selected: readonly Selected[];
  hit?: Hit | undefined;
  taught?: LengthUnit | null | undefined;
}

type AddService = Extract<Command, { verb: "add_service" }>;

const WORDS: ReadonlyArray<[string, readonly ServiceKind[], "both"?]> = [
  ["agua (?:fria y caliente|caliente y fria)", ["water_cold", "water_hot"], "both"],
  ["agua (?:fria|helada)", ["water_cold"]],
  ["agua caliente", ["water_hot"]],
  ["agua", ["water_cold", "water_hot"]],
  ["gas", ["gas"]],
  ["(?:electricidad|corriente|luz|electric[oa]|enchufe)", ["power"]],
  ["(?:desagues?|alcantarillado|canaleta)", ["drain"]],
  ["(?:extraccion|ventilacion)", ["exhaust"]],
];
const SERVICE = `(?:${WORDS.map(([word]) => word).join("|")})`;

const POLITE =
  /^(?:(?:oye|oiga|mira|a ver|ya|ahora|y|tambien|por favor|porfa|quiero que|necesito que) )+/;
const ADD =
  "(?:agreg|anad|pon|pong|coloc|coloqu|instal|sum|conect)(?:a|e|as|es|ar|er|en|an)?(?:le|les|me)?|falta|quiero|necesito|necesitamos";
const POINT = "(?:(?:punto|toma|salida|llave|arranque|conexion)(?: de)? (?:el |la )?)?";
const ADDS = new RegExp(
  `^(${ADD}) (?:(?:un|una|otro|otra|el|la) )?${POINT}(${SERVICE})(?: (.+))?$`,
);
const NEEDS = new RegExp(
  `^(?:(.+?) )??(no )?(?:necesita|lleva|usa|ocupa|pide|requiere|funciona (?:a|con)|va (?:a|con)|es(?: a)?) ` +
    `(?:un |una )?${POINT}(${SERVICE})(?: de (?!agua|gas|luz)(.+?))?(?:,? segun (.+))?$`,
);
const LINKS = /^(des)?conect(?:a|e|ar)(?:l[oa])? (.+)$/;
const HERE = /\b(?:aca|aqui|ahi|alli|en (?:este|ese) (?:punto|lugar|muro)|en (?:esta|esa) pared)\b/;
const REFUSES = /\b(?:no|sin|ni|nunca|tampoco)\b/;

const servicesIn = (word: string): (typeof WORDS)[number] | undefined =>
  WORDS.find(([pattern]) => new RegExp(`^${pattern}$`).test(word));

export function readServices(input: WorksInput): WorksOrder | null {
  // Lo que va después de "según" es la fuente, no el cuento de otra persona.
  const own = input.said.replace(/,?\s+seg[uú]n\s.*$/iu, "");
  if (/[?¿]/.test(input.said) || tellsPast(own) || wonders(own)) return null;
  return (
    needsOf(input) ?? (own === input.said ? (linkOf(input) ?? dropOf(input) ?? addOf(input)) : null)
  );
}

/** Sin signos, sin lo amable y con un solo espacio. */
const tidy = (text: string): string =>
  text
    .replace(/[.!¡;]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(POLITE, "")
    .replace(/ (?:por favor|porfa)$/, "");

const commandsFor = (lists: ReadonlyArray<readonly Command[]>, text: string): WorksOrder | null => {
  const commands = lists.flat();
  if (commands.length === 0 || commands.length > 4) return null;
  return commands.length === 1 ? { kind: "clear", commands } : { kind: "ask", text, commands };
};

/** "La freidora y al horno", cada uno por su cuenta. */
const SEVERAL = / y (?=(?:a |de |para )?(?:al|del|la|el|las|los) )/;

/** El nombre de un solo equipo. Si nombra a otro más, no se contesta por la mitad. */
const oneTarget: typeof targetsOf = (about, input) =>
  SEVERAL.test(about) ? [] : targetsOf(about, input);

/** Un dato que trae pegada otra parte de la frase: "3/4 y electricidad de 220". */
const RUNS_ON = new RegExp(
  `\\b(?:pero|aunque|porque|ademas|tambien)\\b|,| y (?!(?:media|medio|cuarto|un cuarto|tres cuartos)\\b)|\\b${SERVICE}\\b`,
);

// ---------- Lo que necesita ----------

function needsOf(input: WorksInput): WorksOrder | null {
  // Lo que se guarda (el dato y su fuente) va como él lo dijo: con sus mayúsculas y tildes.
  const said = input.said
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!]+$/, "");
  const low = plain(said);
  const skipped = low.length - low.replace(POLITE, "").length;
  const found = NEEDS.exec(low.slice(skipped));
  if (!found || low.length !== said.length) return null;
  const [, about = "", no, word = "", value, source] = found;
  const known = servicesIn(word);
  if (!known || (value !== undefined && RUNS_ON.test(value))) return null;
  const [, services, both] = known;
  const original = (part: string | undefined): string | undefined =>
    part === undefined ? undefined : said.slice(low.lastIndexOf(part)).slice(0, part.length);
  const targets = oneTarget(about, input);
  const make = (id: string, service: ServiceKind): Command => {
    const [fact, from] = [original(value), original(source)];
    return {
      verb: "set_need",
      id,
      service,
      needed: no === undefined,
      ...(fact ? { value: fact } : {}),
      ...(from ? { source: from } : {}),
    };
  };
  const [only, another] = targets;
  if (only && !another && (both || (no && services.length > 1))) {
    return { kind: "clear", commands: services.map((service) => make(only.id, service)) };
  }
  if (both) return null;
  return commandsFor(
    targets.map(({ id }) => services.map((service) => make(id, service))),
    another ? "¿Cuál de ellos?" : "¿Agua fría o caliente?",
  );
}

// ---------- Conectar ----------

function linkOf(input: WorksInput): WorksOrder | null {
  const text = tidy(plain(input.said));
  const found = LINKS.exec(text);
  if (!found || REFUSES.test(text)) return null;
  const [, off, body = ""] = found;
  const { doc } = input;
  const chosen = input.selected.find((item) => item.type === "service")?.id;
  const wordOf = (part: string): readonly ServiceKind[] | null =>
    servicesIn(
      part.replace(new RegExp(`^(?:(?:el|la|este|ese|esta|esa|un|una) )?${POINT}`), ""),
    )?.[1] ?? null;
  // "Conecta el gas a la freidora", "conecta la freidora al gas" o "conéctalo a la freidora".
  const ways = [...body.matchAll(/(?:^| )(?:a|al|con|de|del) /g)].map(({ index, 0: joint }) => {
    const [first, second] = [body.slice(0, index), body.slice(index + joint.length)];
    const [named, other] = [wordOf(first), wordOf(second)];
    const about = named || first === "" ? second : other ? first : "";
    return { kinds: named ?? other, targets: about === "" ? [] : oneTarget(about, input) };
  });
  const way = ways.find(
    ({ kinds, targets }) => targets.length > 0 && (kinds !== null || chosen !== undefined),
  );
  if (!way) return null;
  const { kinds, targets } = way;
  const all = Object.values(doc.services ?? {});
  const points = all.filter((point) =>
    chosen !== undefined &&
    (kinds === null || kinds.includes(doc.services?.[chosen]?.service ?? "gas"))
      ? point.id === chosen
      : kinds?.includes(point.service),
  );
  if (!off && points.length === 0 && kinds) {
    return commandsFor(
      targets.map(({ id }) =>
        kinds.map((service): Command => ({ verb: "add_service", service, equipment_id: id })),
      ),
      "¿Cuál de estos?",
    );
  }
  return commandsFor(
    targets.map(({ id }) =>
      points
        .filter((point) => point.equipment_ids.includes(id) === (off !== undefined))
        .map((point): Command => ({
          verb: "link_service",
          id: point.id,
          equipment_id: id,
          on: off === undefined,
        })),
    ),
    off ? "¿Cuál desconecto?" : "¿Cuál de estos?",
  );
}

// ---------- Sacar ----------

const DROPS = new RegExp(
  `^(?:saca|saque|quit[ae]|elimin[ae]|borr[ae]|bot[ae]|retir[ae])(?:le|les)? (?:el |la |los |las )?${POINT}(${SERVICE})(?: (.+))?$`,
);

/** "Sácale el desagüe", con un muro o un equipo elegido. */
function dropOf(input: WorksInput): WorksOrder | null {
  const found = DROPS.exec(tidy(plain(input.said)));
  const [only, another] = input.selected;
  if (!found || !only || another || (only.type !== "wall" && only.type !== "equipment"))
    return null;
  const [, word = "", tail = ""] = found;
  const kinds = servicesIn(word)?.[1];
  const about = only.type === "wall" ? THE_WALL.test(tail) : tail === "";
  if (!kinds || !about || word === "canaleta") return null;
  const { doc } = input;
  const { id } = only;
  const all =
    only.type === "wall"
      ? pointsOn(doc, id)
      : Object.values(doc.services ?? {}).filter((point) => point.equipment_ids.includes(id));
  const points = all.filter((point) => kinds.includes(point.service));
  const part = kinds[0] === "drain" ? "drain" : kinds[0] === "exhaust" ? "vent" : null;
  // Los de planos de antes son partes; y si no tiene ninguno, quien resuelve lo dice.
  const old = Object.keys((doc.walls[id] ?? doc.equipment[id])?.component?.parts ?? {});
  if (part && (points.length === 0 || old.some((name) => name.startsWith(part)))) {
    const changes = [{ part, reset: true as const }];
    return { kind: "clear", commands: [{ verb: "set_component", id, changes }] };
  }
  return commandsFor(
    points.map((point): Command[] =>
      only.type === "equipment" && point.equipment_ids.length > 1
        ? [{ verb: "link_service", id: point.id, equipment_id: id, on: false }]
        : [{ verb: "delete", id: point.id }],
    ),
    "Hay más de uno. ¿Cuál saco?",
  );
}

// ---------- Poner un punto ----------

function addOf(input: WorksInput): WorksOrder | null {
  const { hit, selected, taught = null } = input;
  const { text, quantities } = textOf(input.said);
  const found = ADDS.exec(tidy(text));
  if (!found || REFUSES.test(text)) return null;
  const [, verb = "", word = "", tail = ""] = found;
  const known = servicesIn(word);
  if (!known) return null;
  const [, services, both] = known;
  let rest = ` ${tail} `;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const taken = pattern.exec(rest);
    if (taken) rest = rest.replace(taken[0], " ");
    return taken;
  };
  let unclear = false;
  const measure = (index: string | undefined): number | undefined => {
    if (index === undefined) return undefined;
    const mm = toMm(quantities[Number(index)] as Quantity, { taught });
    if (mm === null) unclear = true;
    return mm ?? undefined;
  };

  const channel = word === "canaleta" ? channelOf(take, measure) : undefined;
  const z = channel
    ? undefined
    : measure(take(/ a #(\d+) (?:del (?:piso|suelo)|de (?:altura|alto))(?= )/)?.[1]);
  const mark = channel ? undefined : take(/ de #(\d+)(?: de diametro)?(?= )/)?.[1];
  const across = mark === undefined ? undefined : quantities[Number(mark)];
  // Un diámetro se dice con su unidad; un número suelto o en pulgadas no se adivina.
  if (across && (!/^(?:desague|ventilacion)$/.test(word) || !/^[cm]m$/.test(across.unit ?? ""))) {
    return null;
  }
  const wide = measure(mark);
  const here = take(HERE) !== null;
  if (unclear) return null;
  // "La cocina 4 platos": ese número es de su nombre.
  const names = rest.replace(/#(\d+)/g, (mark, index: string) => {
    const number = quantities[Number(index)];
    return number && number.unit === null ? String(number.value) : mark;
  });
  if (/#/.test(names)) return null;
  const about = names
    .trim()
    .replace(/^(?:para|en|junto a|al lado de|debajo de|bajo|detras de|atras de) /, "de ")
    .replace(/^(?:para|en|junto|al lado|debajo|bajo|detras|atras) del /, "del ");

  const kind = word === "ventilacion" ? "ventilación" : "desagüe";
  const label =
    wide !== undefined
      ? { label: `${kind} de ${wide} mm` }
      : word === "ventilacion"
        ? { label: kind }
        : {};

  // Con un muro elegido, "ponle un desagüe" es en ese muro.
  const wall = channel || (here && hit) ? null : wallOf(about, input);
  if (wall) {
    const height = z === undefined ? {} : { z };
    // Si tocó un punto de ese muro, va ahí.
    const spot = hit?.entity_id === wall ? { at: { x: hit.point.x, y: hit.point.y } } : null;
    const place = spot ?? { wall_id: wall };
    const on = services.map((service): AddService => ({
      verb: "add_service",
      service,
      ...place,
      ...height,
      ...label,
    }));
    return both ? { kind: "clear", commands: on } : commandsFor([on], "¿Agua fría o caliente?");
  }

  // Sin nombrar a nadie: lo elegido, o lo que tocó. Si tampoco hay, el que resuelve dice qué falta.
  const picked = selected.some((item) => item.type === "equipment");
  const toIt = /les?$/.test(verb);
  const whom = about !== "" || (picked && !here) || toIt ? targetsOf(about, input) : null;
  if (whom?.length === 0 && !SEVERAL.test(about)) return null;
  const at = whom === null || here ? hit?.point : undefined;
  if (here && !at) return null;
  const make = (service: ServiceKind, id?: string): AddService => ({
    verb: "add_service",
    service,
    ...(id === undefined ? {} : { equipment_id: id }),
    ...(at ? { at: { x: at.x, y: at.y } } : {}),
    ...(z === undefined ? {} : { z }),
    ...(channel ? { channel } : label),
  });
  const each = about.split(SEVERAL).map((part) => part.replace(/^para /, "de "));
  if (each.length > 1) {
    // "Conecta" habla de un punto que ya puede estar: no se ponen dos nuevos.
    if (verb.startsWith("conect")) return null;
    // "A la freidora y al horno": uno para cada uno, o nada.
    const found = each.map((part) => targetsOf(part, input));
    if (
      channel ||
      here ||
      (!both && services.length > 1) ||
      found.some((list) => list.length !== 1)
    ) {
      return null;
    }
    const commands = found.flatMap(([piece]) =>
      piece ? services.map((service) => make(service, piece.id)) : [],
    );
    return { kind: "clear", commands };
  }
  const ids = whom?.map(({ id }) => id) ?? [undefined];
  if (both) {
    return ids.length === 1
      ? { kind: "clear", commands: services.map((service) => make(service, ids[0])) }
      : null;
  }
  return commandsFor(
    ids.map((id) => services.map((service) => make(service, id))),
    ids.length > 1 ? "¿Para cuál de ellos?" : "¿Agua fría o caliente?",
  );
}

const THE_WALL =
  /^(?:(?:(?:al|del|a|de|en) )?(?:(?:el|la|est[ea]|es[ea]) )?(?:muro|pared|muralla|tabique))?$/;

/** El único muro elegido, si la frase no habla de otra cosa. */
function wallOf(about: string, { selected, doc }: WorksInput): string | null {
  const [only, another] = selected;
  if (!only || another || only.type !== "wall" || !THE_WALL.test(about)) return null;
  return Object.hasOwn(doc.walls, only.id) ? only.id : null;
}

function channelOf(
  take: (pattern: RegExp) => RegExpExecArray | null,
  measure: (index: string | undefined) => number | undefined,
): NonNullable<AddService["channel"]> {
  const sides = take(/ de #(\d+) (?:por|x) #(\d+)(?= )/);
  const width = measure(sides?.[2] ?? take(/ (?:y |, )?(?:de |por )?#(\d+) de ancho(?= )/)?.[1]);
  const length = measure(sides?.[1] ?? take(/ (?:y |, )?de #(\d+)(?: de largo)?(?= )/)?.[1]);
  const across = take(/ (?:horizontal|de lado a lado|a lo ancho)(?= )/);
  const away = take(/ (?:vertical|hacia el fondo|a lo largo)(?= )/);
  return {
    ...(length === undefined ? {} : { length }),
    ...(width === undefined ? {} : { width }),
    ...(across ? { run: "across" } : away ? { run: "away" } : {}),
  };
}
