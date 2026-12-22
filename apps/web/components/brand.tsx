import { APP_NAME } from "../lib/app-name";

/**
 * Marca de la app: una esquina de muro en tinta y un trazo de corrección en rojo. Va en la cabecera
 * de todas las pantallas y en las de ingreso.
 */
export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect width="32" height="32" rx="8" fill="var(--ink)" />
      <path
        d="M9.5 8.5v15h15"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="square"
      />
      <path d="M15 18.5l8.5-8.5" stroke="var(--redline)" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({
  className = "",
  textClassName = "",
}: {
  className?: string;
  textClassName?: string;
}) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <BrandMark />
      <span
        className={`font-plan text-ink text-[1.375rem] leading-none font-medium tracking-tight ${textClassName}`}
      >
        {APP_NAME}
      </span>
    </span>
  );
}
