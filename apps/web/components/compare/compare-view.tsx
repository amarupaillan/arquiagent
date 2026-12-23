"use client";

import type { Doc } from "@arquiagent/plan-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";

import { comparisonOf, NO_SCENES, type Scenes } from "../../lib/compare/comparison";
import type { PlanVersion } from "../../lib/plans/state";
import { ShareButton } from "../menu/share-button";
import { timeOf, titleOf } from "../plan/history";
import { BackIcon } from "../plan/icons";
import { savedHistory, sceneAt } from "../scene/finishes";
import { SceneGuard } from "../scene/scene-guard";
import { Button } from "../ui/button";
import { ChangeList } from "./change-list";
import { PlanPair } from "./plan-pair";
import { ScenePair, type ScenePairHandle } from "./scene-pair";

export interface ComparedSide {
  id: string;
  seq: number;
  doc: Doc;
}

interface Props {
  plan: { id: string; name: string };
  versions: readonly PlanVersion[];
  before: ComparedSide;
  after: ComparedSide;
  /** Bajar archivos es de quien dibuja. */
  canDownload: boolean;
}

const PICTURE_FIELDS = {
  before: "fotoAntes",
  after: "fotoDespues",
  both: "fotoEncimadas",
} as const;

/** Otra pestaña con la maqueta abierta también guarda terminaciones. */
const onStorage = (listen: () => void): (() => void) => {
  window.addEventListener("storage", listen);
  return () => window.removeEventListener("storage", listen);
};

