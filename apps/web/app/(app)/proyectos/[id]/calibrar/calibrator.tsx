"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "../../../../../components/ui/button";
import { Input } from "../../../../../components/ui/input";
import { Label } from "../../../../../components/ui/label";
import { renderPdfFirstPage } from "../../../../../lib/pdf-background";
import { calibrationFromPoints, type Point } from "../../../../../lib/projects/calibration";
import type { BackgroundSettings, CalibrationSettings } from "../../../../../lib/projects/settings";
import { getBackgroundUrl, saveCalibration } from "../../actions";

type Props = {
  projectId: string;
  background: BackgroundSettings;
  current: CalibrationSettings | null;
};

const PDF_RENDER_WIDTH_PX = 1200;

export function Calibrator({ projectId, background, current }: Props) {
  const [points, setPoints] = useState<Point[]>(current ? [current.p1, current.p2] : []);
  const [distance, setDistance] = useState(current ? String(current.distanceMm) : "");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [pending, startTransition] = useTransition();

  // Pide una URL firmada de 15 min (D35) y muestra la imagen o dibuja la primera página del PDF.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await getBackgroundUrl(projectId);
      if (cancelled) return;
      if (result.error || !result.url) {
        setLoadError(result.error ?? "No pudimos cargar el fondo. Recargue la página.");
        return;
      }
      if (background.type === "image") {
        setImageUrl(result.url);
        return;
      }
      const response = await fetch(result.url);
      if (!response.ok) {
        setLoadError("No pudimos cargar el fondo. Recargue la página.");
        return;
      }
      const bytes = await response.arrayBuffer();
      if (cancelled || !canvasRef.current) return;
      await renderPdfFirstPage(canvasRef.current, bytes, PDF_RENDER_WIDTH_PX);
    }
    load().catch(() => {
      if (!cancelled) setLoadError("No pudimos dibujar el fondo. Pruebe con otro archivo.");
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, background.path, background.type]);

  function onAreaPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const area = areaRef.current;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const point: Point = {
      x: ((event.clientX - rect.left) / rect.width) * background.width,
      y: ((event.clientY - rect.top) / rect.height) * background.height,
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

  const unit = background.unit;
  return (
    <div className="grid gap-4">
      {loadError ? (
        <p role="alert" className="text-destructive text-sm">
          {loadError}
        </p>
      ) : null}

      <div
        ref={areaRef}
        data-testid="calibration-area"
        onPointerDown={onAreaPointerDown}
        className="relative w-full touch-none cursor-crosshair select-none overflow-hidden rounded-md border bg-white"
        style={{ aspectRatio: `${background.width} / ${background.height}` }}
      >
        {background.type === "image" ? (
          imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada de Storage que vence en 15 min; no se optimiza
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
          viewBox={`0 0 ${background.width} ${background.height}`}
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
              strokeWidth={Math.max(background.width, background.height) / 400}
            />
          ) : null}
          {points.map((point, index) => (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r={Math.max(background.width, background.height) / 80}
              fill="#e11d48"
            />
          ))}
        </svg>
      </div>

      <p className="text-muted-foreground text-sm" data-testid="points-status">
        {points.length === 0
          ? "Marque el primer punto."
          : points.length === 1
            ? "Marque el segundo punto."
            : `Puntos marcados: 2 (${unit}).`}
      </p>

      <div className="grid gap-2 sm:max-w-xs">
        <Label htmlFor="distance">Distancia real entre los dos puntos (mm)</Label>
        <Input
          id="distance"
          type="number"
          inputMode="decimal"
          min="1"
          step="any"
          value={distance}
          onChange={(event) => setDistance(event.target.value)}
        />
      </div>

      {preview?.ok ? (
        <p className="text-sm" data-testid="scale-preview">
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
