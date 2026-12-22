import type { VoiceReason, VoiceSession } from "./engine.ts";
import type { Picked } from "./pick-engine.ts";

export type TalkState =
  | { phase: "ready" }
  | {
      phase: "listening";
      level: number;
      interim: string;
      /** Tocó en vez de mantener apretado: sigue escuchando hasta que toque de nuevo. */
      latched: boolean;
      /** Segundos que quedan, solo al final. */
      left: number | null;
    }
  | { phase: "understanding"; interim: string }
  /** Se entendió con dudas: lo revisa antes de mandar. */
  | { phase: "review"; text: string }
  | { phase: "failed"; reason: VoiceReason };

export interface TalkOptions {
  /** Elige el motor al empezar. `speechOff`: el dictado del iPad resultó apagado. */
  pick(speechOff: boolean): Picked;
  onText(text: string): void;
  onInterim?: ((text: string) => void) | undefined;
}

export const MAX_LISTEN_MS = 60_000;
/** Menos que esto es un toque; más, es mantener apretado. */
export const HOLD_MS = 350;
export const LOW_CONFIDENCE = 0.6;
const COUNTDOWN_S = 10;
/** Pasar el audio a texto puede demorar; más que esto, algo se cortó. */
const UNDERSTAND_MS = 30_000;

/**
 * Lógica del botón para hablar, sin React ni navegador. Sirve igual mantener apretado que tocar para
 * empezar y tocar para terminar: no hay que saber cuál de las dos es.
 */
export class TalkController {
  private state: TalkState = { phase: "ready" };
  private session: VoiceSession | null = null;
  /** Cambia con cada escucha: un aviso que llega tarde de una anterior se bota. */
  private turn = 0;
  private pressedAt: number | null = null;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private readonly listeners = new Set<() => void>();
  private speechOff = false;

  constructor(
    private options: TalkOptions,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Cambia a quién avisa sin cortar lo que está escuchando. */
  update(options: TalkOptions): void {
    this.options = options;
  }

  readonly getState = (): TalkState => this.state;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Bajó el dedo o la barra espaciadora. */
  press(): void {
    if (this.state.phase === "listening") {
      this.pressedAt = null;
      this.finish();
    } else if (this.state.phase === "ready" || this.state.phase === "failed") {
      this.pressedAt = this.now();
      this.listen();
    }
  }

  /** Soltó. Un toque corto deja escuchando; si mantuvo apretado, termina. */
  release(): void {
    const since = this.pressedAt;
    this.pressedAt = null;
    if (since === null || this.state.phase !== "listening") return;
    if (this.now() - since < HOLD_MS) this.set({ ...this.state, latched: true });
    else this.finish();
  }

  /** Teclado o lector de pantalla: una sola acción, sin soltar. */
  toggle(): void {
    this.press();
    if (this.state.phase === "listening") this.set({ ...this.state, latched: true });
    this.pressedAt = null;
  }

  /** Deja de escuchar y se queda con lo que alcanzó a oír. */
  finish(): void {
    if (this.state.phase !== "listening") return;
    this.clearTimers();
    this.set({ phase: "understanding", interim: this.state.interim });
    this.timers.push(setTimeout(() => this.fail("failed"), UNDERSTAND_MS));
    this.session?.stop();
  }

  /** Manda el texto que revisó. */
  send(text: string): void {
    if (this.state.phase !== "review") return;
    this.set({ phase: "ready" });
    if (text.trim() !== "") this.options.onText(text.trim());
  }

  /** Bota lo que haya y vuelve al principio. Suelta el micrófono. */
  reset(): void {
    this.end()?.cancel();
    this.pressedAt = null;
    this.set({ phase: "ready" });
  }

  private listen(): void {
    const picked = this.options.pick(this.speechOff);
    if (!picked.ok) {
      this.set({ phase: "failed", reason: picked.reason });
      return;
    }
    this.turn += 1;
    const mine = this.turn;
    const current = (tell: () => void): void => {
      if (mine === this.turn) tell();
    };
    this.set({ phase: "listening", level: 0, interim: "", latched: false, left: null });
    this.timers.push(
      setTimeout(() => this.finish(), MAX_LISTEN_MS),
      ...Array.from({ length: COUNTDOWN_S }, (_, index) =>
        setTimeout(
          () => this.state.phase === "listening" && this.set({ ...this.state, left: index + 1 }),
          MAX_LISTEN_MS - (index + 1) * 1000,
        ),
      ),
    );
    const session = picked.engine.start({
      onLevel: (level) =>
        current(() => {
          if (this.state.phase === "listening") this.set({ ...this.state, level });
        }),
      onInterim: (interim) =>
        current(() => {
          if (this.state.phase !== "listening" && this.state.phase !== "understanding") return;
          this.set({ ...this.state, interim });
          this.options.onInterim?.(interim);
        }),
      onResult: (text, confidence) => current(() => this.heard(text.trim(), confidence)),
      onError: (reason) => current(() => this.fail(reason)),
    });
    // Un motor puede fallar antes de volver de `start`.
    if (mine === this.turn) this.session = session;
  }

  private heard(text: string, confidence: number | null): void {
    if (text === "") {
      this.fail("silence");
      return;
    }
    // Se cortó solo mientras seguía apretando: puede faltar la mitad de la frase.
    const cut = this.state.phase === "listening" && this.pressedAt !== null;
    this.end();
    if (cut || (confidence !== null && confidence < LOW_CONFIDENCE)) {
      this.set({ phase: "review", text });
      return;
    }
    this.set({ phase: "ready" });
    this.options.onText(text);
  }

  private fail(reason: VoiceReason): void {
    // Con el dictado del iPad apagado, el próximo intento prueba grabando.
    if (reason === "dictation_off") this.speechOff = true;
    const heard = "interim" in this.state ? this.state.interim.trim() : "";
    this.end()?.cancel();
    // Lo que alcanzó a entender no se bota: lo revisa y lo manda.
    if (heard !== "") {
      this.set({ phase: "review", text: heard });
      return;
    }
    this.set({ phase: "failed", reason });
  }

  /** Cierra la escucha actual: nada de ella vuelve a contar. */
  private end(): VoiceSession | null {
    const { session } = this;
    this.session = null;
    this.turn += 1;
    this.clearTimers();
    return session;
  }

  private clearTimers(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  private set(state: TalkState): void {
    if (state.phase === "ready" && this.state.phase === "ready") return;
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