/** Dos versiones de un plano: el dibujo, la maqueta y los cambios en palabras. */
export function CompareView({ plan, versions, before, after, canDownload }: Props) {
  const router = useRouter();
  const [loading, startLoading] = useTransition();
  const [over, setOver] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const scene = useRef<ScenePairHandle>(null);

  // Las terminaciones viven en este navegador: el servidor no las conoce.
  const history = useSyncExternalStore(
    onStorage,
    () => savedHistory(plan.id),
    () => null,
  );
  const scenes = useMemo<Scenes>(
    () => ({
      before: sceneAt(history, versions, before.seq),
      after: sceneAt(history, versions, after.seq),
    }),
    [history, versions, before.seq, after.seq],
  );
  const comparison = useMemo(
    () => comparisonOf(before.doc, after.doc, scenes),
    [before.doc, after.doc, scenes],
  );
  const sides = useMemo(
    () => ({
      before: { doc: before.doc, name: `Versión ${before.seq}` },
      after: { doc: after.doc, name: `Versión ${after.seq}` },
    }),
    [before, after],
  );

  const choose = (next: { before?: string; after?: string }): void => {
    setPicked(null);
    const query = new URLSearchParams({
      antes: next.before ?? before.id,
      despues: next.after ?? after.id,
    });
    startLoading(() => router.replace(`/planos/${plan.id}/comparar?${query}`, { scroll: false }));
  };
  const action = `/api/planos/${plan.id}/comparar`;
  /** Lo que el servidor no tiene: las terminaciones y cómo se ve la maqueta ahora. */
  const extras = (): Array<[string, string]> => [
    ["terminaciones", JSON.stringify(scenes)],
    ...(scene.current?.pictures() ?? []).map(({ of, jpeg }): [string, string] => [
      PICTURE_FIELDS[of],
      jpeg,
    ]),
  ];

  return (
    <div className="min-h-dvh pb-10">
      <header className="glass sticky top-0 z-20 flex min-h-15 flex-wrap items-center gap-x-3 gap-y-2 px-2 py-1.5 sm:px-3">
        <Link
          href={`/planos/${plan.id}`}
          className="text-ink-soft hover:bg-ink/6 hover:text-ink flex min-h-12 items-center gap-1 rounded-lg px-2 font-medium"
        >
          <BackIcon />
          Volver al plano
        </Link>
        <div className="min-w-40 flex-1">
          <h1 className="truncate leading-tight font-semibold">{plan.name}</h1>
          <p className="text-ink-soft text-sm leading-tight">Comparar versiones</p>
        </div>
        <div role="group" aria-label="Cómo se comparan" className="seg">
          <button type="button" aria-pressed={!over} onClick={() => setOver(false)}>
            Lado a lado
          </button>
          <button type="button" aria-pressed={over} onClick={() => setOver(true)}>
            Encimadas
          </button>
        </div>
        {canDownload ? (
          <div className="flex items-center gap-1.5">
            {/* Formulario normal, no fetch: así el iPad deja abrir el PDF en otra pestaña. */}
            <form
              method="post"
              action={action}
              target="_blank"
              encType="multipart/form-data"
              onSubmit={(event) => {
                const sent = event.currentTarget;
                sent.querySelectorAll("[data-extra]").forEach((field) => field.remove());
                for (const [name, value] of extras()) {
                  const field = document.createElement("input");
                  Object.assign(field, { type: "hidden", name, value });
                  field.dataset.extra = "";
                  sent.append(field);
                }
              }}
            >
              <input type="hidden" name="antes" value={before.id} />
              <input type="hidden" name="despues" value={after.id} />
              <Button type="submit" disabled={loading} title="Se abre en otra pestaña">
                Abrir PDF
              </Button>
            </form>
            <ShareButton
              key={`${before.id} ${after.id}`}
              href={action}
              label="Compartir el PDF de la comparación"
              type="application/pdf"
              request={() => {
                const body = new FormData();
                body.append("antes", before.id);
                body.append("despues", after.id);
                for (const [name, value] of extras()) body.append(name, value);
                return { method: "POST", body };
              }}
            />
          </div>
        ) : null}
      </header>

      <main className="mx-auto max-w-[1500px] p-3" aria-busy={loading}>
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <Chooser
            label="Antes"
            versions={versions}
            value={before.id}
            other={after.id}
            onChoose={(id) => choose({ before: id })}
          />
          <Chooser
            label="Después"
            versions={versions}
            value={after.id}
            other={before.id}
            onChoose={(id) => choose({ after: id })}
          />
        </div>
        <p role="status" className="sr-only">
          {loading ? "Cargando la versión" : comparison.headline}
        </p>
        <div
          className={`grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_21rem] ${loading ? "opacity-50" : ""}`}
        >
          <div className="min-w-0 space-y-3">
            <PlanPair
              {...sides}
              entries={comparison.entries}
              over={over}
              picked={picked}
              onPick={(n) => setPicked(n === picked ? null : n)}
            />
            <h2 className="px-1 pt-2 text-xl font-semibold">La maqueta</h2>
            <SceneGuard onRetry={() => setAttempt((n) => n + 1)}>
              <ScenePair
                key={`${before.id} ${after.id} ${attempt}`}
                ref={scene}
                {...sides}
                // Con las de una sola, el dibujo mostraría un cambio de material que no se sabe.
                scenes={scenes.before && scenes.after ? scenes : NO_SCENES}
                entries={comparison.entries}
                over={over}
              />
            </SceneGuard>
          </div>
          <div className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
            <ChangeList comparison={comparison} picked={picked} onPick={setPicked} />
          </div>
        </div>
      </main>
    </div>
  );
}

function Chooser({
  label,
  versions,
  value,
  other,
  onChoose,
}: {
  label: string;
  versions: readonly PlanVersion[];
  value: string;
  /** La que ya está puesta al otro lado: compararla consigo misma no dice nada. */
  other: string;
  onChoose: (id: string) => void;
}) {
  const seqOf = (id: string | null) => versions.find((version) => version.id === id)?.seq;
  return (
    <label className="glass flex items-center gap-3 rounded-xl px-3 py-1.5">
      <span className="w-16 shrink-0 font-semibold">{label}</span>
      <select
        value={value}
        onChange={(event) => onChoose(event.target.value)}
        // 16 px: con menos, el iPad acerca la pantalla al tocarlo.
        className="border-input bg-sheet min-h-12 min-w-0 flex-1 rounded-lg border px-2 text-[16px]"
      >
        {versions.map((version) => (
          <option key={version.id} value={version.id} disabled={version.id === other}>
            {[
              `Versión ${version.seq}`,
              version.current ? "ahora" : version.at ? timeOf(version.at) : "",
              titleOf(version, seqOf(version.copyOf)),
            ]
              .filter(Boolean)
              .join(" · ")}
          </option>
        ))}
      </select>
    </label>
  );
}
