import { APP_NAME } from "../lib/app-name";
import { HORIZONTAL, MARK, STACKED } from "./brand-paths";

const viewBox = ({ x, y, width, height }: typeof STACKED.box): string =>
  `${x} ${y} ${width} ${height}`;

function MarkShape() {
  return (
    <>
      <path d={MARK.lines} fill="none" stroke="currentColor" strokeWidth={MARK.stroke} />
      <path d={MARK.stub} fill="currentColor" />
    </>
  );
}

/** El isotipo: dos muros en isométrica. Toma el color del texto que lo rodea. */
export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox={viewBox(MARK.box)} aria-hidden="true" className={`shrink-0 ${className}`}>
      <MarkShape />
    </svg>
  );
}

/** El logo completo. `stacked`: en dos líneas, para el ingreso; si no, en una, para las cabeceras. */
export function Logo({
  stacked = false,
  className = "h-8",
}: {
  stacked?: boolean;
  className?: string;
}) {
  const { box, letters } = stacked ? STACKED : HORIZONTAL;
  return (
    <svg
      viewBox={viewBox(box)}
      role="img"
      aria-label={APP_NAME}
      className={`text-ink w-auto shrink-0 ${className}`}
    >
      <MarkShape />
      <g fill="currentColor" fillRule="evenodd">
        {letters.map(({ d, x, y }) => (
          <path key={`${x} ${y}`} d={d} transform={`translate(${x} ${y})`} />
        ))}
      </g>
    </svg>
  );
}
