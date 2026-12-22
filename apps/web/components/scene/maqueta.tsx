"use client";

import type { Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import { emptyScene, type Phase, type SceneDoc } from "@arquiagent/scene-core";
import { createViewer, type Viewer } from "@arquiagent/scene-view";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";

/** Lo que la pantalla le puede pedir a la maqueta. */
export interface MaquetaHandle {
  /** Desde dónde está mirando la persona, para resolver "a la derecha". */
  view: () => View | null;
  home: () => void;
  enter: (spaceId?: string) => void;
}

interface Props {
  plan: PlanDoc;
  scene?: SceneDoc | undefined;
  phase?: Phase | undefined;
  selectedId: string | null;
  onSelect: (id: string | null, hit?: Hit) => void;
  /** El plano como quedaría. Se ve en azul, encima, hasta que se acepta. */
  proposal?: PlanDoc | null | undefined;
  /**
   * three.js todavía no es dependencia de la app: lo entrega quien monta la maqueta. Cuando se
   * apruebe, queda `() => import("three")`.
   */
  loadThree: () => Promise<unknown>;
  ref?: Ref<MaquetaHandle>;
}

const NO_FINISHES = emptyScene("plan");

/** El plano, levantado. Se crea una vez y después solo recibe cambios. */
export function Maqueta({
  plan,
  scene = NO_FINISHES,
  phase = "design",
  selectedId,
  onSelect,
  proposal,
  loadThree,
  ref,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [failed, setFailed] = useState(false);
  const select = useRef(onSelect);
  const load = useRef(loadThree);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const container = frame.current;
    if (!container) return;
    let made: Viewer | null = null;
    let gone = false;
    load
      .current()
      .then((three) => {
        if (gone) return;
        made = createViewer({
          three,
          container,
          onPick: (hit) => select.current(hit?.entity_id ?? null, hit),
        });
        setViewer(made);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      made?.dispose();
      setViewer(null);
    };
  }, []);

  useEffect(() => {
    viewer?.show(plan, scene, { phase });
  }, [viewer, plan, scene, phase]);
  // Después de `show`, que borra la propuesta anterior.
  useEffect(() => {
    viewer?.propose(proposal ?? undefined);
  }, [viewer, proposal, plan, scene, phase]);
  useEffect(() => {
    viewer?.select(selectedId ?? undefined);
  }, [viewer, selectedId]);

  useImperativeHandle(
    ref,
    () => ({
      view: () => viewer?.view() ?? null,
      home: () => viewer?.home(),
      enter: (spaceId) => viewer?.enter(spaceId),
    }),
    [viewer],
  );

  return (
    <div className="relative h-full min-h-0 w-full">
      <div ref={frame} className="absolute inset-0" role="img" aria-label="Maqueta 3D del plano" />
      {failed ? (
        <p role="alert" className="absolute inset-x-4 top-4 text-center">
          Este equipo no pudo abrir la maqueta. El plano sigue funcionando igual.
        </p>
      ) : null}
    </div>
  );
}
