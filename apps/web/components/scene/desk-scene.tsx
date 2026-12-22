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
  wallSpaces,
} from "@arquiagent/scene-core";
import { useEffect, useImperativeHandle, useRef, useState } from "react";

import { saysUndo } from "../../lib/understand/quick";
import { describePiece } from "../plan/pieces";
import type { ScenePlace } from "../plan/scene-pane";
import { Button } from "../ui/button";
import { askedPiece } from "./about";
import { isLast, keyOf, savedScene, saveScene, type Step, takeBack } from "./finishes";
import { Maqueta, type MaquetaHandle } from "./maqueta";
import { readWarnings, type Warned } from "./warnings";

interface Note {
  text: string;
  options: Array<{ label: string; ops: readonly SceneOp[] }>;
  /** Acaba de poner una terminación: se puede deshacer aquí mismo. */
  finished?: boolean;
}

/** La maqueta dentro de la mesa: tocar, y poner terminaciones por voz o por escrito. */
export function DeskScene({ place, three }: { place: ScenePlace; three: string }) {
  const { planId, plan, proposal, selected, onPick } = place;
  const model = useRef<MaquetaHandle>(null);
  const [scene, setScene] = useState(() => savedScene(planId) ?? emptyScene(planId));
  const stored = useRef(true);
  const [hit, setHit] = useState<Hit | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [warnings, setWarnings] = useState<Warned[]>([]);
  const [warningsOpen, setWarningsOpen] = useState(false);
  /** Las terminaciones puestas en esta visita, para sacarlas de a una. */
  const [done, setDone] = useState<Step[]>([]);
  /** Lo que se toca es lo que se ve: con una propuesta, también lo azul. */
  const shown = proposal ?? plan;
  // El piso y el cielo no son piezas del plano, pero sí se les pone terminación.
  const surface = hit !== null && describePiece(shown, hit.entity_id) === null;
  const touched = hit !== null && (surface || hit.entity_id === selected) ? hit : null;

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
  const change = (ops: readonly SceneOp[], said: string): void => {
    const result = applySceneOps(latest(), ops);
    if (!result.ok) return setNote({ text: result.message, options: [] });
    setNote({ text: said, options: [], finished: true });
    setDone([...done, { inverse: result.inverse, plan, proposal }]);
    keep(result.scene);
  };
  const undoFinish = (): void => {
    const step = done.at(-1);
    if (!step) return;
    keep(takeBack(latest(), step));
    setDone(done.slice(0, -1));
    setNote(null);
  };
  const undo = (): boolean => {
    if (!isLast(done.at(-1), { plan, proposal })) return false;
    undoFinish();
    return true;
  };
  const read = (said: string): SceneAnswer | undefined => {
    const picked = pickedAt(shown, touched ?? undefined);
    const faces = wallSpaces(shown);
    const space = picked?.spaces[0] ?? spacesOf(shown)[0]?.id;
    return finishTalk(said, {
      plan: shown,
      scene,
      ...(picked ? { picked } : {}),
      ...(space ? { space } : {}),
      facesOf: (id) => [...faces].filter(([, seen]) => seen.includes(id)).map(([key]) => key),
    });
  };

  useImperativeHandle(place.handle, () => ({
    view: () => {
      const view = model.current?.view() ?? null;
      return view?.kind === "scene" && touched ? { ...view, hit: touched } : view;
    },
    undo,
    say: (said) => {
      if (saysUndo(said) && undo()) return true;
      const answer = read(said);
      if (!answer) {
        setNote(null);
        return false;
      }
      if (answer.kind === "ops") change(answer.ops, answer.said);
      else {
        const about = askedPiece(shown, answer);
        setNote({
          text: about === null ? answer.text : `${about}: ${answer.text}`,
          options: [...answer.options],
        });
      }
      return true;
    },
  }));

  return (
    <div className="absolute inset-0">
      <Maqueta
        ref={model}
        plan={plan}
        scene={scene}
        selectedId={selected ?? (surface ? hit.entity_id : null)}
        proposal={proposal}
        loadThree={() => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ three)}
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
        <Button type="button" variant="outline" onClick={() => model.current?.home()}>
          Ver entera
        </Button>
        <Button type="button" variant="outline" onClick={() => model.current?.enter()}>
          Entrar
        </Button>
        {warnings.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            aria-expanded={warningsOpen}
            onClick={() => setWarningsOpen(!warningsOpen)}
          >
            {warnings.length === 1 ? "1 aviso" : `${warnings.length} avisos`}
          </Button>
        ) : null}
      </div>
      {warningsOpen && warnings.length > 0 ? (
        <ul className="bg-sheet border-line-strong shadow-lift absolute top-18 left-3 z-10 max-h-[60%] w-[min(26rem,calc(100%-1.5rem))] overflow-y-auto rounded-xl border p-2">
          {warnings.map((warning) => {
            const id =
              warning.id !== null && describePiece(shown, warning.id) !== null ? warning.id : null;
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
      {note ? (
        <div
          role="status"
          className="bg-sheet border-line-strong shadow-lift absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border p-3"
        >
          <p className="min-w-40 flex-1 text-lg">{note.text}</p>
          {note.options.map((option) => (
            <Button
              key={option.label}
              type="button"
              variant="outline"
              onClick={() => change(option.ops, option.label)}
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
