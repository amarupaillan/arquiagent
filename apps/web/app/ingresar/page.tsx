import Link from "next/link";

import { AuthCard, TEXT_LINK } from "../../components/auth-card";
import { HOME_PATH, loginNotice } from "../../lib/auth/access";
import { LoginForm } from "./login-form";

export const metadata = { title: "Ingresar · ArquiAgent" };

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next, error } = await searchParams;
  const notice = loginNotice(error);
  return (
    <AuthCard title="Ingresar" description="Entre con su correo y contraseña.">
      {notice ? (
        <p
          role="alert"
          data-testid="login-notice"
          className="bg-redline-soft text-redline mb-5 rounded-lg p-3 text-base"
        >
          {notice}
        </p>
      ) : null}
      <LoginForm next={next ?? HOME_PATH} />
      <p className="mt-3">
        <Link className={TEXT_LINK} href="/recuperar">
          Olvidé mi contraseña
        </Link>
      </p>
    </AuthCard>
  );
}
