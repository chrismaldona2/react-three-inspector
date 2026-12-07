import type { Dispose } from "../internal-types";
import { once } from "./lifecycle";
import { warnOnce } from "./log";

/** @internal Runs once per animation frame with the current timestamp (ms). */
export type FrameTick = (now: number) => void;

const subscribers = new Set<FrameTick>();
let rafId: number | null = null;

function loop(now: number): void {
  rafId = null;

  for (const tick of [...subscribers]) {
    // Skip if another callback removed it earlier in this frame
    if (!subscribers.has(tick)) continue;

    try {
      tick(now);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      warnOnce(`frame subscriber error: ${detail}`);
    }
  }

  if (subscribers.size > 0 && rafId === null) {
    rafId = requestAnimationFrame(loop);
  }
}

/** @internal Adds a callback to the shared `requestAnimationFrame` loop. */
export function subscribeFrame(tick: FrameTick): Dispose {
  subscribers.add(tick);
  if (rafId === null) {
    rafId = requestAnimationFrame(loop);
  }

  return once(() => {
    subscribers.delete(tick);
    if (subscribers.size === 0 && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  });
}

/** @internal Limits `fn` to run at most `fps` times per second. */
export function throttleTick(fn: () => void, fps: number): FrameTick {
  const interval = 1000 / fps;
  let nextAt = -Infinity;

  return (now) => {
    if (now < nextAt) return;
    nextAt = now - nextAt >= interval ? now + interval : nextAt + interval;
    fn();
  };
}

/** @internal Clears all subscribers and stops the loop. Used for test cleanup. */
export function resetFrameLoop(): void {
  subscribers.clear();
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}
