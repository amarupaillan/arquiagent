import Link from "next/link";

import { AuthCard, TEXT_LINK } from "../../components/auth-card";
import { RecoveryForm } from "./recovery-form";

export const metadata = { title: "Recuperar contraseña · ArquiAgent" };

export default function RecoverPage() {
  return (
    <AuthCard title="Recuperar contraseña" description="Le enviamos un enlace a su correo.">
      <RecoveryForm />
      <p className="mt-3">
        <Link className={TEXT_LINK} href="/ingresar">
          Volver a ingresar
        </Link>
      </p>
    </AuthCard>
  );
}
