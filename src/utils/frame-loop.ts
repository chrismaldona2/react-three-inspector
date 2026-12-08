import type { Dispose } from "../internal-types";
import { once } from "./lifecycle";
import { errorMessage, warnOnce } from "./log";

/** @internal Runs once per animation frame with the current timestamp (ms). */
export type FrameTick = (now: number) => void;

const subscribers = new Set<FrameTick>();
let snapshot: FrameTick[] | null = null;
let rafId: number | null = null;

function schedule(): void {
  if (rafId === null) rafId = requestAnimationFrame(loop);
}

function cancelFrame(): void {
  if (rafId === null) return;
  cancelAnimationFrame(rafId);
  rafId = null;
}

function loop(now: number): void {
  rafId = null;

  // Iterate a snapshot so subscribing/unsuscribing mid-frame can't affect this pass
  const ticks = (snapshot ??= [...subscribers]);
  for (const tick of ticks) {
    // Skip if another callback removed it earlier in this frame
    if (!subscribers.has(tick)) continue;

    try {
      tick(now);
    } catch (error) {
      warnOnce(
        `frame subscriber error: ${errorMessage(error)}`,
        "frame-loop:error",
      );
    }
  }

  // No-op if a tick already subscribed and scheduled the next frame
  if (subscribers.size > 0) schedule();
}

/**
 * @internal Adds a callback to the shared `requestAnimationFrame` loop.
 * Callbacks are stored in a `Set`, so each subscription must pass a unique function reference.
 */
export function subscribeFrame(tick: FrameTick): Dispose {
  subscribers.add(tick);
  snapshot = null;
  schedule();

  return once(() => {
    subscribers.delete(tick);
    snapshot = null;
    if (subscribers.size === 0) cancelFrame();
  });
}

/** @internal Limits `fn` to run at most `fps` times per second. */
export function throttleTick(fn: () => void, fps: number): FrameTick {
  const interval = 1000 / fps;
  let nextAt = -Infinity;

  return (now) => {
    if (now < nextAt) return;
    // Advance from the previous slot to avoid drift, but resync if more than an interval behind
    nextAt = now - nextAt >= interval ? now + interval : nextAt + interval;
    fn();
  };
}

/** @internal Clears all subscribers and stops the loop. Used for test cleanup. */
export function resetFrameLoop(): void {
  subscribers.clear();
  snapshot = null;
  cancelFrame();
}
