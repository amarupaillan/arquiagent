import { FADE_MS, PenController, type PenInput, type PenSettings } from "../../../lib/ink/pen";
import type { InkReading } from "../../../lib/ink/recognise";
import { onTheme } from "../../../lib/theme";
import { toSnapshotSvg, snapshotFrame } from "../../../lib/ink/snapshot";
import { type InkPoint, mmFor, pxPerMm, type Stroke } from "../../../lib/ink/strokes";
import type { Pt } from "../../../lib/ink/geometry";

/**
 * Conecta la tinta con el navegador. El lienzo solo pinta: los eventos se escuchan en su contenedor,
 * así el dedo sigue moviendo el plano y un toque llega a lo que está debajo.
 */
export interface InkSurface {
  configure: (settings: PenSettings) => void;
  /** Vuelve a pintar: cambió el plano o su tamaño. */
  repaint: () => void;
  undo: () => boolean;
  dismiss: (strokes?: readonly Stroke[]) => void;
  /** Lee ya lo dibujado. true: quedó una marca por responder (ver `PenController.finish`). */
  finish: () => boolean;
  /** Recorte del plano con esos trazos encima, para que lo lea la IA. */
  snapshot: (strokes: readonly Stroke[]) => Promise<Blob | null>;
  dispose: () => void;
}

interface SurfaceHooks {
  onReading: (reading: InkReading) => void;
  onChange: (strokes: readonly Stroke[]) => void;
}

const MAX_PIXEL_RATIO = 2;
const INK_FALLBACK = "#b3372b";

/** Grosor del lápiz rojo en px: con más presión, más ancho. */
const widthOf = (stroke: { pointer: Stroke["pointer"] }, pressure: number): number =>
  stroke.pointer === "pen" ? 1.7 + 3 * pressure : 2.8;

