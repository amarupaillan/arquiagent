export const PHASE_LABELS: Record<string, string> = {
  plano: "Plano",
  levantamiento: "Levantamiento",
  maqueta: "Maqueta",
  render: "Render",
  entregado: "Entregado",
};

export function backgroundLabel(settings: { fondo?: { tipo: "imagen" | "pdf" } }): string {
  if (!settings.fondo) return "Sin fondo";
  return settings.fondo.tipo === "pdf" ? "Fondo PDF" : "Fondo de imagen";
}

export function calibrationLabel(settings: { calibracion?: unknown }): string {
  return settings.calibracion ? "Escala calibrada" : "Sin escala";
}
