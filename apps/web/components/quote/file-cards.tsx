import { QUOTE_TYPES, type QuoteFormat } from "../../lib/quote/file";
import { ShareButton } from "../menu/share-button";
import { Button } from "../ui/button";

const FORMATS: ReadonlyArray<readonly [QuoteFormat, string]> = [
  ["pdf", "PDF"],
  ["xlsx", "Excel"],
];

/** Abrir, descargar o compartir en PDF y en Excel. */
export function FileCards({
  what,
  plan,
  hrefOf,
  stamp,
}: {
  /** Con su artículo: "la cotización". */
  what: string;
  plan: string;
  hrefOf: (format: QuoteFormat) => string;
  /** Lo que va adentro. Un archivo ya hecho se bota si cambió mientras esperaba el segundo toque. */
  stamp: string;
}) {
  return (
    <section aria-label="Archivos" className="grid gap-2 sm:grid-cols-2">
      {FORMATS.map(([format, title]) => {
        const verb = format === "pdf" ? "Abrir" : "Descargar";
        return (
          <div
            key={format}
            className="bg-sheet shadow-card grid grid-cols-[3rem_1fr_1fr] items-center gap-1.5 rounded-xl p-2.5"
          >
            <span className="pl-1 text-sm font-semibold">{title}</span>
            <Button asChild variant="outline" className="min-h-11 px-2 text-sm">
              <a
                href={hrefOf(format)}
                target={format === "pdf" ? "_blank" : undefined}
                aria-label={`${verb} ${what} en ${title}`}
              >
                {verb}
              </a>
            </Button>
            <ShareButton
              key={stamp}
              href={hrefOf(format)}
              label={`Compartir ${what} de ${plan} en ${title}`}
              type={QUOTE_TYPES[format]}
              fresh
            />
          </div>
        );
      })}
    </section>
  );
}
