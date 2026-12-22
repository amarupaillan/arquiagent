import { redirect } from "next/navigation";

import { AuthCard } from "../../components/auth-card";
import { Button } from "../../components/ui/button";
import { getAccess } from "../../lib/auth/session";
import { HOME_PATH } from "../../lib/auth/access";

export const dynamic = "force-dynamic";

export const metadata = { title: "Sin acceso · ArquiAgent" };

/** Sesión sin membresía: no hay nada que mostrar, pero sí se puede cerrar la sesión. */
export default async function NoAccessPage() {
  const { hasUser, member } = await getAccess();
  if (!hasUser) redirect("/ingresar");
  if (member) redirect(HOME_PATH);

  return (
    <AuthCard title="Sin acceso" description="Su cuenta no pertenece a ninguna organización.">
      <p className="mb-6 text-base">
        Pida a un administrador que lo invite. Después de la invitación, vuelva a ingresar.
      </p>
      <form action="/auth/salir" method="post">
        <Button type="submit" variant="outline" size="lg" className="w-full">
          Cerrar sesión
        </Button>
      </form>
    </AuthCard>
  );
}
