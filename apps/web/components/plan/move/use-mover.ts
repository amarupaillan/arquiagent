"use client";

import type { Command } from "@arquiagent/plan-contract";
import { type Doc, type Gap, gapsOf, type Hold, holdOf } from "@arquiagent/plan-core";
import { useCallback, useMemo, useRef, useState } from "react";

import type { Ran } from "../../../lib/plans/run-command";
import type { Point } from "../geometry";
import { carriedTo, mayTake } from "./hand";

/** Cómo va quedando mientras se arrastra. */
export interface Live {
  id: string;
  doc: Doc;
  hold: Hold;
  gaps: Gap[];
  /** Ahí no cabe: se sigue viendo el último lugar en que sí. */
  problem: string | null;
}

/** Una pieza en la mano. */
export interface InHand {
  hold: Hold;
  to: (by: Point) => Live;
  turn: (degrees: number) => Live;
  /** true: quedó propuesta. false: no cambió nada, o ahí no cabía. */
  drop: () => boolean;
  cancel: () => void;
}

/** Lo que la mesa les pasa al plano y a la maqueta para mover con la mano. */
export interface Mover {
  /** Lo elegido y desde dónde se toma. null: no hay nada que se pueda mover. */
  hold: Hold | null;
  gaps: readonly Gap[];
  magnet: boolean;
  can: (id: string, pointer: string) => boolean;
  /** `onEnd`: otro la soltó (Escape, o llegó otro plano): hay que dejar todo como estaba. */
  take: (id: string, onEnd: () => void) => InHand | null;
  /** Tocó una distancia: quiere escribirla. */
  onGap: (gap: Gap) => void;
}

interface Options {
  doc: Doc;
  selected: string | null;
  /** false: se está guardando, no hay permiso o se mira otra versión. */
  free: boolean;
  preview: (command: Command) => Ran;
  run: (command: Command) => boolean;
  onGap: Mover["onGap"];
}

const samePlace = (a: Hold, b: Hold): boolean =>
  Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) < 0.5 && a.rotation === b.rotation;

/** Arrastrar y girar con la mano. Solo al soltar se propone algo. */
export function useMover({ doc, selected, free, preview, run, onGap }: Options) {
  const [magnet, setMagnet] = useState(true);
  const [held, setHeld] = useState<string | null>(null);
  const active = useRef<{ end: () => void } | null>(null);

  const hold = useMemo(
    () => (selected === null || !free ? null : holdOf(doc, selected)),
    [doc, selected, free],
  );
  const gaps = useMemo(
    () => (hold === null || selected === null ? [] : gapsOf(doc, selected)),
    [doc, hold, selected],
  );

  const take: Mover["take"] = (id, onEnd) => {
    const from = free ? holdOf(doc, id) : null;
    if (!from) return null;
    active.current?.end();
    let good = doc;
    let last: Command | null = null;
    const see = (command: Command | null): Live => {
      const ran = command && preview(command);
      if (ran?.kind === "ops") good = ran.doc;
      const hold = (ran ? holdOf(good, id) : null) ?? from;
      // Apoyarla en el muro que ya tocaba no es haberla movido. Lo que no se puede se intenta igual al
      // soltar: ahí se dice por qué.
      const stays = ran?.kind === "ops" && command?.verb === "move_to" && samePlace(hold, from);
      last = stays ? null : command;
      return {
        id,
        doc: ran ? good : doc,
        hold,
        gaps: gapsOf(ran ? good : doc, id),
        problem: ran?.kind === "error" ? ran.message : null,
      };
    };
    const finish = (): void => {
      active.current = null;
      setHeld(null);
    };
    active.current = {
      end: () => {
        finish();
        onEnd();
      },
    };
    setHeld(id);
    return {
      hold: from,
      // Devuelta a donde se tomó, el imán no la mueve por su cuenta.
      to: (by) => see(Math.hypot(by.x, by.y) < 1 ? null : carriedTo(from, by, magnet)),
      turn: (by_deg) => see(by_deg === 0 ? null : { verb: "rotate", id, by_deg }),
      drop: () => {
        finish();
        return last !== null && run(last);
      },
      cancel: finish,
    };
  };

  const mover: Mover = {
    hold,
    gaps,
    magnet,
    can: (id, pointer) => free && mayTake(doc, id, { selected, pointer }),
    take,
    onGap,
  };
  return {
    mover,
    /** Pieza que va en la mano. */
    held,
    setMagnet,
    /** true: había una en la mano y volvió a su lugar. */
    letGo: useCallback((): boolean => {
      const had = active.current !== null;
      active.current?.end();
      return had;
    }, []),
  };
}
