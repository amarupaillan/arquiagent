import Link from "next/link";

import type { Member } from "../lib/auth/session";
import { Logo } from "./brand";
import { Button } from "./ui/button";

export function AppHeader({ member }: { member: Member }) {
  const isAdmin = member.role === "admin";
  return (
    <header className="bg-chrome flex items-center justify-between gap-4 border-b px-4 py-3">
      <nav className="flex items-center gap-4 text-sm">
        <Link href="/proyectos" className="flex min-h-11 items-center">
          <Logo className="h-7" />
        </Link>
        <Link href="/proyectos" className="text-muted-foreground hover:text-foreground">
          Planos (operador)
        </Link>
        {isAdmin ? (
          <Link href="/admin/proyectos" className="text-muted-foreground hover:text-foreground">
            Administración
          </Link>
        ) : null}
      </nav>
      <form action="/auth/salir" method="post">
        <Button type="submit" variant="ghost" size="sm">
          Salir
        </Button>
      </form>
    </header>
  );
}
