import type { Op } from "@arquiagent/ops-schema";

import { clearFinishes } from "../finishes.ts";
import { dimensionsReferencing } from "../refs.ts";
import { human, nameOf } from "../names.ts";
import { own } from "./body.ts";
import { listed } from "../services/points.ts";
import type { Ask, CommandOf, Draft } from "./draft.ts";
import { stop } from "./stop.ts";

const STATES = {
  existing: "como existente",
  new: "como nuevo por construir",
  demolish: "para demoler",
} as const;

export function setState({ doc }: Ask, { id, state }: CommandOf<"set_state">): Draft {
  const said = `Marqué ${nameOf(doc, id)} ${STATES[state]}.`;
  const patch = { state };
  if (own(doc.walls, id)) {
    const inside = Object.values(doc.services ?? {}).filter(
      ({ host, state: own }) => host.on === "wall" && host.wall_id === id && own !== "demolish",
    );
    const names = listed([...new Set(inside.map((point) => nameOf(doc, point.id)))]);
    const also =
      state === "demolish" && inside.length > 0
        ? ` Ojo: con el muro se ${inside.length === 1 ? "va" : "van"} ${names}. Póngalo en otro lado si todavía hace falta.`
        : "";
    return { ops: [{ op: "wall.set", id, patch: { kind: state } }], said: said + also };
  }
  if (own(doc.openings, id)) return { ops: [{ op: "opening.set", id, patch }], said };
  if (own(doc.soffits, id)) return { ops: [{ op: "soffit.set", id, patch }], said };
  if (own(doc.equipment, id)) return { ops: [{ op: "equipment.set", id, patch }], said };
  if (own(doc.ceilings, id)) return { ops: [{ op: "ceiling.set", id, patch }], said };
  if (own(doc.elements, id)) return { ops: [{ op: "element.set", id, patch }], said };
  if (own(doc.services ?? {}, id)) return { ops: [{ op: "service.set", id, patch }], said };
  return stop(`No se puede marcar ${nameOf(doc, id)} como existente, nuevo o por demoler.`);
}

const EDGES = {
  square: "recto",
  chamfer: "cortado a 45°",
  round: "redondeado",
} as const;

export function setEdge({ doc }: Ask, { id, edge, mm }: CommandOf<"set_edge">): Draft {
  const soffit = own(doc.soffits, id);
  if (soffit === undefined) stop(`Solo una cenefa tiene canto, no ${nameOf(doc, id)}.`);
  // Sin medida se conserva la que tenía; si no tenía, no se inventa.
  const size = edge === "square" ? undefined : (mm ?? soffit.edge?.size);
  const next = { kind: edge, ...(size === undefined ? {} : { size }) };
  const measure = size === undefined ? "" : `, de ${human(size)}`;
  return {
    ops: [{ op: "soffit.set", id, patch: { edge: next } }],
    said: `Dejé el canto de la cenefa ${EDGES[edge]}${measure}.`,
  };
}

/** Cambia qué es, no dónde está ni cuánto ocupa. La categoría, las partes y lo que necesita eran del equipo anterior. */
export function replace({ doc }: Ask, command: CommandOf<"replace">): Draft {
  const { id, label, catalog_id } = command;
  const said = `Cambié ${nameOf(doc, id)} por «${label}», en el mismo lugar y con la misma medida.`;
  if (own(doc.equipment, id)) {
    const patch = {
      label,
      catalog_id: catalog_id ?? null,
      category: null,
      build: null,
      needs: null,
      component: null,
      library_id: null,
    };
    // Un producto de la librería viene con sus materiales: los que se le pusieron eran de la anterior.
    const cleared = catalog_id === undefined ? [] : clearFinishes(doc, id);
    return { ops: [...cleared, { op: "equipment.set", id, patch }], said };
  }
  if (own(doc.elements, id) && catalog_id === undefined) {
    return { ops: [{ op: "element.set", id, patch: { label } }], said };
  }
  return stop(
    `No se puede cambiar ${nameOf(doc, id)} por otra cosa. Se puede borrar y agregar de nuevo.`,
  );
}

export function remove({ doc }: Ask, { id }: CommandOf<"delete">): Draft {
  const name = nameOf(doc, id);
  const erase = (op: Op, dimensions: string[] = [], also: string[] = []): Draft => {
    const count = dimensions.length;
    const extras = [
      ...also,
      ...(count > 0
        ? [count === 1 ? "la cota que lo medía" : `las ${count} cotas que lo medían`]
        : []),
    ];
    return {
      ops: [...dimensions.map((dim): Op => ({ op: "dim.delete", id: dim })), op],
      said: `Borré ${name}${extras.length > 0 ? `, con ${extras.join(" y ")}` : ""}.`,
    };
  };
  if (own(doc.walls, id)) {
    const inside = Object.values(doc.openings).filter((opening) => opening.wall_id === id);
    const dimensions = dimensionsReferencing(
      doc,
      (ref) =>
        (ref.kind === "wall_end" && ref.wall_id === id) ||
        (ref.kind === "opening_edge" && inside.some((opening) => opening.id === ref.opening_id)),
    );
    const names = inside.map((opening) => nameOf(doc, opening.id));
    return erase({ op: "wall.delete", id }, dimensions, names);
  }
  if (own(doc.openings, id)) {
    const uses = dimensionsReferencing(
      doc,
      (ref) => ref.kind === "opening_edge" && ref.opening_id === id,
    );
    return erase({ op: "opening.delete", id }, uses);
  }
  if (own(doc.equipment, id)) {
    const uses = dimensionsReferencing(
      doc,
      (ref) => ref.kind === "equipment" && ref.equipment_id === id,
    );
    return erase({ op: "equipment.remove", id }, uses);
  }
  if (own(doc.soffits, id)) return erase({ op: "soffit.delete", id });
  if (own(doc.elements, id)) return erase({ op: "element.delete", id });
  if (own(doc.ceilings, id)) return erase({ op: "ceiling.delete", id });
  if (own(doc.spaces, id)) return erase({ op: "space.delete", id });
  if (own(doc.dimensions, id)) return erase({ op: "dim.delete", id });
  if (own(doc.notes, id)) return erase({ op: "note.delete", id });
  if (own(doc.services ?? {}, id)) return erase({ op: "service.delete", id });
  if (own(doc.floor_levels ?? {}, id)) return erase({ op: "floor_level.delete", id });
  return stop(`No se puede borrar ${name}.`);
}
