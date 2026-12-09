import type { Op } from "@arquiagent/ops-schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  apply,
  canonicalJson,
  detectRooms,
  cloneDoc,
  type Doc,
  emptyDoc,
  invert,
  render,
  validate,
} from "../src/index.ts";

/** Semilla y número de casos fijos: las propiedades son reproducibles. */
const RUN = { seed: 20261209, numRuns: 200 } as const;

interface Step {
  kind: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  pick: number;
  dx: number;
  dy: number;
  offset: number;
  width: number;
  thickness: number;
}

/**
 * Coordenada: mitad libre, mitad sobre una cuadrícula de 500 mm con ruido de
 * ±30 mm. La cuadrícula provoca uniones de extremos (snap) con frecuencia.
 */
const coord = fc.oneof(
  fc.integer({ min: -3000, max: 6000 }),
  fc
    .tuple(fc.integer({ min: -6, max: 12 }), fc.integer({ min: -30, max: 30 }))
    .map(([cell, jitter]) => cell * 500 + jitter),
);

const stepArb: fc.Arbitrary<Step> = fc.record({
  kind: fc.integer({ min: 0, max: 6 }),
  x1: coord,
  y1: coord,
  x2: coord,
  y2: coord,
  pick: fc.nat(),
  dx: fc.integer({ min: -400, max: 400 }),
  dy: fc.integer({ min: -400, max: 400 }),
  offset: fc.integer({ min: 0, max: 5000 }),
  width: fc.integer({ min: 300, max: 1500 }),
  thickness: fc.integer({ min: 50, max: 300 }),
});

/** Traduce un paso abstracto a una operación concreta sobre el documento actual. */
function stepToOp(doc: Doc, step: Step): Op | undefined {
  const walls = Object.keys(doc.walls).sort();
  const openings = Object.keys(doc.openings).sort();
  const wallId = walls.length > 0 ? walls[step.pick % walls.length] : undefined;
  const openingId = openings.length > 0 ? openings[step.pick % openings.length] : undefined;
  const a = { x: step.x1, y: step.y1 };
  const b = { x: step.x2, y: step.y2 };
  switch (step.kind) {
    case 0:
      if (step.x1 === step.x2 && step.y1 === step.y2) return undefined;
      return { op: "wall.add", a, b, thickness: step.thickness };
    case 1:
      return wallId === undefined
        ? undefined
        : { op: "wall.move", id: wallId, delta: { x: step.dx, y: step.dy } };
    case 2:
      return wallId === undefined ? undefined : { op: "wall.set", id: wallId, patch: { b } };
    case 3:
      return wallId === undefined ? undefined : { op: "wall.delete", id: wallId };
    case 4:
      return wallId === undefined
        ? undefined
        : {
            op: "opening.add",
            wall_id: wallId,
            offset: step.offset,
            width: step.width,
            type: "door",
          };
    case 5:
      return openingId === undefined ? undefined : { op: "opening.delete", id: openingId };
    default:
      return wallId === undefined ? undefined : { op: "wall.mark_demolish", id: wallId };
  }
}

/** Ejecuta pasos válidos, devolviendo la secuencia de documentos y operaciones aceptadas. */
function runSteps(steps: Step[]): Array<{ before: Doc; op: Op; after: Doc }> {
  let doc = emptyDoc();
  const accepted: Array<{ before: Doc; op: Op; after: Doc }> = [];
  for (const step of steps) {
    const op = stepToOp(doc, step);
    if (op === undefined) continue;
    const result = apply(doc, [op]);
    if (!result.ok) continue;
    accepted.push({ before: doc, op, after: result.value });
    doc = result.value;
  }
  return accepted;
}

