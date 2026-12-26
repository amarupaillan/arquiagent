"use client";

import { useRouter } from "next/navigation";

import { ActionButton, ConfirmButton } from "../menu/action-buttons";
import { ask } from "../plan/request";

const setTrashed = async (id: string, trashed: boolean): Promise<string | null> => {
  const reply = await ask(`/api/carpetas/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ trashed }),
  });
  return reply.ok ? null : reply.message;
};

export function TrashFolder({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmButton
      action={async () => {
        const problem = await setTrashed(id, true);
        if (problem === null) {
          router.push("/planos");
          router.refresh();
        }
        return problem;
      }}
      label={`Mandar a la papelera: ${name}`}
      title={`¿Mandar el proyecto «${name}» a la papelera?`}
      text="Sus planos no se borran: quedan como planos sueltos. Sus documentos vuelven si lo recupera."
      confirm="Mandar a la papelera"
      className="text-ink-soft hover:text-ink hover:bg-ink/5 min-h-11 rounded-lg px-3 text-sm font-medium"
    >
      Mandar el proyecto a la papelera
    </ConfirmButton>
  );
}

export function RestoreFolder({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ActionButton
      action={async () => {
        const problem = await setTrashed(id, false);
        if (problem === null) router.refresh();
        return problem;
      }}
      label={`Recuperar el proyecto: ${name}`}
    >
      Recuperar
    </ActionButton>
  );
}
