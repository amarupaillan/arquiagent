import Link from "next/link";

import { AuthCard } from "../../components/auth-card";
import { hasPasswordSetupSession } from "../../lib/auth/recovery";
import { createServerSupabase } from "../../lib/supabase/server";
import { SetPasswordForm } from "./set-password-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Nueva contraseña · ArquiAgent" };

export default async function ResetPage() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isSetupSession = user ? await hasPasswordSetupSession(supabase) : false;

  if (!user || !isSetupSession) {
    return (
      <AuthCard title="Enlace vencido" description="El enlace ya no es válido.">
        <p className="text-sm">
          Pida un enlace nuevo en{" "}
          <Link className="underline underline-offset-4" href="/recuperar">
            recuperar contraseña
          </Link>
          . Si era una invitación, pida otra a quien lo invitó.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Nueva contraseña" description="Mínimo 12 caracteres.">
      <SetPasswordForm />
    </AuthCard>
  );
}
