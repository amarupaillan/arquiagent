"use client";

import { type ComponentProps, lazy, Suspense, useState } from "react";

import type { ScenePlace } from "../plan/scene-pane";
import { Workspace } from "../plan/workspace";
import { SceneGuard } from "./scene-guard";

// Se pide recién al abrir la maqueta. Uno nuevo por intento: el que falló recuerda su falla.
const askScene = () =>
  lazy(() => import("./desk-scene").then((module) => ({ default: module.DeskScene })));

/** La mesa de trabajo con la maqueta y el render puestos en su lugar. */
export function PlanDesk(props: Omit<ComponentProps<typeof Workspace>, "scene">) {
  const [DeskScene, setDeskScene] = useState(askScene);
  return (
    <Workspace
      {...props}
      scene={(place: ScenePlace) => (
        <SceneGuard onRetry={() => setDeskScene(askScene)}>
          <Suspense fallback={<Raising />}>
            <DeskScene place={place} />
          </Suspense>
        </SceneGuard>
      )}
    />
  );
}

const Raising = () => (
  <p className="text-ink-soft flex h-full items-center justify-center text-lg">
    Levantando el plano…
  </p>
);
