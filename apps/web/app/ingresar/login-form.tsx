"use client";

import { useActionState } from "react";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { type AuthFormState, sendSignIn } from "../../lib/auth/sign-in";
import { signIn } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    (previous, form) => sendSignIn(signIn, previous, form),
    undefined,
  );

  return (
    <form action={formAction} className="grid gap-5">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-2">
        <Label htmlFor="email">Correo</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password">Contraseña</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {state?.error ? (
        <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3 text-base">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
        {pending ? "Ingresando…" : "Ingresar"}
      </Button>
    </form>
  );
}
