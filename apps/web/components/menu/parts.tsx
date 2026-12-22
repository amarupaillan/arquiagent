import Link from "next/link";
import type { ReactNode } from "react";

import { MenuIcon, type MenuIconName } from "./icons";

/** Título de la página, con su acción a la derecha. */
export function PageHead({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-4.5 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-[min(12rem,100%)] flex-1">
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight">{title}</h1>
        {text ? <p className="text-ink-soft mt-0.5 text-[0.8125rem]">{text}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function LinkButton({
  href,
  icon,
  light = false,
  outline = false,
  children,
}: {
  href: string;
  icon?: MenuIconName;
  light?: boolean;
  /** Para volver, o para lo que no es lo principal de la página. */
  outline?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-medium whitespace-nowrap ${
        light
          ? "bg-white text-[#17181a] hover:bg-white/90"
          : outline
            ? "bg-sheet border-line hover:bg-paper-deep border"
            : "bg-ink hover:bg-ink/85 text-white"
      }`}
    >
      {icon ? <MenuIcon name={icon} /> : null}
      {children}
    </Link>
  );
}

export function Panel({
  title,
  action = null,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="bg-sheet shadow-card min-w-0 overflow-hidden rounded-xl">
      <div className="flex min-h-12 items-center justify-between gap-3 pr-1.5 pl-3.5">
        <h2 className="text-[0.9375rem] font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="hover:bg-ink/5 inline-flex min-h-11 items-center rounded-lg px-2.5 text-[0.8125rem] font-medium"
    >
      {children}
    </Link>
  );
}
