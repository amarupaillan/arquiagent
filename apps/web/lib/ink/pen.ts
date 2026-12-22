import type { Pt } from "./geometry";
import { type InkReading, readInk } from "./recognise";
import {
  GROUP_GAP_MS,
  type InkPoint,
  type InkPointer,
  type Matrix,
  pxPerMm,
  screenToPlan,
  type Stroke,
} from "./strokes";
import type { InkDoc } from "./targets";

/** Pausa con el lápiz arriba antes de leer. */
export const READ_DELAY_MS = GROUP_GAP_MS;
/** Después de levantar el lápiz, la palma sigue apoyada un momento (probado en el spike S2). */
export const PALM_WINDOW_MS = 800;
/** Lo que tarda en desvanecerse un trazo entendido. */
export const FADE_MS = 700;

/** Un evento de puntero, sin DOM. `x` e `y` en px de la ventana (`clientX`, `clientY`). */
export interface PenInput {
  id: number;
  type: string;
  x: number;
  y: number;
  pressure: number;
  t: number;
  button?: number;
}

/** `ink`: dibuja. `pass`: sigue su camino (mover el plano, tocar algo). `block`: es la palma. */
export type PenRoute = "ink" | "pass" | "block";

export interface InkMark {
  stroke: Stroke;
  /** Zoom con que se dibujó: con él se mide el temblor, aunque después cambie. */
  pxPerMm: number;
  /** Ya se leyó y sigue a la vista, esperando respuesta. */
  read: boolean;
  /** Desde cuándo se está desvaneciendo. */
  fadeFrom: number | null;
}

export interface PenSettings {
  doc: InkDoc;
  /** `draw`: también dibuja el mouse. El lápiz dibuja siempre. */
  mode: "view" | "draw";
  disabled: boolean;
}

interface PenHooks {
  /** Matriz plano → ventana de ahora (`getScreenCTM`). null: el plano no se ve. */
  matrix: () => Matrix | null;
  now: () => number;
  onReading: (reading: InkReading) => void;
  /** Trazos a la vista, sin contar los que se están yendo. */
  onChange: (strokes: readonly Stroke[]) => void;
  /** Hay algo nuevo que pintar. */
  onPaint?: () => void;
}

interface Live {
  id: number;
  type: InkPointer;
  matrix: Matrix;
  points: InkPoint[];
}

/**
 * La mano sobre el plano, sin React ni DOM: decide quién dibuja, guarda los trazos en milímetros,
 * espera la pausa y los manda a leer. Nada de esto pasa por el estado de React: a 240 puntos por
 * segundo, la tinta no puede esperar a que se redibuje la página.
 */
export class PenController {
  private readonly hooks: PenHooks;
  private settings: PenSettings | null = null;
  private current: Live | null = null;
  private marks: InkMark[] = [];
  private lastPenAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly fading = new Set<ReturnType<typeof setTimeout>>();
  private count = 0;
  private ahead: Pt[] = [];

  constructor(hooks: PenHooks) {
    this.hooks = hooks;
  }

  configure(settings: PenSettings): void {
    const wasDisabled = this.settings?.disabled ?? false;
    this.settings = settings;
    if (settings.disabled && this.current) this.cancel(this.current.id);
    // Lo que se dibujó justo antes de la pausa se lee al volver, no mientras tanto.
    if (settings.disabled) this.stopTimer();
    else if (wasDisabled && this.hasFresh()) this.startTimer();
  }

  /** ¿El lápiz dibuja ahora? Si no, se comporta como un dedo. */
  get enabled(): boolean {
    return this.settings !== null && !this.settings.disabled;
  }

  /** Trazo en curso, o null. */
  get live(): readonly InkPoint[] | null {
    return this.current?.points ?? null;
  }

  get pointer(): InkPointer | null {
    return this.current?.type ?? null;
  }

  get pointerId(): number | null {
    return this.current?.id ?? null;
  }

  /** Hacia dónde va el lápiz según el navegador. Solo se pinta: nunca se guarda. */
  get predicted(): readonly Pt[] {
    return this.ahead;
  }

  get drawn(): readonly InkMark[] {
    return this.marks;
  }

  /** ¿Hay que impedir que un toque mueva el plano? Con el lápiz apoyado o recién levantado, sí. */
  blocksTouch(): boolean {
    if (this.current?.type === "pen") return true;
    return this.lastPenAt !== null && this.hooks.now() - this.lastPenAt < PALM_WINDOW_MS;
  }

  down(input: PenInput): PenRoute {
    if (!this.settings || this.settings.disabled) return "pass";
    if (input.type === "touch") return this.blocksTouch() ? "block" : "pass";
    const draws =
      input.type === "pen" ||
      (input.type === "mouse" && this.settings.mode === "draw" && (input.button ?? 0) === 0);
    if (!draws || (this.current?.type === "pen" && input.type === "mouse")) return "pass";
    const matrix = this.hooks.matrix();
    if (!matrix || !(pxPerMm(matrix) > 0)) return "pass";
    // Un trazo que nunca terminó (se perdió el aviso) no puede mezclarse con este.
    if (this.current) this.cancel(this.current.id);
    this.stopTimer();
    this.current = { id: input.id, type: input.type as InkPointer, matrix, points: [] };
    this.append([input]);
    return "ink";
  }

