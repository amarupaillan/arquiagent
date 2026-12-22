"use client";

import { useActionState } from "react";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import type { AuthFormState } from "../../lib/auth/sign-in";
import { setNewPassword } from "./actions";

export function SetPasswordForm() {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    setNewPassword,
    undefined,
  );

  return (
    <form action={formAction} className="grid gap-5">
      <div className="grid gap-2">
        <Label htmlFor="password">Nueva contraseña</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirmation">Repita la contraseña</Label>
        <Input
          id="confirmation"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
        />
      </div>
      {state?.error ? (
        <p role="alert" className="bg-redline-soft text-redline rounded-lg p-3 text-base">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
        {pending ? "Guardando…" : "Guardar contraseña"}
      </Button>
    </form>
  );
}
