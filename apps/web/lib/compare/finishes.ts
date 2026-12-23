import { canonicalJson, capital, type Doc, nameOf, ofName } from "@arquiagent/plan-core";
import {
  type Finish,
  finishName,
  normalFinish,
  sceneOf,
  spacesOf,
  targetParts,
} from "@arquiagent/scene-core";

export interface FinishChange {
  /** Las piezas o recintos que cambiaron de terminación. */
  ids: string[];
  text: string;
}

const SURFACES = { walls: "las paredes", floor: "el piso", ceiling: "el cielo" } as const;

/**
 * Qué cambió de material entre dos versiones. Solo de lo que está en las dos: lo que se agregó o se
 * quitó ya se cuenta aparte.
 */
export function compareFinishes(before: Doc, after: Doc): FinishChange[] {
  const rooms = { before: roomsOf(before), after: roomsOf(after) };
  const [old, now] = [sceneOf(before).materials, sceneOf(after).materials];
  const found = new Map<string, string[]>();
  for (const target of [...new Set([...Object.keys(old), ...Object.keys(now)])].sort()) {
    const { piece, slot } = targetParts(target);
    const [id = piece, part] = piece.split("/");
    const place = placeName(before, after, rooms, id, slot, part !== undefined);
    if (place === null) continue;
    const text = told(place, own(old, target), own(now, target));
    if (text === null) continue;
    const ids = found.get(text) ?? [];
    if (!ids.includes(id)) ids.push(id);
    found.set(text, ids);
  }
  return [...[...found].map(([text, ids]) => ({ ids, text })), ...compareZones(before, after)];
}

/** Los pedazos del piso con su propia terminación. */
function compareZones(before: Doc, after: Doc): FinishChange[] {
  const [old, now] = [before.zones ?? {}, after.zones ?? {}];
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].sort().flatMap((id) => {
    const had = Object.hasOwn(old, id) ? old[id] : undefined;
    const has = Object.hasOwn(now, id) ? now[id] : undefined;
    const text =
      had === undefined
        ? `El piso tiene una zona nueva de ${label(has?.finish)}`
        : has === undefined
          ? `El piso ya no tiene la zona de ${label(had.finish)}`
          : told("una zona del piso", had.finish, has.finish);
    return text === null ? [] : [{ ids: [], text }];
  });
}

const own = (record: Record<string, Finish>, key: string): Finish | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

const roomsOf = (doc: Doc): Map<string, string | undefined> =>
  new Map(spacesOf(doc).map(({ id, name }) => [id, name]));

const isPiece = (doc: Doc, id: string): boolean =>
  [doc.walls, doc.openings, doc.soffits, doc.ceilings, doc.equipment, doc.elements].some((items) =>
    Object.hasOwn(items, id),
  );

/** "el piso de la cocina", "una cara del muro". null: no está en las dos versiones. */
function placeName(
  before: Doc,
  after: Doc,
  rooms: { before: Map<string, string | undefined>; after: Map<string, string | undefined> },
  id: string,
  slot: string | undefined,
  part: boolean,
): string | null {
  // "*" es en todos los recintos, y "level" el piso de un plano que todavía no cierra ninguno.
  const everywhere = id === "*" || id === "level";
  if (everywhere || (rooms.before.has(id) && rooms.after.has(id))) {
    if (slot !== "walls" && slot !== "floor" && slot !== "ceiling") return null;
    const surface = SURFACES[slot];
    if (everywhere) {
      return id === "*" && rooms.after.size > 1 ? `${surface} de todos los recintos` : surface;
    }
    const name = rooms.after.get(id);
    if (name !== undefined) return `${surface} de “${name}”`;
    return rooms.after.size === 1 ? surface : `${surface} de un recinto`;
  }
  if (!isPiece(before, id) || !isPiece(after, id)) return null;
  const name = nameOf(after, id);
  if (slot !== undefined) return `una cara ${ofName(name)}`;
  return part ? `una parte ${ofName(name)}` : name;
}

function told(place: string, old: Finish | undefined, now: Finish | undefined): string | null {
  const [had, has] = [label(old), label(now)];
  const many = /^(las|los) /.test(place);
  const say = (text: string): string => `${capital(place)} ${text}`;
  if (had === has) {
    if (sameFinish(old, now)) return null;
    return say(many ? `llevan ${has} puesto de otra forma` : `lleva ${has} puesto de otra forma`);
  }
  if (has === null) {
    return say(many ? `ya no llevan ${had}` : `ya no lleva ${had}`);
  }
  if (had === null) return say(many ? `ahora llevan ${has}` : `ahora lleva ${has}`);
  return say(many ? `pasan de ${had} a ${has}` : `pasa de ${had} a ${has}`);
}

const label = (finish: Finish | undefined): string | null =>
  finish === undefined ? null : `“${finishName(finish)}”`;

const sameFinish = (a: Finish | undefined, b: Finish | undefined): boolean =>
  canonicalJson(a && normalFinish(a)) === canonicalJson(b && normalFinish(b));
