"use client";

import { useActionState } from "react";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import type { AuthFormState } from "../../lib/auth/sign-in";
import { requestPasswordReset } from "./actions";

export function RecoveryForm() {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    requestPasswordReset,
    undefined,
  );

  return (
    <form action={formAction} className="grid gap-5">
      <div className="grid gap-2">
        <Label htmlFor="email">Correo</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      {state?.error ? (
        <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3 text-base">
          {state.error}
        </p>
      ) : null}
      {state?.message ? (
        <p role="status" className="bg-paper-deep rounded-lg p-3 text-base">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
        {pending ? "Enviando…" : "Enviar enlace"}
      </Button>
    </form>
  );
}
