import Link from "next/link";

import { AppBar, HomeLink, SignOutButton } from "../app-bar";

/** Cabecera de las páginas fuera de la mesa de dibujo: marca, secciones y salir. */
export function PageHeader({ current }: { current: "planos" | "aprendido" | null }) {
  const link = (href: string, text: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-12 items-center rounded-lg px-3 text-base sm:px-4 sm:text-lg ${
        active
          ? "bg-paper-deep text-ink font-semibold"
          : "text-ink-soft hover:bg-paper hover:text-ink font-medium"
      }`}
    >
      {text}
    </Link>
  );
  return (
    <AppBar>
      <HomeLink />
      <nav aria-label="Principal" className="ml-1 flex gap-1 sm:ml-4">
        {link("/planos", "Mis planos", current === "planos")}
        {link("/aprendido", "Lo que aprendí", current === "aprendido")}
      </nav>
      <div className="ml-auto">
        <SignOutButton />
      </div>
    </AppBar>
  );
}
