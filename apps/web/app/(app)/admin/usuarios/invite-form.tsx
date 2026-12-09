"use client";

import { useActionState } from "react";

import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import { Label } from "../../../../components/ui/label";
import { INVITE_ROLES, ROLE_LABELS } from "../../../../lib/projects/forms";
import { inviteMember, type UserActionResult } from "./actions";

export function InviteForm() {
  const [state, formAction, pending] = useActionState<UserActionResult, FormData>(
    inviteMember,
    undefined,
  );
  return (
    <form action={formAction} className="grid gap-4 sm:grid-cols-[1fr_200px_auto] sm:items-end">
      <div className="grid gap-2">
        <Label htmlFor="invite-email">Correo</Label>
        <Input id="invite-email" name="email" type="email" required />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="invite-role">Rol</Label>
        <select
          id="invite-role"
          name="role"
          defaultValue="architect"
          className="border-input bg-background h-10 rounded-md border px-3 text-sm"
        >
          {INVITE_ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Invitando…" : "Invitar"}
      </Button>
      {state?.error ? (
        <p role="alert" className="text-destructive text-sm sm:col-span-3">
          {state.error}
        </p>
      ) : null}
      {state?.message ? (
        <p role="status" className="text-sm sm:col-span-3">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
