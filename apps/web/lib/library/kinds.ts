import { classifyEquipment, defaultSize, type EquipmentKind } from "@arquiagent/scene-core";

import type { Family, Mount, Product } from "./types.ts";

/** Minúsculas, sin tildes y sin signos: así se comparan las palabras. */
export const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

/**
 * Piezas que la maqueta ya sabe dibujar, con su nombre y el frente y fondo de muestra. No salen de
 * ninguna ficha: son para partir, se marcan como supuestas y la persona las corrige.
 */
const EQUIPMENT: ReadonlyArray<readonly [EquipmentKind, string, number, number]> = [
  ["range", "Cocina", 900, 800],
  ["hood", "Campana", 1500, 1000],
  ["combi_oven", "Horno combi", 900, 850],
  ["convection_oven", "Horno de convección", 900, 850],
  ["fryer", "Freidora", 400, 800],
  ["griddle", "Plancha", 800, 700],
  ["grill", "Parrilla", 800, 700],
  ["salamander", "Salamandra", 700, 450],
  ["bain_marie", "Baño maría", 1200, 700],
  ["counter", "Mesón", 1500, 700],
  ["refrigerated_counter", "Mesón refrigerado", 1500, 700],
  ["refrigerator", "Refrigerador", 700, 800],
  ["freezer", "Congelador", 700, 800],
  ["display_case", "Vitrina", 1200, 700],
  ["ice_machine", "Máquina de hielo", 600, 700],
  ["sink", "Lavafondos", 1400, 700],
  ["hand_sink", "Lavamanos", 450, 400],
  ["dishwasher", "Lavavajillas", 650, 750],
  ["shelving", "Estantería", 1200, 500],
  ["wall_shelf", "Repisa de muro", 1200, 350],
  ["mixer", "Batidora", 600, 700],
  ["tray_trolley", "Carro bandejero", 600, 700],
  ["bin", "Basurero", 450, 450],
  ["blast_chiller", "Abatidor", 800, 800],
  ["water_softener", "Ablandador de agua", 600, 450],
  ["water_filter", "Filtro de agua", 400, 200],
  ["wire_wall_shelf", "Repisa de rejilla", 1200, 350],
  ["wire_shelving", "Estantería de rejilla", 1200, 500],
];

export const GENERIC: readonly Product[] = EQUIPMENT.map(([kind, name, w, d]) => {
  const { height, mount } = defaultSize(kind);
  return {
    id: `base:${kind}`,
    tag: "base",
    name,
    brand: null,
    model: null,
    family: "equipment",
    category: name.toLowerCase(),
    dims: { w, d, h: height },
    mount,
    photo: null,
    model3d: null,
    source: null,
    license: null,
    licenseUrl: null,
    attribution: null,
    confirmed: false,
    generic: true,
  };
});

export interface Kind {
  category: string;
  family: Family;
  mount: Mount | null;
  /** Parte de la categoría con que está en Poly Haven. null: allá no hay. */
  haven: string | null;
}

interface Rule extends Kind {
  words: RegExp;
}
const rule = (
  words: RegExp,
  category: string,
  family: Family,
  haven: string,
  mount: Mount | null = "floor",
): Rule => ({ words, category, family, haven, mount });

/** Lo que no es equipo de cocina. Lo específico va antes que lo general. */
const INTERIOR: readonly Rule[] = [
  rule(
    /\b(pisos? de bar|taburetes?|banquetas?|bar ?stools?|stools?)\b/,
    "piso de bar",
    "furniture",
    "Stools & Bar Seating",
  ),
  rule(
    /\b(sillon(es)?|butacas?|poltronas?|armchairs?|lounge chairs?)\b/,
    "sillón",
    "furniture",
    "Seating/Chairs",
  ),
  rule(/\b(sofas?|sofa|couch(es)?)\b/, "sofá", "furniture", "Sofas & Couches"),
  rule(/\b(sillas?|chairs?)\b/, "silla", "furniture", "Seating/Chairs"),
  rule(/\b(bancas?|bancos?|bench(es)?)\b/, "banca", "furniture", "Benches"),
  rule(
    /\b(lamparas? de (mesa|pie|escritorio)|veladores?|table lamps?|desk lamps?|floor lamps?)\b/,
    "lámpara de mesa",
    "lighting",
    "Lighting/Floor & Desk",
  ),
  rule(
    /\b(apliques?|lamparas? de muro|wall lamps?|sconces?)\b/,
    "aplique",
    "lighting",
    "Lighting/Wall",
    "wall",
  ),
  rule(
    /\b(lamparas?|luminarias?|colgantes?|focos?|pendant|lamps?|ceiling lights?|chandeliers?)\b/,
    "lámpara colgante",
    "lighting",
    "Lighting/Ceiling",
    "ceiling",
  ),
  rule(
    /\b(macetas?|maceteros?|plantas?|potted plants?|plants?)\b/,
    "planta",
    "decoration",
    "Potted Plants",
  ),
  rule(/\b(floreros?|jarron(es)?|vases?)\b/, "florero", "decoration", "Vases & Vessels", "counter"),
  rule(/\b(cuadros?|marcos?|picture frames?)\b/, "cuadro", "decoration", "Picture Frames", "wall"),
  rule(
    /\b(mesas? de (centro|cafe)|coffee tables?)\b/,
    "mesa de centro",
    "furniture",
    "Coffee Tables",
  ),
  rule(
    /\b(mesas? (de )?(comedor|restaurante|redondas?|cuadradas?)|dining tables?|(?:wooden|round) tables?)\b/,
    "mesa de comedor",
    "furniture",
    "Dining Tables",
  ),
];

