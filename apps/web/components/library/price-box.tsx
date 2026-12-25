import type { Quote } from "../../lib/library/quote";
import { estimateText, noPriceText, priceText } from "./say";

/** El precio aproximado, con la página de donde salió cada uno. */
export function PriceBox({ quote: { state, estimate } }: { quote: Quote }) {
  if (!estimate) return <p className="text-ink-soft">{noPriceText(state)}</p>;
  const { amount, range, note } = estimateText(estimate);
  return (
    <section
      aria-label="Precio aproximado"
      className="bg-sheet shadow-card space-y-2 rounded-xl p-3.5"
    >
      <div>
        <h3 className="text-[1.0625rem] font-semibold tabular-nums">{amount}</h3>
        {range ? <p className="tabular-nums">{range}</p> : null}
        <p className="text-ink-soft text-[0.8125rem]">{note}</p>
      </div>
      <ul className="divide-line divide-y">
        {estimate.offers.map(({ url, site, title, price }) => (
          <li key={url}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer noopener"
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 py-1.5"
            >
              <span className="min-w-0 break-words">
                <span className="underline underline-offset-4">{title}</span>{" "}
                <span className="text-ink-soft text-[0.8125rem]">{site}</span>
              </span>
              <span className="text-[0.8125rem] tabular-nums">{priceText(price)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