export function createInkSurface(canvas: HTMLCanvasElement, hooks: SurfaceHooks): InkSurface {
  const host = canvas.parentElement;
  if (!host) throw new Error("el lienzo de tinta necesita un contenedor");
  const context = canvas.getContext("2d");
  const scroller = scrollerOf(host);
  const plan = (): SVGSVGElement | null => host.querySelector("svg");
  const matrix = (): DOMMatrix | null => plan()?.getScreenCTM() ?? null;
  const paths = new WeakMap<Stroke, { scale: number; path: Path2D }>();
  let frame = 0;

  const repaint = (): void => {
    if (frame === 0) frame = requestAnimationFrame(paint);
  };
  const pen = new PenController({
    matrix,
    now: () => performance.now(),
    onReading: hooks.onReading,
    onChange: hooks.onChange,
    onPaint: repaint,
  });

  // ---------- Pintar ----------

  function paint(): void {
    frame = 0;
    if (!context) return;
    const ctm = matrix();
    const marks = pen.drawn;
    const empty = marks.length === 0 && !pen.live;
    // Solo lo que se ve: con el plano al 600 %, un lienzo del porte del plano no cabe en la memoria.
    const area = visibleArea();
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    const width = Math.round(area.width * ratio);
    const height = Math.round(area.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.style.left = `${area.left}px`;
    canvas.style.top = `${area.top}px`;
    canvas.style.width = `${area.width}px`;
    canvas.style.height = `${area.height}px`;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (empty || !ctm || width === 0 || height === 0) return;
    context.setTransform(
      ctm.a * ratio,
      ctm.b * ratio,
      ctm.c * ratio,
      ctm.d * ratio,
      (ctm.e - area.clientLeft) * ratio,
      (ctm.f - area.clientTop) * ratio,
    );
    const scale = pxPerMm(ctm);
    context.fillStyle = getComputedStyle(canvas).color || INK_FALLBACK;
    const now = performance.now();
    let fading = false;
    for (const mark of marks) {
      context.globalAlpha =
        mark.fadeFrom === null ? 1 : Math.max(0, 1 - (now - mark.fadeFrom) / FADE_MS);
      fading ||= mark.fadeFrom !== null;
      let cached = paths.get(mark.stroke);
      if (cached?.scale !== scale) {
        cached = { scale, path: outline(mark.stroke.points, mark.stroke, scale) };
        paths.set(mark.stroke, cached);
      }
      context.fill(cached.path);
    }
    context.globalAlpha = 1;
    const { live } = pen;
    if (live && live.length > 0) {
      const last = live.at(-1) as InkPoint;
      // Lo adivinado adelanta la punta para que la tinta no se quede atrás. No se guarda.
      const ahead = pen.predicted.map((p) => ({ ...p, p: last.p, t: last.t }));
      context.fill(outline([...live, ...ahead], { pointer: pen.pointer ?? "pen" }, scale));
    }
    if (fading) repaint();
  }

  /** Parte del contenedor que se ve, en px desde su esquina. */
  function visibleArea() {
    const box = host!.getBoundingClientRect();
    const seen = scroller?.getBoundingClientRect() ?? box;
    const left = Math.max(box.left, seen.left);
    const top = Math.max(box.top, seen.top);
    return {
      left: left - box.left,
      top: top - box.top,
      clientLeft: left,
      clientTop: top,
      width: Math.max(0, Math.min(box.right, seen.right) - left),
      height: Math.max(0, Math.min(box.bottom, seen.bottom) - top),
    };
  }

  // ---------- Eventos ----------

  /** El lápiz terminó un trazo: el "clic" que sigue no es para lo que está debajo. */
  let swallowClickUntil = 0;
  let lastType = "";

  const down = (event: PointerEvent): void => {
    lastType = event.pointerType;
    const route = pen.down(inputOf(event));
    if (route === "pass") return;
    event.stopPropagation();
    if (route === "block") return;
    // Sin esto el navegador selecciona texto o arrastra el dibujo.
    event.preventDefault();
    try {
      host.setPointerCapture(event.pointerId);
    } catch {
      // El puntero ya se levantó: `up` o `cancel` llegan igual por el contenedor.
    }
  };
  const move = (event: PointerEvent): void => {
    if (!pen.live) return;
    pen.move(coalescedOf(event).map(inputOf), predictedOf(event).map(inputOf));
  };
  const up = (event: PointerEvent): void => {
    if (pen.live && pen.pointerId === event.pointerId) {
      swallowClickUntil = performance.now() + 400;
    }
    pen.up(inputOf(event));
  };
  const cancel = (event: PointerEvent): void => pen.cancel(event.pointerId);

  /**
   * Safari mueve la página también con el lápiz, y para el gesto de dos dedos el lápiz más la palma
   * son dos dedos. Se corta aquí, antes de que llegue al marco con zoom.
   */
  const touch = (event: TouchEvent): void => {
    const stylus = [...event.changedTouches, ...event.touches].some(
      (item) => (item as Touch & { touchType?: string }).touchType === "stylus",
    );
    if (!pen.blocksTouch() && !(stylus && pen.enabled)) return;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  };
  const click = (event: MouseEvent): void => {
    if (performance.now() > swallowClickUntil) return;
    swallowClickUntil = 0;
    event.preventDefault();
    event.stopPropagation();
  };
  /** Menú de mantener presionado, selección y arrastre: nunca con el lápiz. */
  const quiet = (event: Event): void => {
    if (pen.live || (lastType === "pen" && pen.enabled)) event.preventDefault();
  };

  const stop = new AbortController();
  const { signal } = stop;
  host.addEventListener("pointerdown", down, { signal });
  host.addEventListener("pointermove", move, { signal });
  host.addEventListener("pointerup", up, { signal });
  host.addEventListener("pointercancel", cancel, { signal });
  host.addEventListener("lostpointercapture", cancel, { signal });
  host.addEventListener("touchstart", touch, { signal, passive: false });
  host.addEventListener("touchmove", touch, { signal, passive: false });
  host.addEventListener("click", click, { signal, capture: true });
  host.addEventListener("contextmenu", quiet, { signal });
  host.addEventListener("selectstart", quiet, { signal });
  host.addEventListener("dragstart", quiet, { signal });
  scroller?.addEventListener("scroll", repaint, { signal, passive: true });
  window.addEventListener("resize", repaint, { signal });
  // Al pasar de negro a blanco, lo ya rayado toma el color nuevo.
  signal.addEventListener("abort", onTheme(repaint), { once: true });
  const sizes = new ResizeObserver(repaint);
  sizes.observe(host);
  if (scroller) sizes.observe(scroller);

  const before = host.getAttribute("style");
  host.style.setProperty("-webkit-user-select", "none");
  host.style.setProperty("user-select", "none");
  host.style.setProperty("-webkit-touch-callout", "none");
  repaint();

  return {
    configure: (settings) => {
      pen.configure(settings);
      host.style.cursor = settings.mode === "draw" && pen.enabled ? "crosshair" : "";
    },
    repaint,
    undo: () => pen.undo(),
    dismiss: (strokes) => pen.dismiss(strokes),
    finish: () => pen.finish(),
    snapshot: async (strokes) => {
      const svg = plan();
      const ctm = matrix();
      return svg && ctm ? snapshotPng(svg, strokes, pxPerMm(ctm)) : null;
    },
    dispose: () => {
      stop.abort();
      sizes.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
      pen.dispose();
      for (const name of [
        "-webkit-user-select",
        "user-select",
        "-webkit-touch-callout",
        "cursor",
      ]) {
        host.style.removeProperty(name);
      }
      if (before === null && host.style.length === 0) host.removeAttribute("style");
    },
  };
}

const inputOf = (event: PointerEvent): PenInput => ({
  id: event.pointerId,
  type: event.pointerType,
  x: event.clientX,
  y: event.clientY,
  pressure: event.pressure,
  t: event.timeStamp,
  button: event.button,
});

/** Todos los puntos desde el cuadro anterior. Si el navegador no los junta, el evento mismo. */
function coalescedOf(event: PointerEvent): PointerEvent[] {
  const list = event.getCoalescedEvents?.() ?? [];
  return list.length > 0 ? list : [event];
}

const predictedOf = (event: PointerEvent): PointerEvent[] => event.getPredictedEvents?.() ?? [];

function scrollerOf(host: HTMLElement): HTMLElement | null {
  for (let node = host.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflow)) return node;
  }
  return null;
}

