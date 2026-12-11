"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import { FrameCounter, summarize } from "../lib/metrics";
import { PLAN_BOUNDS } from "../lib/plan";
import {
  coalescedOf,
  predictedOf,
  routeFor,
  toPointerKind,
  type PointerKind,
} from "../lib/pointer";
import {
  IDENTITY_VIEW,
  canvasMatrix,
  fitView,
  panBy,
  pinchUpdate,
  screenToPlan,
  svgTransform,
  zoomAt,
  type View,
} from "../lib/view";
import { InkSession, outlineOf, type InkPoint, type Stroke } from "../lib/strokes";
import { PlanSvg } from "./PlanSvg";

const INK_COLOR = "#1d3557";
const LIVE_COLOR = "#e63946";
const PREVIEW_COLOR = "rgba(230, 57, 70, 0.35)";
const PAINT_AGE_CAP = 1000;
const HUD_INTERVAL_MS = 250;
const FIT_MARGIN_PX = 48;

type Touch = { x: number; y: number };
type Gesture = { mid: { x: number; y: number }; dist: number };

export type Hud = {
  fps: number;
  strokes: number;
  lastStrokePoints: number | null;
  avgPointsPerStroke: number | null;
  lastStrokeCoalesced: number | null;
  coalescedTotal: number;
  predictedTotal: number;
  coalescingFallbacks: number;
  coalescingSupported: boolean | null;
  touchIgnoredByPen: number;
  cancelled: number;
  undone: number;
  lastKind: PointerKind | null;
  drawMsMean: number | null;
  paintAgeMsMean: number | null;
  paintAgeMsP50: number | null;
  paintAgeSamples: number;
  scalePct: number;
};

const EMPTY_HUD: Hud = {
  fps: 0,
  strokes: 0,
  lastStrokePoints: null,
  avgPointsPerStroke: null,
  lastStrokeCoalesced: null,
  coalescedTotal: 0,
  predictedTotal: 0,
  coalescingFallbacks: 0,
  coalescingSupported: null,
  touchIgnoredByPen: 0,
  cancelled: 0,
  undone: 0,
  lastKind: null,
  drawMsMean: null,
  paintAgeMsMean: null,
  paintAgeMsP50: null,
  paintAgeSamples: 0,
  scalePct: 100,
};

