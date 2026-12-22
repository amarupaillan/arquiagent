"use client";

import { useState, useTransition } from "react";

import { Button } from "../ui/button";

interface Props {
  surveyId: string;
  versionId: string;
  /** Si sale bien, lleva al plano nuevo. Si no, devuelve qué pasó. */
  bring: (surveyId: string, versionId: string) => Promise<string>;
  children: string;
}

/** Hace el plano con lo medido. Repetirlo no hace dos. */
export function BringButton({ surveyId, versionId, bring, children }: Props) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  return (
    <div className="space-y-2">
      <Button
        type="button"
        size="touch"
        disabled={busy}
        onClick={() =>
          startTransition(async () => {
            setProblem(null);
            try {
              setProblem((await bring(surveyId, versionId)) ?? null);
            } catch (error) {
              // Next avisa con un error que va a otra página: ese tiene que seguir su camino.
              if (error instanceof Error && "digest" in error) throw error;
              setProblem("No hay conexión con el computador. Vuelva a intentarlo.");
            }
          })
        }
      >
        {busy ? "Haciendo el plano…" : children}
      </Button>
      {problem ? (
        <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
