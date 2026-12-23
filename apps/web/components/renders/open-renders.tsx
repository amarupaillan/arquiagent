"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { isActive, type RenderJob, STATE_TEXT } from "../../lib/renders/types";

const EVERY_MS = 10_000;

/** Los renders en camino y los que no resultaron. Los listos ya son fotos. */
export function OpenRenders({
  renders,
}: {
  renders: ReadonlyArray<{ planId: string; name: string; job: RenderJob }>;
}) {
  const router = useRouter();
  const waiting = renders.some(({ job }) => isActive(job));
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") router.refresh();
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting, router]);
  return (
    <ul aria-label="Renders en camino" className="mb-4 space-y-2">
      {renders.map(({ planId, name, job }) => (
        <li key={job.id}>
          <Link
            href={`/planos/${planId}`}
            className="bg-sheet shadow-card hover:shadow-lift flex min-h-14 items-center gap-3 rounded-xl px-4 py-2"
          >
            <span
              aria-hidden="true"
              className={`size-2.5 shrink-0 rounded-full ${
                isActive(job) ? "bg-doubt animate-pulse" : "bg-redline"
              }`}
            />
            <span className="min-w-0 flex-1">
              <span className="font-medium">{name}</span>
              <span className="text-ink-soft block text-sm">
                {STATE_TEXT[job.state]} · versión {job.version}
                {job.message ? ` · ${job.message}` : ""}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
