"use client";

import type { Hit } from "@arquiagent/plan-contract";
import {
  applySceneOps,
  emptyScene,
  finishTalk,
  pickedAt,
  type SceneAnswer,
  type SceneDoc,
  type SceneOp,
  spacesOf,
  targetParts,
  wallSpaces,
} from "@arquiagent/scene-core";
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from "react";

import { saysUndo } from "../../lib/understand/quick";
import { talkFinish } from "../../lib/understand/solve/tiles";
import { hiddenIds, layeredDoc, touchedIds } from "../plan/left-bar/layers";
import { describePiece } from "../plan/pieces";
import type { ChosenFinish, ScenePlace } from "../plan/scene-pane";
import { Button } from "../ui/button";
import { askedPiece } from "./about";
import { isLast, keyOf, savedScene, saveScene, type Step, takeBack } from "./finishes";
import { Maqueta, type MaquetaHandle } from "./maqueta";
import { type RenderHandle, RenderView } from "./render-view";
import { useModels } from "./use-models";
import { readWarnings, type Warned } from "./warnings";

interface Note {
  text: string;
  options: Array<{ label: string; ops: readonly SceneOp[] }>;
  /** Acaba de poner una terminación: se puede deshacer aquí mismo. */
  finished?: boolean;
}

/** Ya elegida, sobra en qué se diferenciaba: "(mismo color, de 30 × 60)". */
const bare = (label: string): string => label.replace(/ \([^()]*\)$/, "");

/**
 * La maqueta y el render dentro de la mesa: tocar, y poner terminaciones por voz o por escrito. Los
 * dos muestran el mismo plano con las mismas terminaciones.
 */
