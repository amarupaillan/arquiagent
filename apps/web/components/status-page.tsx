import type { ReactNode } from "react";

/** Mensaje centrado de una pantalla sin contenido: no existe, error, sin acceso. */
export function StatusMessage({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="bg-sheet shadow-card w-full max-w-lg rounded-xl border p-8 text-center sm:p-10">
        <svg
          viewBox="0 0 48 48"
          aria-hidden="true"
          className="mx-auto mb-5 size-12"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <rect x="6" y="6" width="36" height="36" rx="4" stroke="var(--line-strong)" />
          <path d="M16 32l16-16" stroke="var(--redline)" />
        </svg>
        <h1 className="font-plan text-3xl leading-tight font-medium">{title}</h1>
        {children ? <div className="text-ink-soft mt-3 text-lg">{children}</div> : null}
        <div className="mt-7 flex flex-wrap justify-center gap-3">{actions}</div>
      </div>
    </div>
  );
}
