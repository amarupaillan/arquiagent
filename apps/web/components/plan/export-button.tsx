import { Button } from "../ui/button";

/**
 * Formulario normal, no fetch: así el iPad abre o guarda el archivo como cualquier otro. El PDF se
 * abre en otra pestaña; el DXF se descarga sin salir de aquí.
 */
export function ExportButton({
  planId,
  seen,
  format,
  disabled,
  onExport,
}: {
  planId: string;
  seen: string;
  format: "pdf" | "dxf";
  disabled: boolean;
  onExport: () => void;
}) {
  return (
    <form
      method="post"
      action={`/api/planos/${planId}/exportar`}
      target={format === "pdf" ? "_blank" : undefined}
      onSubmit={onExport}
    >
      <input type="hidden" name="formato" value={format} />
      <input type="hidden" name="seen" value={seen} />
      <Button
        type="submit"
        variant="outline"
        disabled={disabled}
        className="border-ink/14 px-3"
        aria-label={format === "pdf" ? "Abrir PDF" : "Descargar DXF"}
        title={format === "pdf" ? "Se abre en otra pestaña" : "Se descarga al iPad"}
      >
        <span className="max-xl:hidden">{format === "pdf" ? "Abrir" : "Descargar"}</span>
        {format.toUpperCase()}
      </Button>
    </form>
  );
}
