import { useEffect, useRef } from "react";

import { CHECKED, CHECKED_RULES, type Finding, type FindingLevel, isMarked } from "./review";

const TITLES: Record<FindingLevel, string> = {
  fix: "No calza",
  look: "Conviene mirarlo",
  norm: "Normas y referencias",
  missing: "Falta un dato",
};
const DOTS: Record<FindingLevel, string> = {
  fix: "bg-redline",
  look: "bg-doubt",
  norm: "bg-doubt",
  missing: "bg-line-strong",
};

const ORIGIN = { norm: "Norma", reference: "Referencia" } as const;

/** Lo que encontró "Revíselo". Tocar uno marca las piezas en el plano. */
export function ReviewPanel({
  findings,
  picked,
  onPick,
  pending = false,
}: {
  /** Todavía se está revisando el plano como está ahora. */
  pending?: boolean;
  findings: readonly Finding[];
  picked: number | null;
  onPick: (index: number) => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  // Si se eligió desde una marca del plano, puede estar más abajo en la lista.
  useEffect(() => {
    if (picked !== null) current.current?.scrollIntoView({ block: "nearest" });
  }, [picked]);
  const levels = (["fix", "look", "norm", "missing"] as const).filter((level) =>
    findings.some((finding) => finding.level === level),
  );
  return (
    <div className="space-y-4 px-3.5 py-2">
      {findings.length === 0 && pending ? (
        <p className="text-lg font-semibold" role="status">
          Revisando…
        </p>
      ) : findings.length === 0 ? (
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
          {level === "norm" ? (
            <p className="text-ink-soft mb-2 leading-snug">
              Son avisos para revisar. No impiden seguir ni certifican el plano.
            </p>
          ) : null}
          <ul className="border-line divide-line divide-y overflow-hidden rounded-lg border bg-white/70">
            {findings.map((finding, index) =>
              finding.level === level ? (
                <li key={index}>
                  <button
                    type="button"
                    ref={picked === index ? current : undefined}
                    aria-pressed={picked === index}
                    disabled={finding.ids.length === 0}
                    onClick={() => onPick(index)}
                    className={`flex min-h-12 w-full items-start gap-2.5 px-3 py-2.5 text-left leading-snug ${
                      picked === index ? "bg-paper-deep" : "enabled:hover:bg-paper"
                    }`}
                  >
                    {isMarked(finding) ? (
                      <span
                        className={`mt-px flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-full px-1 text-sm font-semibold text-white tabular-nums ${DOTS[level]}`}
                      >
                        {index + 1}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 size-2 shrink-0 rounded-full ${DOTS[level]}`}
                      />
                    )}
                    <span className="min-w-0">
                      {finding.text}
                      {finding.source ? (
                        <span className="text-ink-soft mt-1 block text-sm">
                          <span className="font-semibold">{ORIGIN[finding.source.kind]}.</span>{" "}
                          {finding.source.text}
                        </span>
                      ) : null}
                    </span>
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
              <span aria-hidden="true" className="bg-ink-soft mt-2 size-1 shrink-0 rounded-full" />
              {item.charAt(0).toUpperCase() + item.slice(1)}.
            </li>
          ))}
        </ul>
        <h4 className="mt-4 mb-2 font-semibold">Con qué medidas</h4>
        <ul className="text-ink-soft space-y-2">
          {CHECKED_RULES.map(({ title, value, source }) => (
            <li key={title} className="leading-snug">
              {title}
              {value ? `: ${value}` : ""}.{" "}
              <span className="text-sm">
                <span className="font-semibold">{ORIGIN[source.kind]}.</span> {source.text}{" "}
                {source.url ? (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-ink underline underline-offset-2"
                  >
                    Ver la fuente
                  </a>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-ink-soft mt-3">Son cuentas hechas con el plano, sin usar la IA.</p>
      </section>
    </div>
  );
}