export function InkCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const planGroupRef = useRef<SVGGElement>(null);

  // All mutable interaction state lives in refs: pointer handlers and the
  // rAF loop must never wait for React to re-render.
  const viewRef = useRef<View>(IDENTITY_VIEW);
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
  const sessionRef = useRef(new InkSession());
  const dirtyRef = useRef(true);
  const fittedRef = useRef(false);
  const previewRef = useRef<InkPoint[]>([]);
  const inkPointerRef = useRef<number | null>(null);
  const penDownRef = useRef(false);
  const lastPenUpAtRef = useRef<number | null>(null);
  const touchesRef = useRef(new Map<number, Touch>());
  const gestureRef = useRef<Gesture | null>(null);
  const pathCacheRef = useRef(new WeakMap<Stroke, Path2D>());
  const frameRef = useRef(new FrameCounter());
  const drawMsRef = useRef<number[]>([]);
  const paintAgeRef = useRef<number[]>([]);
  const lastMoveStampRef = useRef<number | null>(null);
  const countersRef = useRef({
    coalescedTotal: 0,
    predictedTotal: 0,
    coalescingFallbacks: 0,
    coalescingSupported: null as boolean | null,
    touchIgnoredByPen: 0,
    lastKind: null as PointerKind | null,
    lastStrokeCoalesced: null as number | null,
  });

  const [hud, setHud] = useState<Hud>(EMPTY_HUD);

  const setView = useCallback((next: View) => {
    viewRef.current = next;
    dirtyRef.current = true;
  }, []);

  const fitToViewport = useCallback(() => {
    const { width, height } = sizeRef.current;
    if (width === 0 || height === 0) return;
    setView(fitView(PLAN_BOUNDS, width, height, FIT_MARGIN_PX));
  }, [setView]);

  // Convert a pointer event to a plan-coordinate ink sample.
  const toInkPoint = useCallback((ev: PointerEvent, rect: DOMRect): InkPoint => {
    const p = screenToPlan(viewRef.current, ev.clientX - rect.left, ev.clientY - rect.top);
    return {
      x: p.x,
      y: p.y,
      pressure: ev.pressure,
      tiltX: ev.tiltX,
      tiltY: ev.tiltY,
      t: ev.timeStamp,
    };
  }, []);

  const localPos = useCallback((clientX: number, clientY: number, rect: DOMRect): Touch => {
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  const startGestureIfTwo = useCallback(() => {
    const touches = [...touchesRef.current.values()];
    if (touches.length === 2 && touches[0] && touches[1]) {
      const [a, b] = touches;
      gestureRef.current = {
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        dist: Math.hypot(a.x - b.x, a.y - b.y),
      };
    } else {
      gestureRef.current = null;
    }
  }, []);

  const refreshHud = useCallback(() => {
    const session = sessionRef.current;
    const strokes = session.strokes;
    const c = countersRef.current;
    const drawSummary = summarize(drawMsRef.current);
    const ageSummary = summarize(paintAgeRef.current);
    const pointCounts = strokes.map((s) => s.points.length);
    const pointsSummary = summarize(pointCounts);
    const last = strokes[strokes.length - 1];
    setHud({
      fps: Math.round(frameRef.current.rate * 10) / 10,
      strokes: strokes.length,
      lastStrokePoints: last ? last.points.length : null,
      avgPointsPerStroke: pointsSummary ? Math.round(pointsSummary.mean * 10) / 10 : null,
      lastStrokeCoalesced: c.lastStrokeCoalesced,
      coalescedTotal: c.coalescedTotal,
      predictedTotal: c.predictedTotal,
      coalescingFallbacks: c.coalescingFallbacks,
      coalescingSupported: c.coalescingSupported,
      touchIgnoredByPen: c.touchIgnoredByPen,
      cancelled: session.cancelled,
      undone: session.undone,
      lastKind: c.lastKind,
      drawMsMean: drawSummary ? Math.round(drawSummary.mean * 100) / 100 : null,
      paintAgeMsMean: ageSummary ? Math.round(ageSummary.mean * 10) / 10 : null,
      paintAgeMsP50: ageSummary ? Math.round(ageSummary.p50 * 10) / 10 : null,
      paintAgeSamples: ageSummary ? ageSummary.count : 0,
      scalePct: Math.round(viewRef.current.scale * 1000) / 10,
    });
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const started = performance.now();
    const view = viewRef.current;
    const { dpr } = sizeRef.current;

    if (planGroupRef.current) {
      planGroupRef.current.setAttribute("transform", svgTransform(view));
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(...canvasMatrix(view, dpr));

    const cache = pathCacheRef.current;
    ctx.fillStyle = INK_COLOR;
    for (const stroke of sessionRef.current.strokes) {
      let path = cache.get(stroke);
      if (!path) {
        path = pathFromOutline(outlineOf(stroke.points));
        cache.set(stroke, path);
      }
      ctx.fill(path);
    }

    const live = sessionRef.current.livePoints;
    if (live && live.length > 0) {
      if (previewRef.current.length > 0) {
        ctx.fillStyle = PREVIEW_COLOR;
        ctx.fill(pathFromOutline(outlineOf([...live, ...previewRef.current])));
      }
      ctx.fillStyle = LIVE_COLOR;
      ctx.fill(pathFromOutline(outlineOf(live)));
    }

    pushSample(drawMsRef.current, performance.now() - started);
    if (lastMoveStampRef.current !== null) {
      pushSample(paintAgeRef.current, performance.now() - lastMoveStampRef.current);
      lastMoveStampRef.current = null;
    }
  }, []);

  // Resize the backing store to CSS size * devicePixelRatio.
  const resize = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    sizeRef.current = { width: rect.width, height: rect.height, dpr };
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    if (!fittedRef.current) {
      fittedRef.current = true;
      fitToViewport();
    }
    dirtyRef.current = true;
  }, [fitToViewport]);

  // Feature detection once, shown in the HUD.
  useEffect(() => {
    countersRef.current.coalescingSupported =
      typeof PointerEvent !== "undefined" && "getCoalescedEvents" in PointerEvent.prototype;
  }, []);

  // Resize observer + rAF loop + HUD ticker.
  useEffect(() => {
    resize();
    const observer = new ResizeObserver(() => resize());
    if (containerRef.current) observer.observe(containerRef.current);

    let raf = 0;
    const loop = () => {
      const now = performance.now();
      frameRef.current.tick(now);
      if (dirtyRef.current) {
        dirtyRef.current = false;
        draw();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const hudTimer = window.setInterval(refreshHud, HUD_INTERVAL_MS);

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (sessionRef.current.undo()) dirtyRef.current = true;
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(hudTimer);
      window.removeEventListener("keydown", onKey);
      observer.disconnect();
    };
  }, [draw, refreshHud, resize]);

  // Wheel: trackpad pinch (ctrlKey) zooms, otherwise pan. Needs passive:false.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (e.ctrlKey) {
        setView(zoomAt(viewRef.current, Math.exp(-e.deltaY * 0.01), x, y));
      } else {
        setView(panBy(viewRef.current, -e.deltaX, -e.deltaY));
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [setView]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const native = e.nativeEvent;
    const kind = toPointerKind(native.pointerType);
    const counters = countersRef.current;
    counters.lastKind = kind;
    const now = performance.now();
    const route = routeFor(
      kind,
      { penDown: penDownRef.current, lastPenUpAt: lastPenUpAtRef.current },
      now,
    );
    const rect = e.currentTarget.getBoundingClientRect();

    if (route === "ignore") {
      if (kind === "touch") counters.touchIgnoredByPen += 1;
      return;
    }

    e.currentTarget.setPointerCapture(native.pointerId);

    if (route === "navigate") {
      touchesRef.current.set(native.pointerId, localPos(native.clientX, native.clientY, rect));
      startGestureIfTwo();
      return;
    }

    // Ink.
    if (kind === "pen") penDownRef.current = true;
    inkPointerRef.current = native.pointerId;
    sessionRef.current.begin(toInkPoint(native, rect));
    dirtyRef.current = true;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const native = e.nativeEvent;
    const rect = e.currentTarget.getBoundingClientRect();

    if (touchesRef.current.has(native.pointerId)) {
      const prev = touchesRef.current.get(native.pointerId);
      const next = localPos(native.clientX, native.clientY, rect);
      touchesRef.current.set(native.pointerId, next);
      if (touchesRef.current.size >= 2 && gestureRef.current) {
        const [a, b] = [...touchesRef.current.values()];
        if (a && b) {
          const nextGesture: Gesture = {
            mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            dist: Math.hypot(a.x - b.x, a.y - b.y),
          };
          setView(pinchUpdate(viewRef.current, gestureRef.current, nextGesture));
          gestureRef.current = nextGesture;
        }
      } else if (touchesRef.current.size === 1 && prev) {
        setView(panBy(viewRef.current, next.x - prev.x, next.y - prev.y));
      }
      return;
    }

    if (inkPointerRef.current === native.pointerId) {
      const counters = countersRef.current;
      const { events, fallback } = coalescedOf(native);
      if (fallback) counters.coalescingFallbacks += 1;
      const points = events.map((ev) => toInkPoint(ev, rect));
      const coalescedAdded = fallback ? 0 : events.length;
      sessionRef.current.append(points, { coalesced: coalescedAdded });
      counters.coalescedTotal += coalescedAdded;

      const predicted = predictedOf(native).map((ev) => toInkPoint(ev, rect));
      counters.predictedTotal += predicted.length;
      previewRef.current = predicted;

      lastMoveStampRef.current = native.timeStamp;
      dirtyRef.current = true;
    }
  };

  const finishInk = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const native = e.nativeEvent;
    const session = sessionRef.current;
    const counters = countersRef.current;
    if (inkPointerRef.current === native.pointerId) {
      inkPointerRef.current = null;
      previewRef.current = [];
      if (toPointerKind(native.pointerType) === "pen") {
        penDownRef.current = false;
        lastPenUpAtRef.current = performance.now();
      }
      if (cancelled) {
        session.cancel();
      } else {
        // pointerup can also carry coalesced samples: keep them.
        const rect = e.currentTarget.getBoundingClientRect();
        const { events, fallback } = coalescedOf(native);
        if (fallback) counters.coalescingFallbacks += 1;
        session.append(
          events.map((ev) => toInkPoint(ev, rect)),
          { coalesced: fallback ? 0 : events.length },
        );
        counters.coalescedTotal += fallback ? 0 : events.length;
        const stroke = session.end();
        if (stroke) counters.lastStrokeCoalesced = stroke.coalescedCount;
      }
      dirtyRef.current = true;
    }
    touchesRef.current.delete(native.pointerId);
    startGestureIfTwo();
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => finishInk(e, false);
  const handlePointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => finishInk(e, true);
  const handleLostCapture = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    // Lost capture while inking (no pointerup) means the stroke did not end normally.
    if (inkPointerRef.current === e.nativeEvent.pointerId) finishInk(e, true);
  };

  const onUndo = () => {
    if (sessionRef.current.undo()) dirtyRef.current = true;
    refreshHud();
  };

  const onResetView = () => {
    fitToViewport();
  };

  return (
    <div ref={containerRef} className="ink-root">
      <PlanSvg groupRef={planGroupRef} />
      <canvas
        ref={canvasRef}
        className="ink-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostCapture}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Lienzo de tinta"
      />
      <div className="toolbar" role="toolbar" aria-label="Herramientas">
        <button type="button" onClick={onUndo}>
          Deshacer
        </button>
        <button type="button" onClick={onResetView}>
          Restablecer vista
        </button>
      </div>
      <HudPanel data={hud} />
    </div>
  );
}

