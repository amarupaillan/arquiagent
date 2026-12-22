/** What a browser usually needs to give the drawing memory back. */
const WAIT_MS = 2000;

/**
 * Watches a canvas for the browser taking its drawing memory away. It often gives it back on its own
 * (an app that returns from the background), and sometimes never does: then somebody has to be told,
 * because the only thing on the screen is an empty area. Returns how to stop watching.
 */
export function watchLoss(
  canvas: EventTarget,
  options: {
    /** It is back: what was drawn in advance has to be drawn again. */
    readonly onBack: () => void;
    /** `true` when it did not come back in time; `false` if it does later. */
    readonly onStopped: (stopped: boolean) => void;
    /** Nobody is looking and the browser gives nothing back meanwhile, so that time does not count. */
    readonly hidden: () => boolean;
  },
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const wait = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (options.hidden()) return wait();
      stopped = true;
      options.onStopped(true);
    }, WAIT_MS);
  };
  const back = (): void => {
    clearTimeout(timer);
    options.onBack();
    if (stopped) options.onStopped(false);
    stopped = false;
  };
  canvas.addEventListener("webglcontextlost", wait);
  canvas.addEventListener("webglcontextrestored", back);
  return () => {
    clearTimeout(timer);
    canvas.removeEventListener("webglcontextlost", wait);
    canvas.removeEventListener("webglcontextrestored", back);
  };
}
