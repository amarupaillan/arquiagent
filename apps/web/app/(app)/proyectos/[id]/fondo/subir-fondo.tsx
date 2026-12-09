"use client";

import { useState } from "react";

import { Button } from "../../../../../components/ui/button";
import { Input } from "../../../../../components/ui/input";
import { Label } from "../../../../../components/ui/label";
import { pdfFirstPageSize } from "../../../../../lib/pdf-background";
import {
  backgroundObjectPath,
  BACKGROUND_MAX_BYTES,
  isAllowedBackgroundMime,
} from "../../../../../lib/projects/storage-paths";
import { createBrowserSupabase } from "../../../../../lib/supabase/browser";
import { saveBackground } from "../../actions";

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

export function SubirFondo({ projectId, orgId }: { projectId: string; orgId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const file = (event.currentTarget.elements.namedItem("file") as HTMLInputElement | null)
      ?.files?.[0];
    if (!file) {
      setError("Elija un archivo.");
      return;
    }
    if (!isAllowedBackgroundMime(file.type)) {
      setError("Tipo no permitido. Use PNG, JPG, WEBP o PDF.");
      return;
    }
    if (file.size > BACKGROUND_MAX_BYTES) {
      setError("El archivo supera 100 MB.");
      return;
    }

    setBusy(true);
    try {
      const size =
        file.type === "application/pdf"
          ? await pdfFirstPageSize(await file.arrayBuffer())
          : await imageSize(file);

      const path = backgroundObjectPath({
        orgId,
        projectId,
        fileName: file.name,
        mime: file.type,
        token: crypto.randomUUID().replace(/-/g, ""),
      });

      const supabase = createBrowserSupabase();
      const { error: uploadError } = await supabase.storage
        .from("sources")
        .upload(path, file, { contentType: file.type, upsert: false, cacheControl: "3600" });
      if (uploadError) {
        setError("No pudimos subir el archivo. Revise su sesión e intente de nuevo.");
        return;
      }

      const result = await saveBackground({
        projectId,
        path,
        name: file.name,
        mime: file.type,
        width: size.width,
        height: size.height,
      });
      // Si todo fue bien, saveBackground redirige y no vuelve aquí.
      if (result?.error) setError(result.error);
    } catch {
      setError("No pudimos leer el archivo. Pruebe con otro.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="file">Archivo de fondo</Label>
        <Input
          id="file"
          name="file"
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          required
        />
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {busy ? "Subiendo…" : "Subir y continuar"}
      </Button>
    </form>
  );
}
