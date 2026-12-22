import { CHECKED, type Finding, type FindingLevel } from "./review";

const TITLES: Record<FindingLevel, string> = {
  fix: "No calza",
  look: "Conviene mirarlo",
  missing: "Falta un dato",
};
const DOTS: Record<FindingLevel, string> = {
  fix: "bg-redline",
  look: "bg-doubt",
  missing: "bg-line-strong",
};

/** Lo que encontró "Revíselo". Tocar uno marca las piezas en el plano. */
export function ReviewPanel({
  findings,
  picked,
  onPick,
}: {
  findings: readonly Finding[];
  picked: number | null;
  onPick: (index: number) => void;
}) {
  const levels = (["fix", "look", "missing"] as const).filter((level) =>
    findings.some((finding) => finding.level === level),
  );
  return (
    <div className="space-y-6 px-4 py-5 sm:px-5">
      {findings.length === 0 ? (
        <p className="text-lg font-semibold">No encontré nada que corregir.</p>
      ) : (
        <p className="text-lg">
          <span className="font-semibold">
            {findings.length === 1 ? "Encontré una cosa." : `Encontré ${findings.length} cosas.`}
          </span>{" "}
          Toque una para verla en el plano.
        </p>
      )}
      {levels.map((level) => (
        <section key={level} aria-label={TITLES[level]}>
          <h3 className="mb-2 font-semibold">{TITLES[level]}</h3>
          <ul className="border-line divide-line divide-y overflow-hidden rounded-xl border">
            {findings.map((finding, index) =>
              finding.level === level ? (
                <li key={index}>
                  <button
                    type="button"
                    aria-pressed={picked === index}
                    disabled={finding.ids.length === 0}
                    onClick={() => onPick(index)}
                    className={`flex min-h-14 w-full items-start gap-3 px-4 py-3 text-left leading-snug ${
                      picked === index ? "bg-paper-deep" : "enabled:hover:bg-paper"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 size-3 shrink-0 rounded-full ${DOTS[level]}`}
                    />
                    {finding.text}
                  </button>
                </li>
              ) : null,
            )}
          </ul>
        </section>
      ))}
      <section aria-label="Lo que revisé">
        <h3 className="mb-2 font-semibold">Lo que revisé</h3>
        <ul className="text-ink-soft space-y-1.5">
          {CHECKED.map((item) => (
            <li key={item} className="flex gap-2 leading-snug">
              {/* Un punto y no un visto: también se revisó lo que sí tenía un problema. */}
              <span
                aria-hidden="true"
                className="bg-ink-soft mt-2.5 size-1.5 shrink-0 rounded-full"
              />
              {item.charAt(0).toUpperCase() + item.slice(1)}.
            </li>
          ))}
        </ul>
        <p className="text-ink-soft mt-3">Son cuentas hechas con el plano, sin usar la IA.</p>
      </section>
    </div>
  );
}
