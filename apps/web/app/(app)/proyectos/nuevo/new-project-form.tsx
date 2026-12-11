"use client";

import { useActionState } from "react";

import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import { Label } from "../../../../components/ui/label";
import { createProject, type ActionResult } from "../actions";

const STARTS = [
  { value: "blank", label: "En blanco", help: "Empieza con una hoja vacía." },
  {
    value: "image",
    label: "Imagen de fondo",
    help: "Foto o escaneo (PNG, JPG, WEBP) con escala calibrada.",
  },
  { value: "pdf", label: "PDF de fondo", help: "Primera página del PDF con escala calibrada." },
] as const;

export function NewProjectForm() {
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(
    createProject,
    undefined,
  );

  return (
    <form action={formAction} className="grid gap-5">
      <div className="grid gap-2">
        <Label htmlFor="name">Nombre del proyecto</Label>
        <Input id="name" name="name" required maxLength={120} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="clientName">Cliente (opcional)</Label>
        <Input id="clientName" name="clientName" maxLength={120} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="address">Dirección (opcional)</Label>
        <Input id="address" name="address" maxLength={200} />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Punto de partida</legend>
        {STARTS.map((option, index) => (
          <label
            key={option.value}
            className="hover:bg-accent flex cursor-pointer items-start gap-3 rounded-md border p-3"
          >
            <input
              type="radio"
              name="start"
              value={option.value}
              defaultChecked={index === 0}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="text-muted-foreground block text-sm">{option.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {state?.error ? (
        <p role="alert" className="text-destructive text-sm">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Creando…" : "Crear proyecto"}
      </Button>
    </form>
  );
}
