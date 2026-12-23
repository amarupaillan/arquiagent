"use client";

import { type ReactNode, useState } from "react";

import { readField } from "./measure-input";

/** Una medida en centímetros. Acepta también "1,20" y "1,20 m". */
export function NumberField({
  label,
  name = label,
  mm,
  assumed = false,
  zero = false,
  min = 0,
  max = Infinity,
  disabled,
  onChange,
}: {
  label: string;
  name?: string;
  /** null: nadie la ha dado todavía. */
  mm: number | null;
  assumed?: boolean;
  /** Puede quedar en cero: pegada. */
  zero?: boolean;
  min?: number;
  max?: number;
  disabled: boolean;
  onChange: (mm: number) => void;
}) {
  return (
    <Field
      label={label}
      name={name}
      unit="cm"
      value={mm === null ? "" : String(Math.round(mm) / 10).replace(".", ",")}
      assumed={assumed}
      disabled={disabled}
      onCommit={(text) => {
        const next = zero && /^0+([.,]0*)?$/.test(text.trim()) ? 0 : readField(text, mm);
        if (next === null || next < min || next > max) return false;
        if (mm === null || Math.abs(next - mm) >= 0.5) onChange(next);
        return true;
      }}
    />
  );
}

/** Casilla que se aplica con Enter o al salir. Escape la deja como estaba. */
export function Field({
  label,
  name = label,
  unit,
  value,
  assumed = false,
  disabled,
  onCommit,
  spoken = unit === "°" ? "grados" : "centímetros",
}: {
  label: string;
  name?: string;
  unit: string;
  value: string;
  assumed?: boolean;
  disabled: boolean;
  /** false: no se entendió. */
  onCommit: (text: string) => boolean;
  /** La unidad, como la lee en voz alta el iPad. */
  spoken?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const commit = (): void => {
    if (typed === null) return;
    const fine = typed.trim() === "" || typed.trim() === value || onCommit(typed);
    setWrong(!fine);
    if (fine) setTyped(null);
  };
  return (
    <label
      title={name}
      className={`flex min-h-10 pointer-coarse:min-h-12 items-center gap-1 rounded-lg border bg-white/85 pr-2 pl-2.5 has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:-outline-offset-1 ${
        wrong ? "border-redline outline-redline" : "border-ink/14 outline-ink"
      }`}
    >
      <span className="text-ink-soft min-w-0 shrink text-sm leading-tight">{label}</span>
      <input
        aria-label={spoken === "" ? name : `${name}, en ${spoken}`}
        aria-invalid={wrong}
        value={typed ?? value}
        placeholder="falta"
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        disabled={disabled}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setWrong(false);
          setTyped(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            setTyped(null);
            setWrong(false);
          }
        }}
        className={`min-w-9 flex-1 self-stretch bg-transparent text-right font-medium outline-none placeholder:font-normal ${
          assumed || value === "" ? "text-doubt placeholder:text-doubt" : ""
        }`}
      />
      <span className="text-ink-soft text-sm">{unit}</span>
    </label>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="border-ink/8 border-t py-2.5">
    <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>
    {children}
  </section>
);
