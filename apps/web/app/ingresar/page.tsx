import Link from "next/link";

import { AuthCard } from "../../components/auth-card";
import { LoginForm } from "./login-form";

export const metadata = { title: "Ingresar · ArquiAgent" };

type Props = { searchParams: Promise<{ next?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next } = await searchParams;
  return (
    <AuthCard title="Ingresar" description="Entre con su correo y contraseña.">
      <LoginForm next={next ?? "/proyectos"} />
      <p className="text-muted-foreground mt-4 text-sm">
        <Link className="underline underline-offset-4" href="/recuperar">
          Olvidé mi contraseña
        </Link>
      </p>
    </AuthCard>
  );
}
