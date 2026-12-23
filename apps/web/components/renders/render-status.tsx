"use client";

import { isActive, STATE_TEXT } from "../../lib/renders/types";
import { photoUrl } from "../scene/photos";
import { Button } from "../ui/button";
import type { Renders } from "./use-renders";

/** Cómo va el render, sin tapar lo que se está haciendo. */
export function RenderStatus({ planId, renders }: { planId: string; renders: Renders }) {
  const { job } = renders;
  if (!job || job.state === "cancelled") return null;
  const active = isActive(job);
  return (
    <div
      role="status"
      className="glass bg-white/94! flex max-w-full flex-wrap items-center gap-x-2 rounded-xl py-1 pr-1 pl-3.5"
    >
      {active ? (
        <span aria-hidden="true" className="bg-doubt size-2 animate-pulse rounded-full" />
      ) : null}
      <p className="text-lg">
        <span className="font-semibold">Render: </span>
        {job.state === "failed" ? (job.message ?? STATE_TEXT.failed) : STATE_TEXT[job.state]}
        {active ? <span className="text-ink-soft"> · puede seguir trabajando</span> : null}
      </p>
      {active ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => void renders.cancel(job.id)}>
          Cancelar
        </Button>
      ) : (
        <>
          {job.state === "ready" && job.photo ? (
            <Button asChild variant="outline" size="sm">
              <a href={photoUrl(planId, job.photo)} target="_blank" rel="noreferrer">
                Ver la foto
              </a>
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={renders.forget}>
            Cerrar
          </Button>
        </>
      )}
    </div>
  );
}
