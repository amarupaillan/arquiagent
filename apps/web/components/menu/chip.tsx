import type { ReactNode } from "react";

const TONES = {
  plain: "bg-paper-deep text-ink-soft",
  doubt: "bg-doubt-soft text-doubt",
} as const;

/** Etiqueta corta de estado. El color nunca va solo: siempre lleva texto. */
export function Chip({
  tone = "plain",
  children,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
}) {
  return (
    <span className={`rounded-[5px] px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}
