import Link from "next/link";

import { AuthCard } from "../../components/auth-card";
import { loginNotice } from "../../lib/auth/access";
import { LoginForm } from "./login-form";

export const metadata = { title: "Ingresar · ArquiAgent" };

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next, error } = await searchParams;
  const notice = loginNotice(error);
  return (
    <AuthCard title="Ingresar" description="Entre con su correo y contraseña.">
      {notice ? (
        <p role="alert" data-testid="login-notice" className="text-destructive mb-4 text-sm">
          {notice}
        </p>
      ) : null}
      <LoginForm next={next ?? "/proyectos"} />
      <p className="text-muted-foreground mt-4 text-sm">
        <Link className="underline underline-offset-4" href="/recuperar">
          Olvidé mi contraseña
        </Link>
      </p>
    </AuthCard>
  );
}
