"use client";

import { useState } from "react";

import { Button } from "../../../../../components/ui/button";
import { Input } from "../../../../../components/ui/input";
import { Label } from "../../../../../components/ui/label";
import { pdfFirstPageSize } from "../../../../../lib/pdf-background";
import {
  BACKGROUND_MAX_BYTES,
  isAllowedBackgroundMime,
} from "../../../../../lib/projects/storage-paths";
import { createBrowserSupabase } from "../../../../../lib/supabase/browser";
import { prepareBackgroundUpload, saveBackground } from "../../actions";

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

export function BackgroundUploadForm({ projectId }: { projectId: string }) {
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
      setError("El archivo supera 50 MB.");
      return;
    }

    setBusy(true);
    try {
      // 1. El servidor autoriza y fija la ruta antes de tocar Storage.
      const prepared = await prepareBackgroundUpload({
        projectId,
        fileName: file.name,
        mime: file.type,
        size: file.size,
      });
      if (prepared.error || !prepared.path) {
        setError(prepared.error ?? "No pudimos preparar la subida.");
        return;
      }

      const size =
        file.type === "application/pdf"
          ? await pdfFirstPageSize(await file.arrayBuffer())
          : await imageSize(file);

      // 2. Subida con la sesión del usuario (RLS de Storage).
      const supabase = createBrowserSupabase();
      const { error: uploadError } = await supabase.storage
        .from("sources")
        .upload(prepared.path, file, {
          contentType: file.type,
          upsert: false,
          cacheControl: "3600",
        });
      if (uploadError) {
        setError("No pudimos subir el archivo. Revise su sesión e intente de nuevo.");
        return;
      }

      // 3. El servidor confirma el objeto y registra el fondo. Si falla, muestra el error.
      const result = await saveBackground({
        projectId,
        path: prepared.path,
        name: file.name,
        mime: file.type,
        width: size.width,
        height: size.height,
      });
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
