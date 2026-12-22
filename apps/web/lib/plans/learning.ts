import "server-only";

import type { Correction } from "@arquiagent/plan-contract";

import { suggestLesson } from "../corrections/lesson";
import { corrections, type Settlement } from "../corrections/store";
import { readOps } from "./doc";
import { type ProposalRow, readDetails } from "./state";

/**
 * Cierra las anotaciones de las frases (ver `takeOrder`) con lo que la persona decidió. Aprender es
 * secundario: si algo falla se registra, y el plano sigue su camino.
 */
type Proposals = { proposals: readonly ProposalRow[] };

async function quietly<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    const name = error instanceof Error ? error.name : "desconocido";
    console.error(JSON.stringify({ event: "correction_not_settled", name }));
    return null;
  }
}

const correctionOf = (proposal: ProposalRow | undefined): string | undefined =>
  proposal && readDetails(proposal.details).correction_id;

const settle = async (
  orgId: string,
  id: string,
  end: (found: Correction) => Settlement | null,
): Promise<void> => {
  const found = (await corrections().list(orgId)).find((item) => item.id === id);
  const closed = found && end(found);
  if (closed) await corrections().settle(orgId, id, closed);
};

/** Aceptó: la frase estaba bien entendida, o la pregunta quedó contestada. */
export async function learnAccepted(
  orgId: string,
  plan: Proposals,
  accepted: ProposalRow,
  revisionId: string,
): Promise<void> {
  const commands = readDetails(accepted.details).order?.commands ?? [];
  const final: Settlement["final"] = {
    ...(commands.length === 1 ? { command: commands[0] } : {}),
    ops: readOps(accepted.ops) ?? [],
    revision_id: revisionId,
  };
  const own = correctionOf(accepted);
  if (own) {
    await quietly(() =>
      settle(orgId, own, ({ agent }) =>
        agent.ops.length > 0 ? { outcome: "accepted" } : { outcome: "answered", final },
      ),
    );
  }
  // Lo último que dijo que "no era eso" sobre esta misma versión: esto es lo que sí era.
  const before = plan.proposals.slice(0, plan.proposals.indexOf(accepted));
  const wrong = correctionOf(
    before.findLast((row) => row.status === "rejected" && row.revision_id === accepted.revision_id),
  );
  if (wrong) {
    await quietly(() =>
      settle(orgId, wrong, ({ outcome, final: known }) =>
        outcome === "corrected" && !known ? { outcome, final } : null,
      ),
    );
  }
}

export async function learnUndone(orgId: string, proposal: ProposalRow | undefined): Promise<void> {
  const id = correctionOf(proposal);
  if (id) await quietly(() => settle(orgId, id, () => ({ outcome: "undone" })));
}

/** "No era eso". `wrong`: qué estaba mal; sin dato, era otra cosa. */
export async function learnWrong(
  orgId: string,
  plan: Proposals,
  proposalId: string,
  wrong: Correction["wrong"],
): Promise<void> {
  const id = correctionOf(plan.proposals.find((row) => row.id === proposalId));
  if (!id) return;
  await quietly(() =>
    settle(orgId, id, () => ({ outcome: "corrected", ...(wrong ? { wrong } : {}) })),
  );
}

/** Algo que ya corrigió varias veces y convendría recordar. null: nada, o no se pudo leer. */
export const lessonFor = (orgId: string, known: readonly string[]): Promise<string | null> =>
  quietly(async () => suggestLesson(await corrections().list(orgId), known)?.text ?? null);
