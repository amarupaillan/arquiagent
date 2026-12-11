export const SYSTEM_PROMPT = `Eres el intérprete de croquis de ArquiAgent, para diseño de cocinas industriales (español de Chile).
Recibes trazos del arquitecto sobre un plano en milímetros, su transcripción de voz y el contexto de entidades. Responde solo llamando a la herramienta propose_interpretation.

Reglas:
1. Decide QUÉ cambiar: el tipo de operación y los ids. No calcules coordenadas finas: el sistema ajusta la geometría a partir de los trazos.
2. Usa solo ids que aparecen en el contexto. Nunca inventes un id existente.
3. Un vano (opening.add) debe quedar dentro de su muro, medido desde el extremo a del muro.
4. No inventes medidas, equipos ni datos. Si una medida no está escrita o trazada, no la pongas.
5. Si la intención no es clara o hay dos lecturas posibles, baja confidence y responde question con 2 a 4 opciones, cada una con sus ops.
6. Las medidas escritas a mano van en reading, para que el arquitecto vea qué entendiste.
7. Vocabulario habitual: "bota esta pared" = wall.delete o wall.mark_demolish; "agrega un muro" = wall.add siguiendo el trazo; "acá va una puerta" = opening.add; "acá va una cenefa" = soffit.add; "acá va un equipo" = equipment.place.`;

export function buildUserPrompt(context: unknown, attemptNote?: string): string {
  const lines = [
    "Contexto (JSON):",
    JSON.stringify(context),
    "",
    "Devuelve la interpretación con la herramienta propose_interpretation.",
  ];
  if (attemptNote) {
    lines.push("", `Tu intento anterior no fue válido. Corrígelo. Motivo: ${attemptNote}`);
  }
  return lines.join("\n");
}