/** Qué es, por sus palabras. Equipo primero: "mesa refrigerada" no es un mueble de comedor. */
export function kindOf(text: string): Kind | null {
  const words = plain(text).replace(/^(?:una?|la|el|los|las|unos|unas|the|an?) /, "");
  const interior = INTERIOR.find((item) => item.words.test(words));
  const equipment = classifyEquipment({ label: text });
  const generic = GENERIC.find((item) => item.id === `base:${equipment}`);
  // Lo primero que se nombra es lo que es: "silla de cocina" es una silla, "horno para pizzas", un horno.
  const named = interior?.words.exec(words)?.index === 0;
  if (generic && !named && !(interior && equipment === "counter")) {
    return { category: generic.category, family: "equipment", mount: generic.mount, haven: null };
  }
  if (!interior) return null;
  const { category, family, mount, haven } = interior;
  return { category, family, mount, haven };
}

/** Otras formas de pedir una pieza genérica. Solo si es todo lo que dijo: "abatidor Irinox" no es esta. */
const ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^repisas?( lisas?)?( (de|al) muro| murales?| mural)?$/, "Repisa de muro"],
  [
    /^repisas? ((de |al )?muro |mural )?(de )?(rejilla|alambre)( (de|al) muro| mural)?$/,
    "Repisa de rejilla",
  ],
  [
    /^(repisas?|estantes?) (lisas? )?(de pie|de piso)( lisas?)?$|^estanter(ia|ias) lisas?$/,
    "Estantería",
  ],
  [
    /^((repisas?|estantes?) de pie|estanter(ia|ias)|racks?) (de )?(rejilla|alambre)$|^(repisas?|estantes?) (de )?(rejilla|alambre) de pie$/,
    "Estantería de rejilla",
  ],
  [/^estantes?( lisos?)?$/, "Estantería"],
  [
    /^(abatidor de temperatura|celda de abatimiento|congelador rapido|ultracongelador)$/,
    "Abatidor",
  ],
  [/^(ablandador|descalcificador|suavizador)( (de|para) agua)?$/, "Ablandador de agua"],
  [/^(filtro (de|para) agua|purificador( de agua)?)$/, "Filtro de agua"],
];

/** "Un filtro" puede ser de agua, de campana o de aceite: no se adivina. */
export const isVague = (text: string): boolean => /^filtros?$/.test(plain(text));

/** El nombre con que está la pieza genérica, si la pidió de otra manera. */
export const canonical = (text: string): string => {
  const words = plain(text);
  return ALIASES.find(([pattern]) => pattern.test(words))?.[1] ?? text;
};

/** Todas las palabras de lo buscado están en el producto, en cualquier orden y aunque vayan a medias. */
export function matches(product: Product, text: string): boolean {
  const wanted = plain(text).split(" ").filter(Boolean).map(singular);
  if (wanted.length === 0) return true;
  const { name, brand, model, category } = product;
  const have = plain([name, brand, model, category].filter(Boolean).join(" ")).split(" ");
  return wanted.every((word) => have.some((other) => other.startsWith(word)));
}

/** "hornos" también encuentra "horno", y "refrigeradores", "refrigerador". */
const singular = (word: string): string =>
  word.length > 5 && word.endsWith("es") && !/[aeiou]/.test(word.at(-3) ?? "a")
    ? word.slice(0, -2)
    : word.length > 3 && word.endsWith("s")
      ? word.slice(0, -1)
      : word;
