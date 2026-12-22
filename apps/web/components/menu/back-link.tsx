import Link from "next/link";
import type { ReactNode } from "react";

import { MenuIcon } from "./icons";

/** Vuelve a la lista de la que se vino. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-ink-soft hover:bg-ink/5 hover:text-ink -ml-2.5 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 font-medium"
    >
      <MenuIcon name="chevron" className="size-4 rotate-180" />
      {children}
    </Link>
  );
}
