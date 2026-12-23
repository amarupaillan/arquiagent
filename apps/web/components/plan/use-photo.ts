"use client";

import { useRef, useState } from "react";

import { PHOTO_FAILED, PhotoError, type PreparedPhoto, preparePhoto } from "./photo";

export interface PhotoField {
  photo: PreparedPhoto | null;
  /** Achicar una foto grande o abrir un PDF toma un momento: mientras tanto no se puede enviar. */
  preparing: boolean;
  problem: string | null;
  /** `page`: qué página de un PDF, desde 0. */
  choose: (file: File | undefined, page?: number) => Promise<void>;
  clear: () => void;
}

/** Foto elegida en un formulario. Si se elige otra antes de terminar, vale la última. */
export function usePhoto(): PhotoField {
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const turn = useRef(0);

  const choose = async (file: File | undefined, page = 0): Promise<void> => {
    if (!file) return;
    turn.current += 1;
    const mine = turn.current;
    setProblem(null);
    setPreparing(true);
    const prepared = await preparePhoto(file, page).catch((error: unknown) =>
      error instanceof PhotoError ? error : null,
    );
    if (mine !== turn.current) {
      if (prepared && !(prepared instanceof PhotoError)) URL.revokeObjectURL(prepared.url);
      return;
    }
    setPreparing(false);
    if (prepared && !(prepared instanceof PhotoError)) setPhoto(prepared);
    else setProblem(prepared?.message ?? PHOTO_FAILED);
  };

  const clear = (): void => {
    turn.current += 1;
    setPreparing(false);
    setPhoto(null);
  };

  return { photo, preparing, problem, choose, clear };
}
