"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

import type { Folder } from "../../lib/folders/types";
import { MenuIcon } from "../menu/icons";
import { ask } from "../plan/request";
import { Button } from "../ui/button";

export type FolderName = Pick<Folder, "id" | "name">;

const move = async (planId: string, folderId: string | null): Promise<string | null> => {
  const reply = await ask(`/api/planos/${planId}/carpeta`, {
    method: "PUT",
    body: JSON.stringify({ folderId }),
  });
  return reply.ok ? null : reply.message;
};

/** Mete un plano en un proyecto, lo cambia de proyecto o lo deja suelto. */
export function MovePlan({
  plan,
  at,
  folders,
  className,
}: {
  plan: { id: string; name: string };
  /** En qué proyecto está. null: suelto. */
  at: string | null;
  folders: readonly FolderName[];
  className: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const places: ReadonlyArray<{ id: string | null; name: string }> = [
    ...folders,
    { id: null, name: "Plano suelto, sin proyecto" },
  ];
  const go = async (to: string | null): Promise<void> => {
    setBusy(true);
    setProblem(
      await move(plan.id, to).then((said) => {
        if (said === null) {
          dialog.current?.close();
          router.refresh();
        }
        return said;
      }),
    );
    setBusy(false);
  };
  return (
    <>
      <button
        type="button"
        aria-label={`Mover de proyecto: ${plan.name}`}
        title="Mover de proyecto"
        aria-haspopup="dialog"
        className={className}
        onClick={() => {
          setProblem(null);
          dialog.current?.showModal();
        }}
      >
        <MenuIcon name="folder" />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={id}
        className="bg-sheet text-ink shadow-lift m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl p-5 backdrop:bg-black/40"
      >
        <h2 id={id} className="text-lg font-semibold break-words">
          ¿Dónde va «{plan.name}»?
        </h2>
        <ul className="mt-3 space-y-2">
          {places.map((place) => (
            <li key={place.id ?? "loose"}>
              <button
                type="button"
                disabled={busy || place.id === at}
                onClick={() => void go(place.id)}
                className="border-line-strong enabled:hover:bg-ink/5 flex min-h-12 w-full items-center justify-between gap-3 border px-3 py-2 text-left font-medium disabled:cursor-default"
              >
                <span className="min-w-0 break-words">{place.name}</span>
                {place.id === at ? (
                  <span className="text-ink-soft shrink-0 text-sm">Está aquí</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        {problem ? (
          <p role="alert" className="text-redline mt-3">
            {problem}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end">
          <Button
            type="button"
            variant="outline"
            className="text-sm"
            onClick={() => dialog.current?.close()}
          >
            Cancelar
          </Button>
        </div>
      </dialog>
    </>
  );
}

/** Trae al proyecto un plano suelto que ya existe. */
export function BringPlan({
  folderId,
  loose,
}: {
  folderId: string;
  loose: ReadonlyArray<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const id = useId();
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (loose.length === 0) return null;
  const bring = async (): Promise<void> => {
    setBusy(true);
    const said = await move(chosen, folderId);
    setProblem(said);
    setBusy(false);
    if (said !== null) return;
    setChosen("");
    router.refresh();
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block font-medium">
        Traer un plano suelto a este proyecto
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          id={id}
          value={chosen}
          disabled={busy}
          onChange={(event) => setChosen(event.target.value)}
          className="border-input bg-sheet text-ink focus-visible:outline-ring min-h-12 min-w-52 flex-1 rounded-lg border px-3 text-base focus-visible:outline-3 focus-visible:outline-offset-1"
        >
          <option value="">Elegir un plano…</option>
          {loose.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          disabled={busy || chosen === ""}
          onClick={() => void bring()}
        >
          Traer
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="text-redline">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
