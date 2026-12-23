import type { ComponentProps, ReactNode } from "react";

import { MenuIcon, type MenuIconName } from "../menu/icons";
import { type ReadDims, SIDES, type TypedDims } from "./dims";
import type { TagText, Tone } from "./say";

const LOOKS = {
  dark: "bg-ink text-white enabled:hover:bg-ink/85",
  light: "bg-sheet border border-line-strong/60 enabled:hover:bg-paper-deep",
  bare: "enabled:hover:bg-ink/5",
  red: "text-redline enabled:hover:bg-redline-soft",
} as const;
export const buttonLook = (look: keyof typeof LOOKS): string =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-medium disabled:opacity-45 ${LOOKS[look]}`;

export function ActButton({
  look = "light",
  icon,
  className = "",
  children,
  ...props
}: ComponentProps<"button"> & { look?: keyof typeof LOOKS; icon?: MenuIconName }) {
  return (
    <button type="button" {...props} className={`${buttonLook(look)} ${className}`}>
      {icon ? <MenuIcon name={icon} /> : null}
      {children}
    </button>
  );
}

const TONES: Record<Tone, string> = {
  plain: "bg-ink/6 text-ink-soft",
  good: "bg-[#e2f2e9] text-[#17613a]",
  doubt: "bg-doubt-soft text-doubt",
  bad: "bg-redline-soft text-redline",
  blue: "bg-pencil-soft text-pencil",
};

export function Tags({ tags, label }: { tags: readonly TagText[]; label?: string }) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {tags.map(({ tone, text, locked }) => (
        <li
          key={text}
          className={`inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}
        >
          {locked ? <MenuIcon name="lock" className="size-3" /> : null}
          {text}
        </li>
      ))}
    </ul>
  );
}

/** Aviso dentro de la página. `alert`: algo falló recién y hay que leerlo. */
export function Notice({
  tone = "plain",
  title,
  alert = false,
  children,
}: {
  tone?: Tone;
  title?: string;
  alert?: boolean;
  children?: ReactNode;
}) {
  return (
    <div role={alert ? "alert" : undefined} className={`rounded-xl px-3.5 py-3 ${TONES[tone]}`}>
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={tone === "plain" ? "" : "text-ink"}>{children}</div>
    </div>
  );
}

/** Las tres medidas en centímetros. */
export function DimsFields({
  typed,
  read,
  disabled = false,
  onChange,
}: {
  typed: TypedDims;
  read: ReadDims;
  disabled?: boolean;
  onChange: (typed: TypedDims) => void;
}) {
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {SIDES.map(([side, name]) => (
          <label key={side} className="block">
            <span className="text-ink-soft mb-1 block text-[0.8125rem]">{name} (cm)</span>
            <input
              value={typed[side]}
              inputMode="decimal"
              autoComplete="off"
              placeholder="falta"
              disabled={disabled}
              onChange={(event) => onChange({ ...typed, [side]: event.target.value })}
              className={`${FIELD} text-right tabular-nums`}
            />
          </label>
        ))}
      </div>
      {read.kind === "wrong" ? (
        <p role="status" className="text-redline mt-1.5 text-[0.8125rem]">
          {read.message}
        </p>
      ) : null}
    </div>
  );
}

/** Casilla de texto. En 16 px: con menos, el iPad agranda la página al tocarla. */
export const FIELD =
  "border-input bg-sheet text-ink placeholder:text-ink-soft/80 focus-visible:outline-ring min-h-11 w-full rounded-lg border px-3 text-base focus-visible:outline-3 focus-visible:outline-offset-1 disabled:opacity-60";
