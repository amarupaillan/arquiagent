"use client";

import type { Doc } from "@arquiagent/plan-core";
import type { SceneDoc } from "@arquiagent/scene-core";
import { lazy, type ReactNode, Suspense, useState } from "react";

import { SceneGuard } from "../scene/scene-guard";
import { useModels } from "../scene/use-models";

// Se pide recién al abrir la maqueta. Uno nuevo por intento: el que falló recuerda su falla.
const askModel = () =>
  lazy(() => import("../scene/maqueta").then((module) => ({ default: module.Maqueta })));

const SIDES = ["Foto", "Plano", "Maqueta"] as const;
type Side = (typeof SIDES)[number];

interface Props {
  photo: ReactNode;
  /** null, en los dos: esta versión de la app no entiende lo guardado. */
  drawing: ReactNode | null;
  model: { plan: Doc; scene: SceneDoc } | null;
}

/** La foto, y el plano y la maqueta de los que salió, tal como estaban ese día. */
export function PhotoSides({ photo, drawing, model }: Props) {
  const [side, setSide] = useState<Side>("Foto");
  return (
    <div className="bg-sheet shadow-card overflow-hidden rounded-xl">
      <div role="group" aria-label="Qué mirar" className="border-line/70 flex gap-1 border-b p-1.5">
        {SIDES.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={side === name}
            onClick={() => setSide(name)}
            className={`min-h-11 rounded-lg px-4 font-medium ${
              side === name ? "bg-ink text-on-ink" : "text-ink-soft hover:bg-ink/5 hover:text-ink"
            }`}
          >
            {name}
          </button>
        ))}
      </div>
      {side === "Foto" ? (
        photo
      ) : side === "Plano" && drawing !== null ? (
        <div className="lamina bg-sheet p-4">{drawing}</div>
      ) : side === "Maqueta" && model !== null ? (
        <Model {...model} />
      ) : (
        <p className="p-6">
          Está guardado con la foto, pero esta versión de la app no lo entiende.
        </p>
      )}
    </div>
  );
}

function Model({ plan, scene }: { plan: Doc; scene: SceneDoc }) {
  const [Maqueta, setMaqueta] = useState(askModel);
  const [selected, setSelected] = useState<string | null>(null);
  const { models } = useModels(plan, null);
  return (
    <div className="relative h-[min(70dvh,40rem)]">
      <SceneGuard onRetry={() => setMaqueta(askModel)}>
        <Suspense
          fallback={
            <p className="text-ink-soft flex h-full items-center justify-center text-lg">
              Levantando la maqueta…
            </p>
          }
        >
          <Maqueta
            plan={plan}
            scene={scene}
            models={models}
            selectedId={selected}
            onSelect={setSelected}
          />
        </Suspense>
      </SceneGuard>
    </div>
  );
}
