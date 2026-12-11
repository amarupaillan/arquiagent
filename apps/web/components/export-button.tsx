"use client";

import { useState } from "react";

import { requestExport } from "../lib/exports/actions";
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

export function ExportButton(props: { projectId: string; revisionId: string }) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  // La sesión de W11 vive en cookies: la acción de servidor la usa (no hay token en el navegador).
  async function exportAs(format: string) {
    setStatus({ kind: "sending" });
    try {
      const result = await requestExport(props.projectId, props.revisionId, format);
      if (result.status === 202) {
        setStatus({ kind: "queued", format });
      } else {
        const error = typeof result.body.error === "string" ? result.body.error : undefined;
        setStatus({ kind: "error", message: error ?? "No se pudo exportar." });
      }
    } catch {
      setStatus({ kind: "error", message: "No se pudo exportar. Revise su conexión." });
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
