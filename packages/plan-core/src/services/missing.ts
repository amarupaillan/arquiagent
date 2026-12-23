import type { ServiceKind } from "@arquiagent/ops-schema";

import { type Doc, sortedIds } from "../doc.ts";
import { capital, nameOf } from "../names.ts";
import { serviceState } from "./place.ts";
import { type Need, needsOf, SERVICES } from "./kinds.ts";

export interface MissingService {
  equipment_id: string;
  /** Cualquiera de estos lo resuelve. */
  services: ServiceKind[];
  /** Por el tipo de equipo: nadie ha dicho que de verdad lo necesite. */
  assumed: boolean;
  /** "La freidora no tiene gas ni electricidad." */
  message: string;
}

/** Servicios que ya le llegan a un equipo. Un punto que se va a retirar no cuenta. */
export function servedBy(doc: Doc, equipmentId: string): Set<ServiceKind> {
  return new Set(
    Object.values(doc.services ?? {})
      .filter(
        (point) =>
          serviceState(doc, point) !== "demolish" && point.equipment_ids.includes(equipmentId),
      )
      .map((point) => point.service),
  );
}

/** Lo que le falta a un equipo. */
export function missingFor(doc: Doc, equipmentId: string): Need[] {
  const equipment = Object.hasOwn(doc.equipment, equipmentId)
    ? doc.equipment[equipmentId]
    : undefined;
  if (equipment === undefined || equipment.state === "demolish") return [];
  const served = servedBy(doc, equipmentId);
  return needsOf(equipment).filter((need) => !need.services.some((item) => served.has(item)));
}

/**
 * Lo que falta en todo el plano. Es un aviso: no impide nada. Los supuestos solo cuentan cuando ya
 * se empezaron a poner instalaciones; si no, cada plano que nunca las tuvo abriría lleno de avisos.
 */
export function missingServices(doc: Doc): MissingService[] {
  const started = Object.keys(doc.services ?? {}).length > 0;
  return sortedIds(doc.equipment).flatMap((id) =>
    missingFor(doc, id)
      .filter((need) => started || need.basis !== "typical")
      .map((need) => ({
        equipment_id: id,
        services: need.services,
        assumed: need.basis === "typical",
        message: `${capital(nameOf(doc, id))} no tiene ${need.services
          .map((service) => SERVICES[service].name)
          .join(" ni ")}.`,
      })),
  );
}
