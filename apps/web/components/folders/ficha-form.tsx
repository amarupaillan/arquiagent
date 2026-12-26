"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { Folder } from "../../lib/folders/types";
import { FIELD } from "../library/parts";
import { ask } from "../plan/request";
import { Button } from "../ui/button";

/** La ficha de un proyecto, nueva o para corregir. Solo el nombre es obligatorio. */
export function FichaForm({ folder, onDone }: { folder?: Folder; onDone?: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(folder?.name ?? "");
  const [about, setAbout] = useState(folder?.about ?? "");
  const [location, setLocation] = useState(folder?.location ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (name.trim() === "") return setProblem("Falta el nombre. Es lo único obligatorio.");
    setBusy(true);
    setProblem(null);
    const reply = await ask<{ id: string }>(
      folder ? `/api/carpetas/${folder.id}` : "/api/carpetas",
      { method: folder ? "PATCH" : "POST", body: JSON.stringify({ name, about, location }) },
    );
    if (!reply.ok) {
      setProblem(reply.message);
      return setBusy(false);
    }
    // Nuevo: se queda ocupado hasta que abre su página, para no crear dos.
    if (!folder) return router.push(`/planos/proyecto/${reply.data.id}`);
    setBusy(false);
    router.refresh();
    onDone?.();
  };

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="block">
        <span className="mb-1 block font-semibold">Nombre del proyecto</span>
        <input
          value={name}
          maxLength={200}
          required
          autoComplete="off"
          placeholder="Ej.: Casino central"
          onChange={(event) => setName(event.target.value)}
          className={FIELD}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-semibold">De qué se trata, si quiere</span>
        <textarea
          value={about}
          maxLength={2000}
          rows={3}
          placeholder="Ej.: cocina nueva para 300 almuerzos, con zona de lavado aparte"
          onChange={(event) => setAbout(event.target.value)}
          className={`${FIELD} py-2`}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-semibold">Dónde queda, si quiere</span>
        <input
          value={location}
          maxLength={300}
          autoComplete="off"
          placeholder="Calle, número y comuna"
          onChange={(event) => setLocation(event.target.value)}
          className={FIELD}
        />
        <span className="text-ink-soft mt-1 block text-sm">
          Se ve solo en esta ficha. No se le manda a la IA.
        </span>
      </label>
      <p>
        <span className="font-semibold">Tipo: Cocina.</span>{" "}
        <span className="text-ink-soft">Por ahora la app trabaja solo con cocinas.</span>
      </p>
      {problem ? (
        <p role="alert" className="text-redline">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Guardando…" : folder ? "Guardar" : "Crear el proyecto"}
        </Button>
        {onDone ? (
          <Button type="button" variant="outline" disabled={busy} onClick={onDone}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}
