"use client";

import { type ComponentProps, lazy, Suspense, useState } from "react";

import type { ScenePlace } from "../plan/scene-pane";
import { Workspace } from "../plan/workspace";
import { SceneGuard } from "./scene-guard";

// Se pide recién al abrir la maqueta. Uno nuevo por intento: el que falló recuerda su falla.
const askScene = () =>
  lazy(() => import("./desk-scene").then((module) => ({ default: module.DeskScene })));

type Props = Omit<ComponentProps<typeof Workspace>, "scene"> & {
  /** De dónde sale three.js. null: la maqueta no está disponible y su botón queda apagado. */
  three: string | null;
};

/** La mesa de trabajo con la maqueta puesta en su lugar. */
export function PlanDesk({ three, ...props }: Props) {
  const [DeskScene, setDeskScene] = useState(askScene);
  return (
    <Workspace
      {...props}
      {...(three === null
        ? {}
        : {
            scene: (place: ScenePlace) => (
              <SceneGuard onRetry={() => setDeskScene(askScene)}>
                <Suspense fallback={<Raising />}>
                  <DeskScene place={place} three={three} />
                </Suspense>
              </SceneGuard>
            ),
          })}
    />
  );
}

const Raising = () => (
  <p className="text-ink-soft flex h-full items-center justify-center text-lg">
    Levantando el plano…
  </p>
);
