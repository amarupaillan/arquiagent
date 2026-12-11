"use client";

import { createClient } from "@supabase/supabase-js";
import { useState } from "react";

import { AVAILABLE_EXPORT_FORMATS, EXPORT_FORMATS } from "../lib/exports/export-request";

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "queued"; format: string }
  | { kind: "error"; message: string };

const LABEL: Record<string, string> = {
  dxf: "DXF",
  dwg: "DWG",
  pdf: "PDF",
};

export function ExportButton(props: {
  projectId: string;
  revisionId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
}) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function exportAs(format: string) {
    setStatus({ kind: "sending" });
    const supabase = createClient(props.supabaseUrl, props.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token === undefined) {
      setStatus({ kind: "error", message: "Inicia sesión para exportar." });
      return;
    }
    const response = await fetch(`/api/projects/${props.projectId}/exports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ revisionId: props.revisionId, format }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.status === 202) {
      setStatus({ kind: "queued", format });
    } else {
      setStatus({ kind: "error", message: body.error ?? "No se pudo exportar." });
    }
  }

  return (
    <section aria-label="Exportar plano">
      <div role="group" aria-label="Formato">
        {EXPORT_FORMATS.map((format) => {
          const available = AVAILABLE_EXPORT_FORMATS.includes(format);
          return (
            <button
              key={format}
              type="button"
              disabled={!available || status.kind === "sending"}
              title={available ? undefined : "Pendiente: ver Decisiones pendientes"}
              onClick={() => void exportAs(format)}
            >
              Exportar {LABEL[format]}
            </button>
          );
        })}
      </div>
      {status.kind === "sending" && <p role="status">Encolando exportación…</p>}
      {status.kind === "queued" && (
        <p role="status">
          Exportación en cola ({LABEL[status.format]}). Se avisará cuando esté lista.
        </p>
      )}
      {status.kind === "error" && <p role="alert">{status.message}</p>}
    </section>
  );
}
