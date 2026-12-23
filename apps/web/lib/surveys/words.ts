import {
  type EquipmentV2,
  givesScale,
  type InstallationV2,
  type MeasuredV2,
  type ScaleV2,
} from "@arquiagent/scan-contract";
import type { z } from "zod";

import { distanceText, metres } from "../../components/plan/format.ts";

export type Equipment = z.infer<typeof EquipmentV2>;
export type Installation = z.infer<typeof InstallationV2>;
export type Scale = z.infer<typeof ScaleV2>;

/** Con la escala provisional no hay plano: qué hacer para tenerlo. */
export const NEEDS_REAL_MEASURE =
  "Falta una medida real. Mida un muro o un mesón en Levanta y vuelva a enviar la pieza.";

const INSTALLATIONS = {
  agua_fria: "Agua fría",
  agua_caliente: "Agua caliente",
  gas: "Gas",
  desague: "Desagüe",
  enchufe: "Enchufe",
  tablero: "Tablero eléctrico",
  extraccion: "Extracción",
  otra: "Otra instalación",
} as const;

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "5,02 m" si alguien la midió; "≈ 5,02 m ± 3 cm" si la calculó la cámara. */
export function measureText(value: MeasuredV2 | null): string {
  if (!value) return "Sin medir";
  if (value.con) return `${metres(value.mm)} m`;
  if (!value.estimada) return `≈ ${metres(value.mm)} m`;
  // Con un error de centímetros, los milímetros serían inventados.
  const { error_mm: error } = value.estimada;
  const step = error < 10 ? 1 : 10;
  const size = metres(Math.round(value.mm / step) * step);
  return `≈ ${size} m ± ${distanceText(Math.max(1, error))}`;
}

/** Nombre con marca y modelo, igual que los productos de la librería. */
export const equipmentName = ({ nombre, marca, modelo }: Equipment): string =>
  [nombre, marca, modelo].filter(Boolean).join(" ").slice(0, 120).trim();

export const installationName = ({ tipo, muro }: Installation): string =>
  `${INSTALLATIONS[tipo]} en ${muro === undefined ? "el piso o el cielo" : `el muro ${muro + 1}`}`;

/** Qué referencia da el tamaño de la pieza. */
export function scaleText({ referencias }: Scale): string {
  const real = referencias.filter(({ tipo }) => givesScale(tipo));
  const typical = referencias.filter(({ tipo }) => tipo === "typical");
  const used = real.length > 0 ? real : typical;
  if (used.length === 0) return "Escala: sin referencia";
  const names = used.map(({ nombre, mm }) => `${nombre}, ${Math.round(mm)} mm`).join("; ");
  return `Escala: ${names}${real.length > 0 ? "" : " (tamaño típico)"}`;
}
