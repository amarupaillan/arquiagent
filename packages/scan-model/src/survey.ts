import type { MeasuredV2, SurveyResultV2 } from "@arquiagent/scan-contract";
import type { Template } from "./answer.ts";
import { MARK_ERROR_MM, type Resolved } from "./resolve.ts";
import type { Room } from "./room.ts";

/** The size of the room, as the scale engine gives it. */
export interface Scale {
  readonly mm_per_unit: number;
  /** One standard deviation of the scale, as a share: 0.006 is 6 mm in each metre. */
  readonly relative_error: number;
  /** `escala.referencias[].id`. null: provisional scale. */
  readonly referencia: string | null;
}

export type SurveyPart = Pick<SurveyResultV2, "vanos" | "equipos" | "instalaciones">;

const round = (value: number): number => Math.round(value * 10) / 10 + 0;

/** What was understood, for `SurveyResultV2`. Nobody has said yes to any of it. */
export function toSurvey(room: Room, resolved: Resolved, scale: Scale): SurveyPart {
  const size = (mm: number, error: number): MeasuredV2 => ({
    mm: round(Math.max(0, mm)),
    estimada: {
      // Never 0: the contract does not accept an exact camera.
      error_mm: Math.max(1, round(Math.hypot(error, mm * scale.relative_error))),
      referencia: scale.referencia,
    },
  });
  return {
    vanos: resolved.openings.flatMap(({ id, tipo, bisagra }) => {
      const opening = room.openings.find((o) => o.id === id);
      const muro = room.walls.findIndex((w) => w.id === opening?.wall);
      if (!opening || muro < 0) return [];
      const { sigma } = opening;
      return [
        {
          muro,
          tipo,
          bisagra,
          desde: size(opening.offset, sigma),
          ancho: size(opening.width, sigma),
          alto: size(opening.height, sigma),
          antepecho: opening.bottom === 0 ? { mm: 0 } : size(opening.bottom, sigma),
        },
      ];
    }),
    equipos: resolved.equipment.map(({ id, nombre, box }) => ({
      id,
      nombre,
      x: round(box.center.x),
      y: round(box.center.y),
      giro: round(box.angle),
      ancho: size(box.width, box.error.width),
      fondo: size(box.depth, box.error.depth),
      alto: size(box.height, box.error.height),
      base: size(box.center.z, box.error.base),
      confirmado: false,
    })),
    instalaciones: resolved.installations.map(({ id, tipo, point, wall }) => ({
      id,
      tipo,
      x: round(point.x),
      y: round(point.y),
      altura: wall === null ? { mm: 0 } : size(point.z, MARK_ERROR_MM),
      ...(wall !== null && { muro: wall }),
      confirmado: false,
    })),
  };
}

/** By the drawing it was given, which is a closed list: the app puts these inside its sentences. */
const NAMES: Record<Exclude<Template, "generico">, string> = {
  meson: "el mesón",
  lavafondos: "el lavafondos",
  repisa: "la repisa",
  campana: "la campana",
  horno: "el horno",
  cocina: "la cocina",
  refrigerador: "el refrigerador",
};

/** A box that was cut, or that is only a part of something, has no name of its own. */
export function namesOf({ equipment }: Pick<Resolved, "equipment">): Record<string, string> {
  return Object.fromEntries(
    equipment.flatMap(({ bultos, plantilla }) => {
      const [box] = bultos;
      if (!box || bultos.length > 1 || box.includes("/") || plantilla === "generico") return [];
      return [[box, NAMES[plantilla]]];
    }),
  );
}
