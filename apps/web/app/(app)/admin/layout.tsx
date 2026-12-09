import type { ReactNode } from "react";

import { Button } from "../../../components/ui/button";
import { requireRole } from "../../../lib/auth/session";
import Link from "next/link";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireRole(["admin"]);
  return (
    <div className="grid gap-6">
      <nav className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/proyectos">Proyectos</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/usuarios">Usuarios</Link>
        </Button>
      </nav>
      {children}
    </div>
  );
}
