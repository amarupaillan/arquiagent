import type { Comparison } from "../../lib/compare/comparison";
import { KINDS, LOOK } from "../../lib/compare/kinds";

const NAMES = {
  added: "Agregado",
  removed: "Quitado",
  moved: "Movido",
  changed: "Cambiado",
  material: "Otro material",
} as const;

/** Los cambios en palabras, con el mismo número que llevan en el plano y en la maqueta. */
export function ChangeList({
  comparison: { entries, headline, notes },
  picked,
  onPick,
}: {
  comparison: Comparison;
  picked: number | null;
  onPick: (n: number | null) => void;
}) {
  return (
    <section aria-label="Qué cambió" className="lamina bg-sheet shadow-card rounded-xl p-4">
      <h2 className="text-xl font-semibold">Qué cambió</h2>
      <p className="mt-0.5">{headline}</p>
      {KINDS.map((kind) => {
        const own = entries.filter((entry) => entry.kind === kind);
        if (own.length === 0) return null;
        return (
          <div key={kind} className="mt-3">
            <h3
              className="flex items-center gap-2 font-semibold"
              style={{ color: LOOK[kind].colour }}
            >
              <svg width="26" height="14" aria-hidden="true">
                <rect
                  x="1.5"
                  y="1.5"
                  width="23"
                  height="11"
                  fill={LOOK[kind].colour}
                  fillOpacity={0.2}
                  stroke={LOOK[kind].colour}
                  strokeWidth={2}
                  strokeDasharray={LOOK[kind].dash.map((step) => step * 2).join(" ") || undefined}
                />
              </svg>
              {NAMES[kind]}
            </h3>
            <ul className="mt-1">
              {own.map(({ n, text }) => (
                <li key={n}>
                  <button
                    type="button"
                    aria-pressed={picked === n}
                    onClick={() => onPick(picked === n ? null : n)}
                    className={`flex min-h-12 w-full items-start gap-2.5 rounded-lg px-1.5 py-2 text-left ${
                      picked === n ? "bg-paper-deep" : "hover:bg-paper"
                    }`}
                  >
                    <span
                      className="grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold text-on-ink"
                      style={{ background: LOOK[kind].colour }}
                    >
                      {n}
                    </span>
                    <span className="min-w-0 pt-0.5 break-words">{text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {notes.map((note) => (
        <p key={note} className="text-ink-soft mt-3">
          {note}
        </p>
      ))}
    </section>
  );
}
