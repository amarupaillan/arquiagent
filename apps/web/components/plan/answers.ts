import type { PlanDoc, View } from "@arquiagent/plan-contract";

import { asksWall } from "../../lib/understand/new-wall";
import { piecesOf } from "../../lib/understand/pieces";
import { quickCommand } from "../../lib/understand/quick";
import { ordersPiece } from "../../lib/understand/render-talk";

interface Asked {
  reply: {
    id: string;
    outcome: string;
    details: { questions: ReadonlyArray<unknown> };
  } | null;
}

/**
 * Propuesta que dejó una pregunta sin cerrar. Lo que se mande después la responde, salvo que sea un
 * pedido nuevo (`startsNew`). Un mensaje que falló no la cierra. null: no hay ninguna.
 */
export function openQuestion(messages: readonly Asked[]): string | null {
  const reply = messages.findLast((message) => message.reply !== null)?.reply;
  if (!reply || reply.outcome === "undone") return null;
  return reply.details.questions.length > 0 ? reply.id : null;
}

/** ¿Es la respuesta a la pregunta abierta? Tocó una opción, o escribió lo mismo que dice una. */
export function answersOpen(
  said: string,
  messages: ReadonlyArray<{
    reply: {
      id: string;
      outcome: string;
      details: { questions: ReadonlyArray<{ text: string; options: readonly string[] }> };
    } | null;
  }>,
): boolean {
  if (openQuestion(messages) === null) return false;
  const questions =
    messages.findLast((item) => item.reply !== null)?.reply?.details.questions ?? [];
  const bare = (text: string): string => text.trim().replace(/\.$/, "").toLowerCase();
  return (
    answersOnly(said, questions) !== null ||
    questions.some(({ options }) => options.some((option) => bare(option) === bare(said)))
  );
}

/**
 * ¿Es un pedido nuevo, aunque haya una pregunta abierta? Entonces da por buena la propuesta que está en
 * pantalla (D53); la respuesta a la pregunta, no. Casi todo croquis deja una abierta ("¿hacia dónde abre
 * la puerta?"), así que no basta con que la haya. Es nuevo si manda algo sobre una pieza que nombra, o
 * si con la pieza elegida ya es una orden completa. "Hacia afuera" o "córrela más" siguen respondiendo.
 */
export function startsNew(
  said: string,
  messages: Parameters<typeof answersOpen>[1],
  { doc, view, picked }: { doc: PlanDoc; view: View; picked: readonly string[] },
): boolean {
  if (openQuestion(messages) === null) return true;
  if (answersOpen(said, messages)) return false;
  if (asksWall(said) || ordersPiece(said)) return true;
  if (picked.length !== 1 || !ordersPiece(said, true)) return false;
  const selected = piecesOf(doc).filter((piece) => piece.id === picked[0]);
  return quickCommand(said, { selected, doc, view, awaiting: "question" }).kind === "command";
}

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
