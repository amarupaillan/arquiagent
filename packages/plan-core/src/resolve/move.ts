import type { Element, Soffit, Wall } from "@arquiagent/ops-schema";

import type { Doc } from "../doc.ts";
import { add, clean, dot, leftNormal, scale, sub, unit } from "../geometry.ts";
import { capital, human, nameOf } from "../names.ts";
import { axesOf, type Body, bodyOf, own, placeOps } from "./body.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { hostsAt, linksAt, moveWallOps } from "./move-wall.ts";
import { moveOpening } from "./openings.ts";
import { moveServiceBy, servicesOf } from "./services.ts";
import { ask, option, stop } from "./stop.ts";
import { alignedVector, directionWords, isVertical, nearestDirection, opposite } from "./view.ts";

export function moveBy(context: Ask, raw: CommandOf<"move_by">): Draft {
  const { doc, frame } = context;
  if (raw.mm === 0) stop("Dígame cuánto hay que mover.");
  // "Menos 50 a la derecha" es 50 a la izquierda: así lo que se dice coincide con lo que se ve.
  const command = raw.mm > 0 ? raw : { ...raw, mm: -raw.mm, direction: opposite(raw.direction) };
  const { id, direction, mm } = command;
  const wall = own(doc.walls, id);
  if (wall) return moveWall(context, command, wall);
  const opening = own(doc.openings, id);
  if (opening) return moveOpening(context, command, opening);
  const service = own(servicesOf(doc), id);
  if (service) return moveServiceBy(context, command, service);
  const body = bodyOf(doc, id);
  if (body === undefined) stop(`No se puede mover ${nameOf(doc, id)}.`);
  if (isVertical(frame, direction)) return moveUp(context, command, body);
  const shift = scale(alignedVector(frame, direction, axesOf(body.rotation)[0]), mm);
  return {
    ops: placeOps(doc, body, add(body.center, shift)),
    said: `Corrí ${nameOf(doc, id)} ${human(mm)} ${directionWords(frame, direction)}.`,
  };
}

function moveWall({ doc, frame }: Ask, command: CommandOf<"move_by">, wall: Wall): Draft {
  const { direction, mm } = command;
  const dir = unit(sub(wall.b, wall.a));
  const normal = leftNormal(dir);
  const wanted = alignedVector(frame, direction, dir);
  const words = directionWords(frame, direction);
  const across = dot(wanted, normal);
  // Con menos de unos 20° hacia el lado, lo pedido es a lo largo del muro.
  if (Math.abs(across) < 0.35) {
    const walls = Object.values(doc.walls);
    const self = new Set([wall.id]);
    const joined = [wall.a, wall.b].some(
      (p) => linksAt(walls, p, self).length + hostsAt(walls, p, self).length > 0,
    );
    if (joined) {
      const side = nearestDirection(frame, normal);
      ask("Ese muro está unido a otros: puede correr de lado, no a lo largo. ¿Hacia dónde?", [
        ...[side, opposite(side)].map((to) =>
          option(`${human(mm)} ${directionWords(frame, to)}`, { ...command, direction: to }),
        ),
      ]);
    }
    const delta = scale(dir, Math.sign(dot(wanted, dir)) * mm);
    const { ops } = moveWallOps(doc, wall.id, delta);
    return { ops, said: `Corrí el muro ${human(mm)} ${words}.` };
  }
  const { ops, companions } = moveWallOps(doc, wall.id, scale(normal, Math.sign(across) * mm));
  const also = companions.length > 0 ? ", junto con el que sigue en la misma línea" : "";
  return { ops, said: `Corrí el muro ${human(mm)} ${words}${also}.` };
}

function moveUp({ doc, frame }: Ask, command: CommandOf<"move_by">, body: Body): Draft {
  const { id, direction, mm } = command;
  const up = direction === "up" ? mm : -mm;
  const name = nameOf(doc, id);
  const said = (rest: string): string =>
    `Moví ${name} ${human(mm)} ${directionWords(frame, direction)}: ${rest}.`;
  if (body.kind === "soffit") {
    // La cenefa cuelga del cielo: subirla es que baje menos.
    const drop = clean((own(doc.soffits, id) as Soffit).drop - up);
    if (drop <= 0) stop(`La cenefa no puede subir ${human(mm)}: llegaría al cielo.`);
    const ops: Draft["ops"] = [{ op: "soffit.set", id, patch: { drop } }];
    return { ops, said: said(`ahora baja ${human(drop)} desde el cielo`) };
  }
  if (body.kind === "equipment") return moveEquipmentUp(doc, id, up, said);
  const element = own(doc.elements, id) as Element;
  const base = clean(element.base_z + up);
  if (base < 0) stop(`${capital(name)} no puede bajar ${human(mm)}: quedaría bajo el piso.`);
  const path = element.path.map((p) => (p.z === undefined ? p : { ...p, z: clean(p.z + up) }));
  return {
    ops: [{ op: "element.set", id, patch: { base_z: base, path } }],
    said: said(`la base queda a ${human(base)} del piso`),
  };
}

function moveEquipmentUp(doc: Doc, id: string, up: number, said: (rest: string) => string): Draft {
  const piece = doc.equipment[id];
  const name = nameOf(doc, id);
  if (piece?.base_z === undefined) {
    stop(`No sé a qué altura está ${name}. Dígame primero a cuánto queda del piso.`);
  }
  const base = clean(piece.base_z + up);
  if (base < 0) {
    stop(`${capital(name)} está a ${human(piece.base_z)} del piso: no puede bajar ${human(up)}.`);
  }
  return {
    ops: [{ op: "equipment.set", id, patch: { base_z: base } }],
    said: said(`queda a ${human(base)} del piso`),
  };
}
