import type { Fate, Format } from "../lib/imports/formats";
import type { UploadGuide } from "../lib/uploads/guides";

/** La palabra va siempre: el color solo no basta. */
const FATES: Readonly<Record<Fate, readonly [string, string]>> = {
  best: ["Conviene", "bg-good-soft text-good"],
  ok: ["Sirve", "bg-ink/8 text-ink"],
  partly: ["En parte", "bg-doubt-soft text-doubt"],
  kept: ["Se guarda", "bg-doubt-soft text-doubt"],
  no: ["No lo leo", "bg-redline-soft text-redline"],
};

/**
 * Qué archivo va aquí: cuáles sirven y qué pasa con cada uno, cuánto pueden pesar y un ejemplo. Todo a la
 * vista; solo lo que no se puede leer queda plegado, para quien tenga uno de esos.
 */
export function UploadGuideView({ guide }: { guide: UploadGuide }) {
  const read = guide.formats.filter(({ fate }) => fate !== "no");
  const not = guide.formats.filter(({ fate }) => fate === "no");
  return (
    <section aria-label="Qué archivo subir" className="@container space-y-3">
      <Formats formats={read} />
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="font-semibold">Tamaño</dt>
        <dd>{guide.max}</dd>
        <dt className="font-semibold">Ejemplo</dt>
        <dd className="first-letter:uppercase">{guide.example}</dd>
      </dl>
      {not.length > 0 ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-4">
            ¿Tiene otro tipo de archivo? Qué hacer con él
          </summary>
          <Formats formats={not} />
        </details>
      ) : null}
    </section>
  );
}

function Formats({ formats }: { formats: readonly Format[] }) {
  return (
    <ul className="grid gap-x-6 @3xl:grid-cols-2">
      {formats.map(({ name, how, fate }) => {
        const [word, look] = FATES[fate];
        return (
          <li
            key={name}
            className="border-line grid grid-cols-[5.25rem_minmax(0,1fr)] items-baseline gap-x-3 border-t py-2"
          >
            <span className={`px-1.5 py-0.5 text-center text-sm font-semibold ${look}`}>
              {word}
            </span>
            <span>
              <span className="font-semibold">{name}.</span>{" "}
              <span className="text-ink-soft">{how}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
