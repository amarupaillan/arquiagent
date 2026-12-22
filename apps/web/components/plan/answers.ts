/**
 * Al tocar una opción, lo que se manda a la IA lleva la pregunta y la respuesta ("¿Hacia dónde?
 * A la derecha."), para que entienda el contexto. En la conversación basta con la respuesta: la
 * pregunta está justo arriba.
 */
export function answersOnly(said: string, asked: ReadonlyArray<{ text: string }>): string[] | null {
  if (asked.length === 0) return null;
  const lines = said.split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) return null;
  const answers = lines.map((line) => {
    const question = asked.find((item) => line.startsWith(`${item.text} `));
    return question ? line.slice(question.text.length + 1).trim() : null;
  });
  return answers.every((answer): answer is string => answer !== null && answer !== "")
    ? answers
    : null;
}
