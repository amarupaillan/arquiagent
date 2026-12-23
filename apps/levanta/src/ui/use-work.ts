import { useCallback, useEffect, useRef, useState } from "react";
import type { Rooms } from "../logic/rooms.ts";
import { type Backend, BackendError, type Outcome, uploadPhotos } from "../logic/upload.ts";
import { platform } from "../platform";
import type { Work } from "../screens/Building.tsx";

/** How often it asks for the 3D, in milliseconds. */
const ASK_EVERY = 1_500;
const STOPPED: Record<Exclude<Outcome, "done" | "stopped">, Work> = {
  network: { step: "waiting_signal" },
  session: { step: "session_over" },
  refused: { step: "refused" },
};
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Sends the photos of the room that is waiting and asks for its 3D, whatever screen there is. It goes
 * on by itself when the signal comes back.
 */
export function useWork(
  rooms: Rooms,
  backendOf: (room: string) => Backend | null,
  onReady: (room: string) => void,
) {
  const room = rooms.working();
  const [work, setWork] = useState<Work>({ step: "photos" });
  const [attempt, setAttempt] = useState(0);
  const calls = useRef({ backendOf, onReady });
  calls.current = { backendOf, onReady };
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const { id, phase } = room ?? {};

  useEffect(() => {
    const start = id && rooms.get(id);
    const backend = id && calls.current.backendOf(id);
    if (!start || !backend) return;
    let gone = false;
    const stop = (why: Exclude<Outcome, "done" | "stopped">) => !gone && setWork(STOPPED[why]);

    const send = async () => {
      setWork({ step: "photos" });
      const { outcome } = await uploadPhotos(start, {
        backend,
        read: async (file) =>
          rooms.isExample(id) ? new Uint8Array() : platform.files.read(id, file),
        // Only what it knows about: a measure written down meanwhile stays.
        save: ({ photos, phase }) => {
          const up = new Set(photos.filter(({ uploaded }) => uploaded).map((one) => one.id));
          return rooms.update(id, (now) => ({
            ...now,
            phase,
            photos: now.photos.map((one) => ({ ...one, uploaded: up.has(one.id) })),
          }));
        },
        wait,
        stopped: () => gone,
      });
      if (outcome !== "done" && outcome !== "stopped") stop(outcome);
    };
    const ask = async () => {
      setWork({ step: "shape" });
      while (!gone) {
        const progress = await backend.progress(start.scan);
        if (gone) return;
        if (progress.step === "failed") {
          return rooms.update(id, (now) => ({ ...now, phase: "failed", failure: progress.code }));
        }
        if (progress.step === "ready") {
          await rooms.update(id, (now) => ({
            ...now,
            phase: "ready",
            result: progress.result,
            // Points of another geometry mean nothing in this one.
            shape_seen: false,
            references: [],
            history: [],
            pending: null,
          }));
          return calls.current.onReady(id);
        }
        setWork({ step: progress.step });
        await wait(ASK_EVERY);
      }
    };
    void (phase === "sending" ? send() : ask()).catch((error: unknown) =>
      stop(error instanceof BackendError ? error.kind : "refused"),
    );
    return () => {
      gone = true;
    };
  }, [attempt, id, phase, rooms]);

  // The signal came back: from the photo that was missing.
  const waiting = work.step === "waiting_signal";
  useEffect(() => {
    if (!waiting) return;
    let first = true;
    return platform.watchSignal((online) => {
      if (online && !first) retry();
      first = false;
    });
  }, [retry, waiting]);

  return { work: phase === undefined ? null : work, retry };
}
