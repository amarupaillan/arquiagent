import {
  type Corner as CornerSchema,
  type MeasuredV2,
  type Point3,
  type ScaleReference,
  ScanGeometry,
  SurveyResultV2,
} from "@arquiagent/scan-contract";
import type { z } from "zod";
import { check } from "./errors.ts";
import type { ScaleVersion } from "./history.ts";
import { SAME_POINT } from "./references.ts";
import { Scale } from "./scale.ts";

type Corner = z.infer<typeof CornerSchema>;

/** Nobody marks an edge in a photo better than this, whatever the numbers say. */
const MIN_ERROR_MM = 1;

const MAX_NOTICES = 50;

const TOOLS = { laser: "laser", tape: "huincha" } as const;

/**
 * The room in millimetres. The scan is never changed: another scale is another multiplication.
 *
 * What the geometry cannot know goes in neutral and is for the app or the model to fill in: the name
 * of each box, the hinge, and the kind of an opening the scan did not recognise. Openings and boxes
 * keep the order of the geometry, and boxes also their id. Nothing is rounded.
 */
export function toSurveyResult(
  geometry: ScanGeometry,
  scale: Scale | ScaleVersion,
): SurveyResultV2 {
  const { corners, ceiling, openings, boxes, walls, warnings } = check(
    ScanGeometry,
    geometry,
    "INVALID_GEOMETRY",
  );
  const { mm_per_unit, rel_error, provisional, references } = check(Scale, scale, "INVALID_SCALE");
  const referencia = provisional ? null : (references[0]?.id ?? null);

  /** `sigmas`: how badly placed its ends are, in scan units. */
  const estimate = (units: number, ...sigmas: number[]): MeasuredV2 => {
    const mm = Math.max(0, units) * mm_per_unit;
    const error_mm = Math.hypot(mm * rel_error, ...sigmas.map((sigma) => sigma * mm_per_unit));
    return { mm, estimada: { error_mm: Math.max(MIN_ERROR_MM, error_mm), referencia } };
  };

  const ends = new Map(
    walls.map(({ id }, i) => [
      id,
      [corners[i] as Corner, corners[(i + 1) % corners.length] as Corner] as const,
    ]),
  );
  const endsOf = (wall: string) => ends.get(wall) as readonly [Corner, Corner];

  const result = {
    puntos: corners.map(({ x, y }) => [x * mm_per_unit, y * mm_per_unit]),
    muros: walls.map(({ id }) => {
      const [from, to] = endsOf(id);
      return (
        measuredWall(id, from, to, references) ??
        estimate(Math.hypot(to.x - from.x, to.y - from.y), from.sigma, to.sigma)
      );
    }),
    altura: ceiling && estimate(ceiling.height, ceiling.sigma),
    espesor: null,
    diagonales: [],
    vanos: openings.map(({ wall, hint, offset, width, height, bottom, sigma }) => ({
      muro: walls.findIndex(({ id }) => id === wall),
      tipo:
        hint === "door"
          ? "puerta"
          : hint === "window" || (hint === "unknown" && bottom > 0)
            ? "ventana"
            : "paso",
      bisagra: "izquierda",
      desde: estimate(offset, sigma, endsOf(wall)[0].sigma),
      ancho: estimate(width, sigma),
      alto: estimate(height, sigma),
      antepecho: estimate(bottom, sigma),
    })),
    escuadra: "supuesta",
    avisos: notices(warnings.map(({ message }) => message)),
    equipos: boxes.map(({ id, center, width, depth, height, angle, sigma }, i) => ({
      id,
      nombre: `Bulto ${i + 1}`,
      x: center.x * mm_per_unit,
      y: center.y * mm_per_unit,
      giro: angle,
      ancho: estimate(width, sigma),
      fondo: estimate(depth, sigma),
      alto: estimate(height, sigma),
      base: estimate(center.z, sigma),
      confirmado: false,
    })),
    instalaciones: [],
    escala: {
      provisional,
      referencias: references.map(({ id, kind, label, real_mm, real_error_mm }) => ({
        id,
        tipo: kind,
        nombre: label,
        mm: real_mm,
        error_mm: real_error_mm,
      })),
    },
  };
  return check(SurveyResultV2, result, "INVALID_RESULT");
}

/**
 * The wall as somebody measured it with a laser or a tape: only if the reference names this wall and
 * goes from corner to corner, level. The ends are the corners themselves, not points near them: a
 * badly placed corner must not let part of a wall pass for the whole one.
 */
function measuredWall(
  id: string,
  from: Corner,
  to: Corner,
  references: readonly ScaleReference[],
): MeasuredV2 | undefined {
  const at = (point: Point3, corner: Corner) =>
    Math.hypot(point.x - corner.x, point.y - corner.y) <= SAME_POINT;
  const [best] = references
    .filter(({ target, a, b }) => {
      const whole = (at(a, from) && at(b, to)) || (at(a, to) && at(b, from));
      return target === id && whole && Math.abs(a.z - b.z) <= SAME_POINT;
    })
    .flatMap(({ kind, real_mm, real_error_mm }) =>
      kind === "laser" || kind === "tape" ? [{ con: TOOLS[kind], real_mm, real_error_mm }] : [],
    )
    .sort((a, b) => a.real_error_mm - b.real_error_mm);
  return best && { mm: best.real_mm, con: best.con };
}

/** The result takes fewer notices than the scan: the last one says how many are left out. */
function notices(all: string[]): string[] {
  if (all.length <= MAX_NOTICES) return all;
  const shown = all.slice(0, MAX_NOTICES - 1);
  return [...shown, `Hay ${all.length - shown.length} avisos más del escaneo.`];
}
