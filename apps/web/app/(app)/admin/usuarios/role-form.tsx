"use client";

import { useActionState } from "react";

import { INVITE_ROLES, ROLE_LABELS, type InviteRole } from "../../../../lib/projects/forms";
import { changeMemberRole, type UserActionResult } from "./actions";

export function RoleForm({ userId, current }: { userId: string; current: InviteRole }) {
  const [state, formAction, pending] = useActionState<UserActionResult, FormData>(
    changeMemberRole,
    undefined,
  );
  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="userId" value={userId} />
      <select
        name="role"
        defaultValue={current}
        aria-label="Rol del miembro"
        disabled={pending}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="border-input bg-background h-9 rounded-md border px-2 text-sm"
      >
        {INVITE_ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
      {state?.error ? (
        <span role="alert" className="text-destructive text-xs">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
