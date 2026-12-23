import type { ComponentType, Ref } from "react";
import type { MotionSample } from "../logic/motion.ts";
import type { Grey } from "../logic/quality.ts";
import type { Speaker } from "../logic/voice.ts";

/** One folder per room: its photos and `room.json`. */
export interface Files {
  rooms(): Promise<string[]>;
  names(room: string): Promise<string[]>;
  /** `copy`: what was being written when the app closed. */
  readText(room: string, copy?: boolean): Promise<string>;
  /** Puts the copy in the place of a room that is missing. */
  restore(room: string): Promise<void>;
  /** Never half written: closing the app halfway leaves the one from before, or a whole copy. */
  writeText(room: string, text: string): Promise<void>;
  read(room: string, file: string): Promise<Uint8Array>;
  write(room: string, file: string, bytes: Uint8Array): Promise<void>;
  remove(room: string, file: string): Promise<void>;
  /** For showing it. null: there is no file, only a drawing. */
  uri(room: string, file: string): string | null;
  /** Bytes left on the phone. */
  free(): number;
}

/** A photo that was taken and is not kept yet. */
export interface Shot {
  grey: Grey;
  /** Upright, small and without location: what is kept. */
  jpeg(): Promise<Uint8Array>;
  drop(): void;
}

export interface CameraHandle {
  shoot(): Promise<Shot>;
}

export interface CameraProps {
  ref: Ref<CameraHandle>;
  width: number;
  height: number;
  /** The camera stopped working: another app has it, or it never started. */
  onCut(): void;
}

export type Permission = "granted" | "ask" | "denied";

export interface Platform {
  files: Files;
  speaker: Speaker;
  Camera: ComponentType<CameraProps>;
  permission(): Promise<Permission>;
  askPermission(): Promise<Permission>;
  openSettings(): void;
  /** Calls with null once if the phone has no gyroscope. Returns how to stop. */
  watchMotion(heard: (sample: MotionSample | null) => void): () => void;
  buzz(): void;
  /** Calls now and on every change. */
  watchSignal(heard: (online: boolean) => void): () => void;
  newId(): string;
  /** Small things that are not of a room, such as whether the voice is on. */
  settings: {
    read(): Promise<Record<string, unknown>>;
    write(all: Record<string, unknown>): Promise<void>;
  };
  useAwake(): void;
  useInsets(): { top: number; bottom: number };
  /** How much larger the person has the system's letters. */
  useLetterScale(): number;
  /** What the app itself has to multiply letters by: phones already do it. */
  letterZoom: number;
  /** Only for looking at the example in a browser: the signal goes away after this many photos. */
  cutAfter?: number;
  /** Also only there: the example as if uploading were turned off. */
  uploadsOff?: boolean;
  /** And the example with warnings about its shape. */
  doubtful?: boolean;
}
