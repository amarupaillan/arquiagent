"use client";

import type { Hit, PlanDoc } from "@arquiagent/plan-contract";
import { insidePolygon, sceneOf, spacesOf } from "@arquiagent/scene-core";
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import { lockedIn } from "../../lib/library/locked";
import { hiddenIds, layeredDoc, touchedIds } from "../plan/left-bar/layers";
import { describePiece } from "../plan/pieces";
import type { ScenePlace } from "../plan/scene-pane";
import { RenderStatus } from "../renders/render-status";
import { useRenders } from "../renders/use-renders";
import { Button } from "../ui/button";
import { forgetSaved, savedFinishes } from "./finishes";
import { Maqueta, type MaquetaHandle } from "./maqueta";
import { type RenderHandle, RenderView } from "./render-view";
import { useModels } from "./use-models";
import { readWarnings, type Warned } from "./warnings";

/**
 * La maqueta y el render dentro de la mesa. Los dos muestran el mismo plano, con las terminaciones que
 * ese plano tiene guardadas.
 */
export function DeskScene({ place }: { place: ScenePlace }) {
  const { planId, mode, plan, proposal, selected, onPick } = place;
  const model = useRef<MaquetaHandle>(null);
  const render = useRef<RenderHandle>(null);
  const [hit, setHit] = useState<Hit | null>(null);
  const [warnings, setWarnings] = useState<Warned[]>([]);
  const [warningsOpen, setWarningsOpen] = useState(false);
  /** Lo que se toca es lo que se ve: con una propuesta, también lo azul. */
  const shown = proposal ?? plan;
  const library = useModels(plan, proposal);
  const scene = useMemo(() => sceneOf(shown, planId), [shown, planId]);
  const goneKey = [
    ...hiddenIds(plan, place.hidden, [
      ...(selected === null ? [] : [selected]),
      ...place.marked,
      ...(proposal ? touchedIds(plan, proposal) : []),
    ]),
  ].join("|");
  const gone = useMemo(() => new Set(goneKey === "" ? [] : goneKey.split("|")), [goneKey]);
  const seenPlan = useMemo(() => layeredDoc(plan, gone), [plan, gone]);
  const seenProposal = useMemo(
    () => (proposal === null ? null : layeredDoc(proposal, gone)),
    [proposal, gone],
  );
  /** Las que este equipo guardó cuando todavía no iban en el plano. */
  const [left, setLeft] = useState(false);
  const saved = useMemo(() => (left ? [] : savedFinishes(planId, plan)), [left, planId, plan]);
  const older = saved.filter((op) => lockedIn(plan, [op], library.products) === null);
  const held = saved.length - older.length;
  // Se olvidan recién cuando ya están todas en el plano: si el cambio no se guarda, siguen acá.
  const brought = saved.length === 0;
  useEffect(() => {
    if (brought) forgetSaved(planId);
  }, [brought, planId]);
  const renders = useRenders(planId);
  const [ceiling, setCeiling] = useState(false);
  /** Dibujó una vuelta y adentro no había nada. */
  const [missed, setMissed] = useState(false);
  const offering = older.length > 0 && proposal === null && place.onBring !== undefined;
  // El piso y el cielo no son piezas del plano, pero sí se les pone terminación.
  const surface = hit !== null && describePiece(shown, hit.entity_id) === null;
  // El render no muestra lo que se tocó antes en la maqueta.
  const touched =
    mode === "maqueta" && hit !== null && (surface || hit.entity_id === selected) ? hit : null;

  useImperativeHandle(place.handle, () => ({
    view: () => {
      const view = (mode === "render" ? render : model).current?.view() ?? null;
      return view?.kind === "scene" && touched ? { ...view, hit: touched } : view;
    },
    pointAt: (x, y) => model.current?.pointAt(x, y) ?? null,
    products: () => library.products,
    reveal: () => model.current?.home(),
  }));

  return (
    <div className="absolute inset-0">
      {mode === "render" ? (
        <RenderView
          ref={render}
          planId={planId}
          plan={shown}
          scene={scene}
          library={library}
          renders={renders}
          onFix={place.onFix}
          revision={proposal === null ? place.revision : null}
          photoAsked={place.photoAsked}
          onPhotoAnswer={place.onPhotoAnswer}
        />
      ) : (
        <>
          <Maqueta
            ref={model}
            plan={seenPlan}
            gone={gone}
            models={library.models}
            selectedId={selected ?? (surface ? hit.entity_id : null)}
            marked={place.marked}
            drawing={place.drawing}
            onLasso={({ ids, hit: found }) => {
              setWarningsOpen(false);
              const pieces = ids.filter((id) => describePiece(shown, id) !== null);
              setHit(found ?? null);
              setMissed(ids.length === 0);
              if (ids.length > 0) place.onLasso(pieces);
            }}
            proposal={seenProposal}
            mover={place.mover}
            misfit={place.misfit}
            onWarnings={(found) => setWarnings(readWarnings(found))}
            onCeiling={setCeiling}
            onSelect={(id, found) => {
              setWarningsOpen(false);
              setMissed(false);
              setHit(found ?? null);
              // Una luz se cambia en su recinto.
              const lit = id === null ? null : spaceOfLight(shown, id);
              if (lit !== null) onPick(lit);
              else if (id === null || describePiece(shown, id) === null) onPick(null);
              else onPick(id, model.current?.boxOf(id));
            }}
          />
          <div className="absolute top-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-2">
            <Button
              type="button"
              variant="ghost"
              className="glass"
              onClick={() => model.current?.home()}
            >
              Ver entera
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="glass"
              onClick={() => model.current?.enter()}
            >
              Entrar
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="glass"
              aria-pressed={ceiling}
              onClick={() => model.current?.showCeiling(!ceiling)}
            >
              {ceiling ? "Ocultar techo" : "Mostrar techo"}
            </Button>
            <Button type="button" onClick={place.onRender}>
              Renderizar
            </Button>
            {warnings.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                className="glass"
                aria-expanded={warningsOpen}
                onClick={() => setWarningsOpen(!warningsOpen)}
              >
                {warnings.length === 1 ? "1 aviso" : `${warnings.length} avisos`}
              </Button>
            ) : null}
          </div>
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center *:pointer-events-auto">
            {missed ? (
              <p role="status" className="glass bg-white/94! rounded-xl px-3.5 py-2.5 text-lg">
                No quedó nada adentro. Rodee la pieza completa.
              </p>
            ) : offering ? null : (
              <RenderStatus planId={planId} renders={renders} />
            )}
          </div>
          {warningsOpen && warnings.length > 0 ? (
            <ul className="glass bg-white/94! absolute top-18 left-3 z-10 max-h-[60%] w-[min(26rem,calc(100%-1.5rem))] overflow-y-auto rounded-xl p-2">
              {warnings.map((warning) => {
                const id =
                  warning.id !== null && describePiece(shown, warning.id) !== null
                    ? warning.id
                    : null;
                return (
                  <li key={`${warning.id ?? ""} ${warning.text}`} className="p-2 text-lg">
                    <p>{warning.text}</p>
                    {id === null ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        className="px-0 underline underline-offset-4"
                        onClick={() => {
                          setWarningsOpen(false);
                          onPick(id, model.current?.boxOf(id));
                        }}
                      >
                        Ver cuál es
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      )}
      {offering ? (
        <div
          role="status"
          className="glass bg-white/94! absolute inset-x-3 bottom-3 z-30 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-xl p-2 pl-3.5"
        >
          <p className="min-w-40 flex-1 text-lg">
            Este equipo tiene {older.length === 1 ? "una terminación" : "terminaciones"} de antes
            que no {older.length === 1 ? "está" : "están"} en el plano.
            {held > 0 ? " Las de equipos de marca no se pasan: vienen bloqueados." : null}
          </p>
          <Button type="button" variant="outline" onClick={() => place.onBring?.(older)}>
            Pasarlas al plano
          </Button>
          <Button type="button" variant="ghost" onClick={() => setLeft(true)}>
            No las quiero
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** El recinto donde está esa luz del plano, si se puede elegir. null: no es una luz, o no se puede. */
function spaceOfLight(plan: PlanDoc, id: string): string | null {
  const light = Object.hasOwn(plan.lights ?? {}, id) ? plan.lights?.[id] : undefined;
  if (!light) return null;
  const space = spacesOf(plan).find((item) => insidePolygon(light.position, item.inside));
  return space && Object.hasOwn(plan.spaces, space.id) ? space.id : null;
}