/** Contorno del trazo en mm. Una sola figura: al desvanecerse no se notan los traslapes. */
function outline(
  points: readonly InkPoint[],
  stroke: { pointer: Stroke["pointer"] },
  scale: number,
): Path2D {
  const path = new Path2D();
  const apart = mmFor(0.6, scale);
  let last: (Pt & { r: number }) | null = null;
  let pressure = points[0]?.p ?? 0.5;
  points.forEach((point, index) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    // La presión se suaviza un poco: a saltos, el borde se ve dentado.
    pressure += (point.p - pressure) * 0.35;
    const gap = last ? Math.hypot(point.x - last.x, point.y - last.y) : Infinity;
    if (gap < apart && index < points.length - 1) return;
    const r = mmFor(widthOf(stroke, pressure) / 2, scale);
    path.moveTo(point.x + r, point.y);
    path.arc(point.x, point.y, r, 0, 2 * Math.PI);
    if (last && gap > 0) {
      const n = { x: -(point.y - last.y) / gap, y: (point.x - last.x) / gap };
      // Mismo sentido que el círculo, para que al llenar no queden huecos.
      path.moveTo(last.x - n.x * last.r, last.y - n.y * last.r);
      path.lineTo(point.x - n.x * r, point.y - n.y * r);
      path.lineTo(point.x + n.x * r, point.y + n.y * r);
      path.lineTo(last.x + n.x * last.r, last.y + n.y * last.r);
      path.closePath();
    }
    last = { x: point.x, y: point.y, r };
  });
  return path;
}

async function snapshotPng(
  svg: SVGSVGElement,
  strokes: readonly Stroke[],
  scale: number,
): Promise<Blob | null> {
  const serializer = new XMLSerializer();
  const markup = [...svg.childNodes].map((node) => serializer.serializeToString(node)).join("");
  // En la pantalla el plano es blanco sobre negro. La IA lo recibe como papel: tinta sobre blanco.
  const paper = document.createElement("span");
  paper.className = "lamina";
  document.body.append(paper);
  const styles = getComputedStyle(paper);
  const names = new Set(
    [...markup.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1] ?? ""),
  );
  names.add("--redline");
  const colours = Object.fromEntries(
    [...names].map((name) => [name, styles.getPropertyValue(name)] as const),
  );
  paper.remove();
  const frame = snapshotFrame(strokes, scale);
  const image = new Image(frame.width, frame.height);
  const source = toSnapshotSvg({ plan: markup, strokes, pxPerMm: scale, colours });
  const ready = new Promise<boolean>((resolve) => {
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
  if (!(await ready)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext("2d")?.drawImage(image, 0, 0, frame.width, frame.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
