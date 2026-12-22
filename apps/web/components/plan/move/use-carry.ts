"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Point } from "../geometry";
import type { InHand, Live, Mover } from "./use-mover";

/**
 * Lleva la pieza que va en la mano, a lo más un cálculo por cuadro. `show`: cómo va quedando; null,
 * todo como estaba. Al soltarla donde se puede, lo último mostrado se queda hasta que llega lo propuesto.
 */
export function useCarry(mover: Mover | null, show?: (live: Live | null) => void) {
  const [live, setLive] = useState<Live | null>(null);
  const hand = useRef<InHand | null>(null);
  const next = useRef<((hand: InHand) => Live) | null>(null);
  const frame = useRef(0);
  const latest = useRef({ mover, show });
  useLayoutEffect(() => {
    latest.current = { mover, show };
  }, [mover, show]);

  const work = useCallback((): void => {
    frame.current = 0;
    const move = next.current;
    next.current = null;
    if (!move || !hand.current) return;
    const now = move(hand.current);
    setLive(now);
    latest.current.show?.(now);
  }, []);
  const clear = useCallback((): void => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    next.current = null;
    hand.current = null;
    setLive(null);
  }, []);
  const back = useCallback((): void => {
    clear();
    latest.current.show?.(null);
  }, [clear]);

  const take = useCallback(
    (id: string): boolean => {
      hand.current = latest.current.mover?.take(id, back) ?? null;
      return hand.current !== null;
    },
    [back],
  );
  const later = useCallback(
    (move: (hand: InHand) => Live): void => {
      next.current = move;
      if (frame.current === 0) frame.current = requestAnimationFrame(work);
    },
    [work],
  );
  const drop = useCallback((): boolean => {
    // Lo último que hizo la mano pudo no alcanzar a calcularse.
    if (frame.current !== 0) {
      cancelAnimationFrame(frame.current);
      work();
    }
    const done = hand.current?.drop() ?? false;
    if (done) clear();
    else back();
    return done;
  }, [back, clear, work]);
  const cancel = useCallback((): void => {
    hand.current?.cancel();
    back();
  }, [back]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      hand.current?.cancel();
    },
    [],
  );

  return {
    live,
    holding: useCallback((): boolean => hand.current !== null, []),
    take,
    to: useCallback((by: Point) => later((held) => held.to(by)), [later]),
    turn: useCallback((degrees: number) => later((held) => held.turn(degrees)), [later]),
    drop,
    cancel,
  };
}
export type Carry = ReturnType<typeof useCarry>;
