import { createContext, useContext, useEffect } from "react";

export interface AppState {
  /** Says a phrase out loud, unless the voice is off or a screen reader is on. */
  say(text: string): void;
  voiceOn: boolean;
  toggleVoice(): void;
  /** Very large letters: the screens change shape. */
  large: boolean;
  still: boolean;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (!app) throw new Error("outside the app");
  return app;
}

/** Says it when it appears and when it changes. */
export function useSay(text: string | null): void {
  const { say } = useApp();
  useEffect(() => {
    if (text) say(text);
  }, [say, text]);
}
