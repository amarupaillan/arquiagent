"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";

import type { ScenePlace } from "../plan/scene-pane";
import { Workspace } from "../plan/workspace";

// El visor usa la pantalla del equipo: no se arma en el servidor.
const DeskScene = dynamic(() => import("./desk-scene").then((module) => module.DeskScene), {
  ssr: false,
  loading: () => (
    <p className="text-ink-soft flex h-full items-center justify-center text-lg">
      Levantando el plano…
    </p>
  ),
});

type Props = Omit<ComponentProps<typeof Workspace>, "scene"> & {
  /** De dónde sale three.js. null: la maqueta no está disponible y su botón queda apagado. */
  three: string | null;
};

/** La mesa de trabajo con la maqueta puesta en su lugar. */
export function PlanDesk({ three, ...props }: Props) {
  return (
    <Workspace
      {...props}
      {...(three === null
        ? {}
        : { scene: (place: ScenePlace) => <DeskScene place={place} three={three} /> })}
    />
  );
}