export function DeskScene({ place }: { place: ScenePlace }) {
  const { planId, mode, plan, proposal, selected, onPick } = place;
  const model = useRef<MaquetaHandle>(null);
  const render = useRef<RenderHandle>(null);
  const [scene, setScene] = useState(() => savedScene(planId) ?? emptyScene(planId));
  const stored = useRef(true);
  const [hit, setHit] = useState<Hit | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [warnings, setWarnings] = useState<Warned[]>([]);
  const [warningsOpen, setWarningsOpen] = useState(false);
  /** Las terminaciones puestas en esta visita, para sacarlas de a una. */
  const [done, setDone] = useState<Step[]>([]);
  /** Lo último que se puso: de eso habla "que sea de 20x20". */
  const [last, setLast] = useState<{ ops: readonly SceneOp[]; said: string } | null>(null);
  /** Lo que se toca es lo que se ve: con una propuesta, también lo azul. */
  const shown = proposal ?? plan;
  const library = useModels(plan, proposal);
  const goneKey = [
    ...hiddenIds(plan, place.hidden, [
      ...(selected === null ? [] : [selected]),
      ...(proposal ? touchedIds(plan, proposal) : []),
    ]),
  ].join("|");
  const gone = useMemo(() => new Set(goneKey === "" ? [] : goneKey.split("|")), [goneKey]);
  const seenPlan = useMemo(() => layeredDoc(plan, gone), [plan, gone]);
  const seenProposal = useMemo(
    () => (proposal === null ? null : layeredDoc(proposal, gone)),
    [proposal, gone],
  );
  // El piso y el cielo no son piezas del plano, pero sí se les pone terminación.
  const surface = hit !== null && describePiece(shown, hit.entity_id) === null;
  // El render no muestra lo que se tocó antes en la maqueta.
  const touched =
    mode === "maqueta" && hit !== null && (surface || hit.entity_id === selected) ? hit : null;

  // Otra pestaña con el mismo plano también pone terminaciones.
  useEffect(() => {
    const follow = (event: StorageEvent): void => {
      if (event.key === keyOf(planId)) setScene(savedScene(planId) ?? emptyScene(planId));
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [planId]);

  const keep = (next: SceneDoc): void => {
    setScene(next);
    stored.current = saveScene(planId, next);
  };
  /** Con lo que puso otra pestaña. Si aquí no se puede guardar, vale lo que se ve. */
  const latest = (): SceneDoc => (stored.current ? savedScene(planId) : null) ?? scene;
  const change = (ops: readonly SceneOp[], said: string): { ok: boolean; said: string } => {
    const result = applySceneOps(latest(), ops);
    if (!result.ok) {
      setNote({ text: result.message, options: [] });
      return { ok: false, said: result.message };
    }
    setNote({ text: said, options: [], finished: true });
    setDone([...done, { inverse: result.inverse, plan, proposal }]);
    setLast({ ops, said });
    keep(result.scene);
    return { ok: true, said };
  };
  const undoFinish = (): void => {
    const step = done.at(-1);
    if (!step) return;
    keep(takeBack(latest(), step));
    setDone(done.slice(0, -1));
    setLast(null);
    setNote(null);
  };
  const undo = (): boolean => {
    if (!isLast(done.at(-1), { plan, proposal })) return false;
    undoFinish();
    return true;
  };
  const spaceNow = (): string | undefined =>
    pickedAt(shown, touched ?? undefined)?.spaces[0] ?? spacesOf(shown)[0]?.id;
  const read = (said: string): SceneAnswer | undefined => {
    const picked = pickedAt(shown, touched ?? undefined);
    const faces = wallSpaces(shown);
    const space = spaceNow();
    const talk = {
      plan: shown,
      scene,
      ...(picked ? { picked } : {}),
      ...(space ? { space } : {}),
      facesOf: (id: string) =>
        [...faces].filter(([, seen]) => seen.includes(id)).map(([key]) => key),
    };
    return talkFinish(said, {
      last: last?.ops ?? null,
      read: (phrase) => finishTalk(phrase, talk),
    });
  };
  /** Lo que contesta, si la frase era una terminación. */
  const attend = (said: string): string | null => {
    if (saysUndo(said) && undo()) return "Saqué esa terminación.";
    const answer = read(said);
    if (!answer) {
      setNote(null);
      return null;
    }
    if (answer.kind === "ops") return change(answer.ops, answer.said).said;
    const about = askedPiece(shown, answer);
    const text = about === null ? answer.text : `${about}: ${answer.text}`;
    setNote({ text, options: [...answer.options] });
    return text;
  };

  // Lo dijo en el plano: al abrir la maqueta ya queda puesto.
  const { toSay } = place;
  const arrive = useEffectEvent((what: string | ChosenFinish): void =>
    place.onSaid(typeof what === "string" ? attend(what) : change(what.ops, bare(what.said)).said),
  );
  useEffect(() => {
    if (toSay === null) return;
    const soon = setTimeout(() => arrive(toSay), 0);
    return () => clearTimeout(soon);
  }, [toSay]);

  useImperativeHandle(place.handle, () => ({
    view: () => {
      const view = (mode === "render" ? render : model).current?.view() ?? null;
      return view?.kind === "scene" && touched ? { ...view, hit: touched } : view;
    },
    undo,
    pointAt: (x, y) => model.current?.pointAt(x, y) ?? null,
    say: attend,
    put: change,
    yes: (sure) => {
      if (!note || note.options.length === 0) return null;
      const [only, another] = note.options;
      return another || !only || !sure
        ? "Toque una de las opciones, o dígame cuál prefiere."
        : change(only.ops, bare(only.label)).said;
    },
    context: () => {
      const target = last?.ops.map((op) => ("target" in op ? op.target : null)).at(-1);
      const piece = target ? targetParts(target).piece : null;
      return {
        finishes: latest().materials,
        space: spaceNow() ?? null,
        last: last && { said: last.said, piece },
      };
    },
    home: () => model.current?.home(),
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
            scene={scene}
            models={library.models}
            selectedId={selected ?? (surface ? hit.entity_id : null)}
            proposal={seenProposal}
            mover={place.mover}
            misfit={place.misfit}
            onWarnings={(found) => setWarnings(readWarnings(found))}
            onSelect={(id, found) => {
              setNote(null);
              setWarningsOpen(false);
              setHit(found ?? null);
              if (id === null || describePiece(shown, id) === null) onPick(null);
              else onPick(id, model.current?.boxOf(id));
            }}
          />
          <div className="absolute top-3 left-3 flex gap-2">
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
      {note ? (
        <div
          role="status"
          className="glass bg-white/94! absolute inset-x-3 bottom-3 z-30 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-xl p-2 pl-3.5"
        >
          <p className="min-w-40 flex-1 text-lg">{note.text}</p>
          {note.options.map((option) => (
            <Button
              key={option.label}
              type="button"
              variant="outline"
              onClick={() => change(option.ops, bare(option.label))}
            >
              {option.label}
            </Button>
          ))}
          {note.finished && done.length > 0 ? (
            <Button type="button" variant="outline" onClick={undoFinish}>
              Deshacer terminación
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={() => setNote(null)}>
            Cerrar
          </Button>
        </div>
      ) : null}
    </div>
  );
}
