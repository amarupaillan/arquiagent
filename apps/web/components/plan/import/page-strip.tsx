"use client";

import { useEffect, useRef } from "react";

import type { Reading } from "../../../lib/imports/contract";

const THUMB_PX = 260;

/** Para elegir la página, con su miniatura si es un PDF. Las vacías no se ofrecen. */
export function PageStrip({
  file,
  pages,
  current,
  disabled,
  onPick,
}: {
  /** null: el navegador no sabe dibujarlo, y las páginas van solo con su número. */
  file: File | null;
  pages: Reading["pages"];
  current: number;
  disabled: boolean;
  onPick: (page: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const shown = pages.filter((page) => page.content !== "empty");
  const key = shown.map((page) => page.index).join();

  useEffect(() => {
    if (file === null) return;
    let live = true;
    // De a una y en orden: un juego de planos grande no puede trabar el iPad.
    const draw = async (): Promise<void> => {
      const { openPdf } = await import("../../../lib/pdf-background");
      const pdf = await openPdf(await file.arrayBuffer());
      try {
        for (const canvas of list.current?.querySelectorAll("canvas") ?? []) {
          if (!live) return;
          // Una página que no se puede dibujar queda con su número y se puede elegir igual.
          await pdf.draw(canvas, Number(canvas.dataset.page), THUMB_PX).catch(() => undefined);
        }
      } finally {
        pdf.close();
      }
    };
    draw().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [file, key]);

  return (
    <div>
      <p className="mb-2 text-base font-semibold">¿Qué página es el plano?</p>
      <div ref={list} role="group" aria-label="Páginas" className="flex gap-2 overflow-x-auto pb-2">
        {shown.map((page) => {
          const picked = page.index === current;
          return (
            <button
              key={page.index}
              type="button"
              aria-pressed={picked}
              disabled={disabled}
              onClick={() => {
                if (!picked) onPick(page.index);
              }}
              className={`bg-sheet flex min-w-28 shrink-0 flex-col items-center gap-1 rounded-lg border-2 p-2 disabled:opacity-60 ${
                picked ? "border-ink" : "border-line hover:border-line-strong"
              }`}
            >
              {file === null ? null : (
                <canvas
                  data-page={page.index}
                  aria-hidden="true"
                  width={THUMB_PX}
                  height={Math.max(1, Math.round((THUMB_PX * page.height) / (page.width || 1)))}
                  className="h-20 w-auto max-w-32 object-contain"
                />
              )}
              <span className="font-medium">Página {page.index + 1}</span>
              {page.content === "scan" ? (
                <span className="text-ink-soft">es una imagen</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