describe("propiedades: apply + invert sobre muros y vanos", () => {
  it("apply seguido de invert devuelve el documento original (equivalencia canónica de entidades), en cada paso aceptado", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 25 }), (steps) => {
        for (const { before, op, after } of runSteps(steps)) {
          const inverse = invert(before, [op]);
          expect(inverse.ok).toBe(true);
          if (!inverse.ok) return false;
          const restored = apply(after, inverse.value);
          expect(restored.ok).toBe(true);
          if (!restored.ok) return false;
          expect(canonicalJson(restored.value)).toBe(canonicalJson(before));
        }
        return true;
      }),
      RUN,
    );
  });

  it("los vanos quedan dentro de su muro y sin solaparse tras cualquier secuencia válida", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        const last = runSteps(steps).at(-1)?.after ?? emptyDoc();
        for (const opening of Object.values(last.openings)) {
          const wall = last.walls[opening.wall_id];
          expect(wall).toBeDefined();
          if (wall === undefined) return false;
          const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
          expect(opening.offset).toBeGreaterThanOrEqual(0);
          expect(opening.offset + opening.width).toBeLessThanOrEqual(length + 1e-6);
        }
        const warnings = validate(last).filter(
          (w) => w.code === "OPENING_OVERLAP" || w.code === "OPENING_OUT_OF_WALL",
        );
        expect(warnings).toEqual([]);
        return true;
      }),
      RUN,
    );
  });

  it("un desplazamiento de cero no cambia ningún documento (idempotencia de la unión)", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 25 }), (steps) => {
        const doc = runSteps(steps).at(-1)?.after ?? emptyDoc();
        for (const id of Object.keys(doc.walls).sort()) {
          const once = apply(doc, [{ op: "wall.move", id, delta: { x: 0, y: 0 } }]);
          expect(once.ok).toBe(true);
          if (!once.ok) return false;
          const twice = apply(once.value, [{ op: "wall.move", id, delta: { x: 0, y: 0 } }]);
          expect(twice.ok).toBe(true);
          if (!twice.ok) return false;
          expect(canonicalJson(twice.value)).toBe(canonicalJson(once.value));
        }
        return true;
      }),
      RUN,
    );
  });

  it("tras un desplazamiento no nulo, repetir el de cero no cambia el documento", () => {
    fc.assert(
      fc.property(
        fc.array(stepArb, { maxLength: 25 }),
        fc.integer({ min: -400, max: 400 }),
        fc.integer({ min: -400, max: 400 }),
        (steps, dx, dy) => {
          const doc = runSteps(steps).at(-1)?.after ?? emptyDoc();
          const id = Object.keys(doc.walls).sort()[0];
          if (id === undefined || (dx === 0 && dy === 0)) return true;
          const moved = apply(doc, [{ op: "wall.move", id, delta: { x: dx, y: dy } }]);
          if (!moved.ok) return true;
          const again = apply(moved.value, [{ op: "wall.move", id, delta: { x: 0, y: 0 } }]);
          expect(again.ok).toBe(true);
          if (!again.ok) return false;
          expect(canonicalJson(again.value)).toBe(canonicalJson(moved.value));
          return true;
        },
      ),
      RUN,
    );
  });

  it("validate no modifica el documento", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 25 }), (steps) => {
        const doc = runSteps(steps).at(-1)?.after ?? emptyDoc();
        const snapshot = canonicalJson(doc);
        validate(doc);
        expect(canonicalJson(doc)).toBe(snapshot);
        return true;
      }),
      RUN,
    );
  });

  it("render es determinista: el mismo documento da el mismo SVG", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 25 }), (steps) => {
        const doc = runSteps(steps).at(-1)?.after ?? emptyDoc();
        expect(render(doc)).toBe(render(cloneDoc(doc)));
        return true;
      }),
      RUN,
    );
  });

  it("apply no muta el documento de entrada en ninguna secuencia", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 20 }), (steps) => {
        const doc = runSteps(steps).at(-1)?.after ?? emptyDoc();
        const snapshot = canonicalJson(doc);
        for (const step of steps) {
          const op = stepToOp(doc, step);
          if (op !== undefined) apply(doc, [op]);
        }
        expect(canonicalJson(doc)).toBe(snapshot);
        return true;
      }),
      RUN,
    );
  });
});