function HudPanel({ data }: { data: Hud }) {
  const rows: [string, string][] = [
    ["FPS (rAF, automático)", String(data.fps)],
    ["Trazos", String(data.strokes)],
    ["Puntos del último trazo", data.lastStrokePoints === null ? "—" : String(data.lastStrokePoints)],
    ["Puntos por trazo (promedio)", data.avgPointsPerStroke === null ? "—" : String(data.avgPointsPerStroke)],
    ["Muestras coalescidas (total)", String(data.coalescedTotal)],
    ["Muestras predichas (total, solo vista previa)", String(data.predictedTotal)],
    ["getCoalescedEvents disponible", data.coalescingSupported === null ? "…" : data.coalescingSupported ? "sí" : "no"],
    ["Fallback a evento único", String(data.coalescingFallbacks)],
    ["Toques ignorados por lápiz (palma)", String(data.touchIgnoredByPen)],
    ["Trazos cancelados", String(data.cancelled)],
    ["Deshacer usados", String(data.undone)],
    ["Último puntero", data.lastKind ?? "—"],
    ["Coste de dibujar (ms, media)", data.drawMsMean === null ? "—" : String(data.drawMsMean)],
    [
      "Evento a pintado (ms, p50 · n)",
      data.paintAgeMsP50 === null ? "—" : `${data.paintAgeMsP50} · ${data.paintAgeSamples}`,
    ],
    ["Zoom", `${data.scalePct}%`],
  ];
  return (
    <aside className="hud" aria-label="Métricas automatizadas">
      <p className="hud-title">Métricas automatizadas (no son medición física del Pencil)</p>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label} className="hud-row">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

// Helpers kept local: pure geometry lives in lib/.

function pathFromOutline(outline: readonly (readonly [number, number])[]): Path2D {
  const path = new Path2D();
  const first = outline[0];
  if (!first) return path;
  path.moveTo(first[0], first[1]);
  for (let i = 1; i < outline.length; i += 1) {
    const p = outline[i];
    if (p) path.lineTo(p[0], p[1]);
  }
  path.closePath();
  return path;
}

function pushSample(list: number[], value: number): void {
  list.push(value);
  if (list.length > PAINT_AGE_CAP) list.splice(0, list.length - PAINT_AGE_CAP);
}

