import Link from "next/link";

import { Button } from "../ui/button";

/** Cabecera de las páginas fuera de la mesa de dibujo. */
export function PageHeader({ current }: { current: "planos" | "aprendido" }) {
  const link = (href: string, text: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-12 items-center border-b-3 px-1 text-lg ${
        active ? "border-ink font-semibold" : "text-ink-soft border-transparent"
      }`}
    >
      {text}
    </Link>
  );
  return (
    <header className="border-line flex items-center justify-between gap-4 border-b px-4 lg:px-8">
      <nav aria-label="Principal" className="flex gap-6">
        {link("/planos", "Mis planos", current === "planos")}
        {link("/aprendido", "Lo que aprendí", current === "aprendido")}
      </nav>
      <form action="/auth/salir" method="post">
        <Button type="submit" variant="ghost" size="touch">
          Salir
        </Button>
      </form>
    </header>
  );
}