/** Distancia de un punto al segmento a–b (mm), para comprobar uniones en T. */
function distToSegment(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t =
    len2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
  return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
}

describe("propiedades: uniones en T y recintos", () => {
  it("tras un wall.add sin id, todo extremo a menos de la tolerancia de un muro queda sobre su eje o en un extremo", () => {
    let joins = 0;
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        for (const { before, op, after } of runSteps(steps)) {
          if (op.op !== "wall.add" || op.id !== undefined) continue;
          const added = Object.keys(after.walls).find((id) => before.walls[id] === undefined);
          const wall = added === undefined ? undefined : after.walls[added];
          if (wall === undefined) return false;
          for (const end of [wall.a, wall.b]) {
            const near = Object.values(before.walls).map((other) =>
              distToSegment(end, other.a, other.b),
            );
            const closest = Math.min(...near);
            if (closest > 20) continue;
            // Dentro de la tolerancia debe haber un muro con el extremo sobre su eje (o en un extremo).
            expect(Math.min(...near)).toBeLessThan(1e-6);
            if (near.some((d) => d < 1e-6)) joins += 1;
          }
        }
        return true;
      }),
      RUN,
    );
    // La generación debe ejercitar uniones de verdad, no solo el caso vacío.
    expect(joins).toBeGreaterThan(0);
  });

  it("tras un wall.move, los extremos en T sobre el muro movido siguen sobre su eje", () => {
    let checked = 0;
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        for (const { before, op, after } of runSteps(steps)) {
          if (op.op !== "wall.move") continue;
          const moved = before.walls[op.id];
          const movedAfter = after.walls[op.id];
          if (moved === undefined || movedAfter === undefined) return false;
          for (const otherId of Object.keys(before.walls)) {
            if (otherId === op.id) continue;
            const other = before.walls[otherId];
            const otherAfter = after.walls[otherId];
            if (other === undefined || otherAfter === undefined) return false;
            for (const end of ["a", "b"] as const) {
              const p = other[end];
              // Solo uniones en T: no próximo a un extremo del muro (eso lo mueve la unión de extremos).
              if (
                Math.min(
                  Math.hypot(p.x - moved.a.x, p.y - moved.a.y),
                  Math.hypot(p.x - moved.b.x, p.y - moved.b.y),
                ) <= 20
              )
                continue;
              if (distToSegment(p, moved.a, moved.b) > 20) continue;
              const len2 = (moved.b.x - moved.a.x) ** 2 + (moved.b.y - moved.a.y) ** 2;
              const t =
                ((p.x - moved.a.x) * (moved.b.x - moved.a.x) +
                  (p.y - moved.a.y) * (moved.b.y - moved.a.y)) /
                len2;
              if (t <= 0 || t >= 1) continue;
              // Si la proyección cae fuera del muro movido, el extremo no se recoloca (ver README).
              const q = otherAfter[end];
              expect(distToSegment(q, movedAfter.a, movedAfter.b)).toBeLessThan(1e-6);
              checked += 1;
            }
          }
        }
        return true;
      }),
      RUN,
    );
    expect(checked).toBeGreaterThan(0);
  });

  it("detectRooms no lanza tras cualquier secuencia: cada recinto tiene área positiva y muros del documento", () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        const last = runSteps(steps).at(-1)?.after ?? emptyDoc();
        for (const room of detectRooms(last)) {
          expect(room.area_mm2).toBeGreaterThan(0);
          for (const id of room.boundary_wall_ids) {
            expect(last.walls[id]?.kind).not.toBe("demolish");
            expect(last.walls[id]).toBeDefined();
          }
        }
        return true;
      }),
      RUN,
    );
  });
});
