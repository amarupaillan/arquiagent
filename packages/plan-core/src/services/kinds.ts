import type { Equipment, EquipmentNeed, ServiceKind } from "@arquiagent/ops-schema";

import { classifyEquipment, type EquipmentKind } from "../kinds.ts";

/** Siempre en este orden: en la lista de capas, en la simbología y en los avisos. */
export const SERVICE_KINDS = [
  "water_cold",
  "water_hot",
  "drain",
  "gas",
  "power",
  "exhaust",
] as const satisfies readonly ServiceKind[];

export interface ServiceInfo {
  name: string;
  /** Para el papel: el PDF es en blanco y negro y el color no alcanza. */
  code: string;
  /** El mismo en el plano y en la maqueta. */
  color: string;
}

export const SERVICES: Readonly<Record<ServiceKind, ServiceInfo>> = {
  water_cold: { name: "agua fría", code: "AF", color: "#1f6fb2" },
  water_hot: { name: "agua caliente", code: "AC", color: "#b83227" },
  drain: { name: "desagüe", code: "D", color: "#7a5230" },
  gas: { name: "gas", code: "G", color: "#a67c00" },
  power: { name: "electricidad", code: "E", color: "#c2570c" },
  exhaust: { name: "extracción", code: "X", color: "#5b6472" },
};

type Group = readonly ServiceKind[];
const ENERGY: Group = ["gas", "power"];
const POWER: readonly Group[] = [["power"]];

/**
 * Lo que suele pedir cada tipo de equipo. Es un supuesto para no olvidar nada, no un dato técnico:
 * se muestra como supuesto hasta que alguien diga lo que dice la ficha. Un grupo con dos servicios
 * pide uno de ellos: una freidora puede ser a gas o eléctrica.
 */
const TYPICAL: Readonly<Partial<Record<EquipmentKind, readonly Group[]>>> = {
  range: [ENERGY],
  hood: [["exhaust"]],
  sink: [["water_cold"], ["water_hot"], ["drain"]],
  hand_sink: [["water_cold"], ["drain"]],
  refrigerator: POWER,
  freezer: POWER,
  refrigerated_counter: POWER,
  display_case: POWER,
  mixer: POWER,
  combi_oven: [["power"], ["water_cold"], ["drain"]],
  convection_oven: [ENERGY],
  fryer: [ENERGY],
  griddle: [ENERGY],
  grill: [ENERGY],
  salamander: [ENERGY],
  bain_marie: [ENERGY],
  dishwasher: [["water_cold", "water_hot"], ["drain"], ["power"]],
  ice_machine: [["water_cold"], ["drain"], ["power"]],
};

/** Algo que el equipo necesita. */
export interface Need {
  /** Con uno solo basta. Casi siempre es uno. */
  services: ServiceKind[];
  /** `sourced`: tiene fuente. `stated`: alguien lo dijo, sin fuente. `typical`: por el tipo de equipo. */
  basis: "sourced" | "stated" | "typical";
  value?: string;
  source?: string;
}

/** Sin fuente es provisional (regla del dominio: no se inventan datos técnicos). */
export const isProvisional = (need: Need): boolean => need.basis !== "sourced";

const order = (service: ServiceKind | undefined): number =>
  service === undefined ? 0 : SERVICE_KINDS.indexOf(service);

/** Todo lo que necesita un equipo: lo que se sabe y, donde nadie ha dicho nada, lo de siempre. */
export function needsOf(equipment: Pick<Equipment, "label" | "category" | "needs">): Need[] {
  const known = new Map((equipment.needs ?? []).map((need) => [need.service, need]));
  const stated = [...known.values()].filter((need) => need.needed).map(statedNeed);
  const typical = (TYPICAL[classifyEquipment(equipment)] ?? []).flatMap((group): Need[] => {
    if (group.some((service) => known.get(service)?.needed)) return [];
    const services = group.filter((service) => !known.has(service));
    return services.length === 0 ? [] : [{ services, basis: "typical" }];
  });
  return [...stated, ...typical].sort((a, b) => order(a.services[0]) - order(b.services[0]));
}

function statedNeed({ service, value, source }: EquipmentNeed): Need {
  return {
    services: [service],
    basis: source === undefined ? "stated" : "sourced",
    ...(value === undefined ? {} : { value }),
    ...(source === undefined ? {} : { source }),
  };
}

/** Lo que se dijo de un servicio, cambiado: el resto queda igual. */
export function withNeed(
  needs: readonly EquipmentNeed[] | undefined,
  next: EquipmentNeed,
): EquipmentNeed[] {
  return [...(needs ?? []).filter((need) => need.service !== next.service), next].sort(
    (a, b) => order(a.service) - order(b.service),
  );
}
