import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetFrameLoop,
  subscribeFrame,
  throttleTick,
} from "../../src/utils/frame-loop";

describe("subscribeFrame", () => {
  let rafSpy: ReturnType<typeof vi.spyOn>;
  let cafSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    rafSpy = vi.spyOn(globalThis, "requestAnimationFrame");
    cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetFrameLoop();
    vi.useRealTimers();
  });

  it("starts on the first subscriber and stops when the last one leaves", () => {
    const tick = vi.fn();
    expect(rafSpy).not.toHaveBeenCalled();

    const dispose = subscribeFrame(tick);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersToNextFrame();
    expect(tick).toHaveBeenCalledTimes(1);
    expect(rafSpy).toHaveBeenCalledTimes(2);

    dispose();
    expect(cafSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersToNextFrame();
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("shares one rAF loop across multiple subscribers", () => {
    const a = vi.fn();
    const b = vi.fn();

    const disposeA = subscribeFrame(a);
    const disposeB = subscribeFrame(b);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersToNextFrame();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);

    // Removing one keeps the loop running for the other
    disposeA();
    expect(cafSpy).not.toHaveBeenCalled();

    vi.advanceTimersToNextFrame();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);

    disposeB();
    expect(cafSpy).toHaveBeenCalledTimes(1);
  });

  it("ignores repeated dispose calls and works after re-subscribing", () => {
    const tick = vi.fn();

    const first = subscribeFrame(tick);
    first();
    first();

    const second = subscribeFrame(tick);
    vi.advanceTimersToNextFrame();
    expect(tick).toHaveBeenCalledTimes(1);

    second();
    vi.advanceTimersToNextFrame();
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("skips a subscriber removed during the same frame", () => {
    const b = vi.fn();
    let disposeB: () => void = () => {};

    const disposeA = subscribeFrame(() => {
      disposeB();
    });
    disposeB = subscribeFrame(b);

    vi.advanceTimersToNextFrame();
    expect(b).not.toHaveBeenCalled();

    disposeA();
  });

  it("allows a subscriber to unsubscribe itself during a frame", () => {
    let dispose = () => {};
    const tick = vi.fn(() => dispose());

    dispose = subscribeFrame(tick);

    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();

    expect(tick).toHaveBeenCalledTimes(1);
    expect(cafSpy).not.toHaveBeenCalled(); // Stopped cleanly without scheduling another frame
  });

  it("starts a subscriber added during a frame on the next frame", () => {
    const added = vi.fn();
    let subscribed = false;
    let disposeAdded = () => {};

    const disposeFirst = subscribeFrame(() => {
      if (subscribed) return;
      subscribed = true;
      disposeAdded = subscribeFrame(added);
    });

    vi.advanceTimersToNextFrame();
    expect(added).not.toHaveBeenCalled();

    vi.advanceTimersToNextFrame();
    expect(added).toHaveBeenCalledTimes(1);

    disposeFirst();
    disposeAdded();
  });

  it("keeps running other subscribers if one throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bad = vi.fn(() => {
      throw new Error("boom");
    });
    const good = vi.fn();

    const disposeBad = subscribeFrame(bad);
    const disposeGood = subscribeFrame(good);

    vi.advanceTimersToNextFrame();
    expect(good).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);

    // Same error on the next frame shouldn't spam the console
    vi.advanceTimersToNextFrame();
    expect(good).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);

    disposeBad();
    disposeGood();
  });
});

describe("throttleTick", () => {
  it("runs on the first tick and waits for the interval before running again", () => {
    const fn = vi.fn();
    const tick = throttleTick(fn, 10); // 100ms interval

    tick(0);
    expect(fn).toHaveBeenCalledTimes(1);

    tick(50);
    tick(99);
    expect(fn).toHaveBeenCalledTimes(1);

    tick(100);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not fire extra ticks after a long pause", () => {
    const fn = vi.fn();
    const tick = throttleTick(fn, 10); // 100ms interval

    tick(0);
    expect(fn).toHaveBeenCalledTimes(1);

    // 5 second pause
    tick(5000);
    expect(fn).toHaveBeenCalledTimes(2);

    // Next tick 50ms later should still wait until 5100ms
    tick(5050);
    expect(fn).toHaveBeenCalledTimes(2);

    tick(5100);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("keeps a steady average rate with jittered 60Hz frames", () => {
    const fn = vi.fn();
    const tick = throttleTick(fn, 30);

    // Vary jitter across even frames so some land slightly early and some slightly late
    for (let i = 0; i < 60; i++) {
      const jitter = i % 3 === 0 ? 0.8 : -0.8;
      tick(i * (1000 / 60) + jitter);
    }

    expect(fn).toHaveBeenCalledTimes(30);
  });
});
