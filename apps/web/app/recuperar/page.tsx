import Link from "next/link";

import { AuthCard } from "../../components/auth-card";
import { RecoveryForm } from "./recovery-form";

export const metadata = { title: "Recuperar contraseña · ArquiAgent" };

export default function RecoverPage() {
  return (
    <AuthCard title="Recuperar contraseña" description="Le enviamos un enlace a su correo.">
      <RecoveryForm />
      <p className="text-muted-foreground mt-4 text-sm">
        <Link className="underline underline-offset-4" href="/ingresar">
          Volver a ingresar
        </Link>
      </p>
    </AuthCard>
  );
}
