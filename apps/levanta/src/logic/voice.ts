import { spoken } from "./phrases.ts";

/** The same phrase is not said again before this, in milliseconds. */
export const REPEAT_AFTER = 8_000;

export interface Speaker {
  speak(text: string): void;
  stop(): void;
}

/** One voice for the whole app: never over itself, and silent when it should be. */
export class Voice {
  private readonly said = new Map<string, number>();
  private readonly speaker: Speaker;
  private readonly now: () => number;
  on = true;
  /** VoiceOver or TalkBack read the screen: two voices at once are none. */
  screenReader = false;

  constructor(speaker: Speaker, now: () => number) {
    this.speaker = speaker;
    this.now = now;
  }

  say(text: string): void {
    if (!this.on || this.screenReader || text === "") return;
    const now = this.now();
    if (now - (this.said.get(text) ?? -Infinity) < REPEAT_AFTER) return;
    this.said.set(text, now);
    this.speaker.stop();
    this.speaker.speak(spoken(text));
  }

  /** Any touch does this. */
  hush(): void {
    this.speaker.stop();
  }

  toggle(): boolean {
    this.on = !this.on;
    if (!this.on) this.speaker.stop();
    return this.on;
  }
}
