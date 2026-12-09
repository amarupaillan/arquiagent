"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "../../../../../components/ui/button";
import { Input } from "../../../../../components/ui/input";
import { Label } from "../../../../../components/ui/label";
import { renderPdfFirstPage } from "../../../../../lib/pdf-background";
import { calibrationFromPoints, type Point } from "../../../../../lib/projects/calibration";
import type { BackgroundSettings, CalibrationSettings } from "../../../../../lib/projects/settings";
import { createBrowserSupabase } from "../../../../../lib/supabase/browser";
import { saveCalibration } from "../../actions";

type Props = {
  projectId: string;
  fondo: BackgroundSettings;
  current: CalibrationSettings | null;
};

const PDF_RENDER_WIDTH_PX = 1200;

export function Calibrador({ projectId, fondo, current }: Props) {
  const [points, setPoints] = useState<Point[]>(current ? [current.p1, current.p2] : []);
  const [distance, setDistance] = useState(current ? String(current.distanceMm) : "");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [pending, startTransition] = useTransition();

  // Descarga el fondo desde Storage (RLS: miembros) y lo muestra o lo dibuja.
  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    async function load() {
      const supabase = createBrowserSupabase();
      const { data, error: downloadError } = await supabase.storage
        .from("sources")
        .download(fondo.ruta);
      if (cancelled) return;
      if (downloadError || !data) {
        setLoadError("No pudimos cargar el fondo. Recargue la página.");
        return;
      }
      if (fondo.tipo === "imagen") {
        const url = URL.createObjectURL(data);
        revoked = url;
        setImageUrl(url);
      } else {
        const bytes = await data.arrayBuffer();
        if (cancelled || !canvasRef.current) return;
        await renderPdfFirstPage(canvasRef.current, bytes, PDF_RENDER_WIDTH_PX);
      }
    }
    load().catch(() => {
      if (!cancelled) setLoadError("No pudimos dibujar el fondo. Pruebe con otro archivo.");
    });
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [fondo.ruta, fondo.tipo]);

  function onAreaPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const area = areaRef.current;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const point: Point = {
      x: ((event.clientX - rect.left) / rect.width) * fondo.ancho,
      y: ((event.clientY - rect.top) / rect.height) * fondo.alto,
    };
    setError(null);
    setPoints((previous) => (previous.length === 1 ? [previous[0] as Point, point] : [point]));
  }

  const distanceMm = Number(distance);
  const preview =
    points.length === 2 && distance !== ""
      ? calibrationFromPoints({ p1: points[0] as Point, p2: points[1] as Point, distanceMm })
      : null;

  function onSave() {
    setError(null);
    if (points.length !== 2) {
      setError("Marque dos puntos sobre el fondo.");
      return;
    }
    if (!preview || !preview.ok) {
      setError(preview && !preview.ok ? preview.error : "Indique la distancia real en mm.");
      return;
    }
    startTransition(async () => {
      const result = await saveCalibration({
        projectId,
        p1: points[0] as Point,
        p2: points[1] as Point,
        distanceMm,
      });
      if (result?.error) setError(result.error);
    });
  }

  const unit = fondo.unidad;
  return (
    <div className="grid gap-4">
      {loadError ? (
        <p role="alert" className="text-destructive text-sm">
          {loadError}
        </p>
      ) : null}

      <div
        ref={areaRef}
        data-testid="area-calibracion"
        onPointerDown={onAreaPointerDown}
        className="relative w-full touch-none cursor-crosshair select-none overflow-hidden rounded-md border bg-white"
        style={{ aspectRatio: `${fondo.ancho} / ${fondo.alto}` }}
      >
        {fondo.tipo === "imagen" ? (
          imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL blob local, no optimizable
            <img
              src={imageUrl}
              alt="Fondo del proyecto"
              draggable={false}
              className="pointer-events-none absolute inset-0 size-full object-contain"
            />
          ) : null
        ) : (
          <canvas
            ref={canvasRef}
            aria-label="Fondo PDF"
            className="pointer-events-none absolute inset-0 size-full object-contain"
          />
        )}
        <svg
          viewBox={`0 0 ${fondo.ancho} ${fondo.alto}`}
          className="pointer-events-none absolute inset-0 size-full"
          aria-hidden="true"
        >
          {points.length === 2 ? (
            <line
              x1={points[0]?.x}
              y1={points[0]?.y}
              x2={points[1]?.x}
              y2={points[1]?.y}
              stroke="#e11d48"
              strokeWidth={Math.max(fondo.ancho, fondo.alto) / 400}
            />
          ) : null}
          {points.map((point, index) => (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r={Math.max(fondo.ancho, fondo.alto) / 80}
              fill="#e11d48"
            />
          ))}
        </svg>
      </div>

      <p className="text-muted-foreground text-sm" data-testid="estado-puntos">
        {points.length === 0
          ? "Marque el primer punto."
          : points.length === 1
            ? "Marque el segundo punto."
            : `Puntos marcados: 2 (${unit}).`}
      </p>

      <div className="grid gap-2 sm:max-w-xs">
        <Label htmlFor="distancia">Distancia real entre los dos puntos (mm)</Label>
        <Input
          id="distancia"
          type="number"
          inputMode="decimal"
          min="1"
          step="any"
          value={distance}
          onChange={(event) => setDistance(event.target.value)}
        />
      </div>

      {preview?.ok ? (
        <p className="text-sm" data-testid="vista-previa-escala">
          1 {unit} = {preview.value.mmPerUnit.toFixed(2)} mm
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onSave} disabled={pending}>
          {pending ? "Guardando…" : "Guardar escala"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setPoints([])} disabled={pending}>
          Borrar puntos
        </Button>
      </div>
    </div>
  );
}