  /** `events`: todos los puntos desde el aviso anterior; `predicted`: los que el navegador adivina. */
  move(events: readonly PenInput[], predicted: readonly PenInput[]): void {
    const id = events[0]?.id;
    if (!this.current || this.current.id !== id) return;
    const { matrix } = this.current;
    this.append(events);
    this.ahead = predicted.map((p) => screenToPlan(matrix, p));
    this.hooks.onPaint?.();
  }

  up(input: PenInput): void {
    const live = this.current;
    if (!live || live.id !== input.id) return;
    this.append([input]);
    this.release(live);
    this.count += 1;
    this.marks.push({
      stroke: { id: `ink-${this.count}`, points: live.points, pointer: live.type },
      pxPerMm: pxPerMm(live.matrix),
      read: false,
      fadeFrom: null,
    });
    this.startTimer();
    this.changed();
  }

  /** El sistema se quedó con el puntero (un gesto, una llamada): ese trazo no cuenta. */
  cancel(id: number): void {
    const live = this.current;
    if (!live || live.id !== id) return;
    this.release(live);
    if (this.hasFresh()) this.startTimer();
    this.hooks.onPaint?.();
  }

  /** Borra el último trazo. false: no había ninguno. */
  undo(): boolean {
    const last = this.marks.findLast((mark) => mark.fadeFrom === null);
    if (!last) return false;
    this.marks = this.marks.filter((mark) => mark !== last);
    this.stopTimer();
    if (!this.current && this.hasFresh()) this.startTimer();
    this.changed();
    return true;
  }

  /**
   * Lee ya lo que esperaba la pausa: la persona se va del plano. true: quedó una marca sin entender, a
   * la vista, y hay que responderla antes de irse.
   */
  finish(): boolean {
    if (this.timer === null) return false;
    this.stopTimer();
    const before = this.marks.filter((mark) => mark.read).length;
    this.readFresh();
    return this.marks.filter((mark) => mark.read && mark.fadeFrom === null).length > before;
  }

  /** Desvanece trazos ya resueltos; sin lista, todos los que ya se leyeron. */
  dismiss(strokes?: readonly Stroke[]): void {
    const ids = strokes ? new Set(strokes.map((stroke) => stroke.id)) : null;
    const gone = this.marks.filter(
      (mark) => mark.fadeFrom === null && (ids ? ids.has(mark.stroke.id) : mark.read),
    );
    if (gone.length === 0) return;
    const from = this.hooks.now();
    for (const mark of gone) mark.fadeFrom = from;
    const timer = setTimeout(() => {
      this.fading.delete(timer);
      this.marks = this.marks.filter((mark) => !gone.includes(mark));
      this.hooks.onPaint?.();
    }, FADE_MS);
    this.fading.add(timer);
    this.changed();
  }

  dispose(): void {
    this.stopTimer();
    for (const timer of this.fading) clearTimeout(timer);
    this.fading.clear();
    this.current = null;
    this.settings = null;
    if (this.marks.length > 0) this.hooks.onChange([]);
    this.marks = [];
  }

  private append(inputs: readonly PenInput[]): void {
    const live = this.current;
    if (!live) return;
    for (const input of inputs) {
      const at = screenToPlan(live.matrix, input);
      const last = live.points.at(-1);
      if (last && last.x === at.x && last.y === at.y) continue;
      // El mouse no tiene presión: algunos navegadores mandan 0.
      const p = input.pressure > 0 ? Math.min(1, input.pressure) : 0.5;
      live.points.push({ ...at, p: live.type === "pen" ? input.pressure : p, t: input.t });
    }
    this.hooks.onPaint?.();
  }

  private release(live: Live): void {
    this.current = null;
    this.ahead = [];
    if (live.type === "pen") this.lastPenAt = this.hooks.now();
  }

  private hasFresh(): boolean {
    return this.marks.some((mark) => !mark.read && mark.fadeFrom === null);
  }

  private startTimer(): void {
    this.stopTimer();
    if (!this.enabled) return;
    this.timer = setTimeout(() => this.readFresh(), READ_DELAY_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private readFresh(): void {
    this.timer = null;
    const { settings } = this;
    if (!settings || this.current) return;
    const fresh = this.marks.filter((mark) => !mark.read && mark.fadeFrom === null);
    const scale = fresh.at(-1)?.pxPerMm;
    if (scale === undefined) return;
    for (const mark of fresh) mark.read = true;
    const strokes = fresh.map((mark) => mark.stroke);
    // La pausa ya la midió el reloj de aquí: lo que llegó junto se lee junto.
    const readings = readInk(strokes, settings.doc, { pxPerMm: scale, gapMs: Infinity });
    const kept = new Set(readings.flatMap((reading) => reading.strokes));
    const done = readings
      .filter(({ result }) => result.kind === "command" || result.kind === "select")
      .flatMap((reading) => reading.strokes);
    // Los puntos sueltos no son nada: se van solos.
    this.dismiss([...done, ...strokes.filter((stroke) => !kept.has(stroke))]);
    for (const reading of readings) this.hooks.onReading(reading);
  }

  private changed(): void {
    this.hooks.onChange(
      this.marks.filter((mark) => mark.fadeFrom === null).map((mark) => mark.stroke),
    );
    this.hooks.onPaint?.();
  }
}
