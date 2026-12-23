import { createElement } from "react";
import { View } from "react-native";
import { memoryFiles } from "../logic/memory-files.ts";
import tokens from "../tokens.json";
import type { Platform } from "./types.ts";

/**
 * In a browser there is only the example: no camera, no sensors and nothing saved. It is for looking
 * at the screens, and the address picks what a phone would decide:
 * `?permiso=ask|denied`, `?letra=3`, `?corte=38`, `?uploads=off`, `?dudosa`.
 */
const asked = new URLSearchParams(window.location.search);
const letter = Number(asked.get("letra") ?? 1);
let kept: Record<string, unknown> = {};

export const platform: Platform = {
  files: memoryFiles(),
  settings: {
    read: async () => kept,
    write: async (all) => {
      kept = all;
    },
  },
  Camera: ({ width, height }) => createElement(View, { style: { width, height } }),
  speaker: {
    speak(text) {
      const said = new SpeechSynthesisUtterance(text);
      said.lang = "es-CL";
      window.speechSynthesis.speak(said);
    },
    stop: () => window.speechSynthesis.cancel(),
  },
  permission: async () => (asked.get("permiso") === "denied" ? "denied" : "ask"),
  askPermission: async () => "denied",
  openSettings: () => {},
  watchMotion(heard) {
    heard(null);
    return () => {};
  },
  buzz: () => {},
  watchSignal(heard) {
    const tell = () => heard(navigator.onLine);
    tell();
    window.addEventListener("online", tell);
    window.addEventListener("offline", tell);
    return () => {
      window.removeEventListener("online", tell);
      window.removeEventListener("offline", tell);
    };
  },
  newId: () => crypto.randomUUID(),
  useAwake: () => {},
  useInsets: () => ({ top: tokens.espacio.segura_arriba, bottom: tokens.espacio.segura_abajo }),
  useLetterScale: () => letter,
  letterZoom: letter,
  doubtful: asked.has("dudosa"),
  uploadsOff: asked.get("uploads") === "off",
  ...(asked.has("corte") && { cutAfter: Number(asked.get("corte")) }),
};
