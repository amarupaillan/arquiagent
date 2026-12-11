export const PHASE_LABELS: Record<string, string> = {
  plano: "Plano",
  levantamiento: "Levantamiento",
  maqueta: "Maqueta",
  render: "Render",
  entregado: "Entregado",
};

export function backgroundLabel(settings: { background?: { type: "image" | "pdf" } }): string {
  if (!settings.background) return "Sin fondo";
  return settings.background.type === "pdf" ? "Fondo PDF" : "Fondo de imagen";
}

export function calibrationLabel(settings: { calibration?: unknown }): string {
  return settings.calibration ? "Escala calibrada" : "Sin escala";
}
