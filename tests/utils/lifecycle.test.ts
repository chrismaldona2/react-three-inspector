import { describe, expect, it, vi } from "vitest";
import {
  disposeAll,
  once,
  whenLoaded,
  withRollback,
} from "../../src/utils/lifecycle";

describe("once", () => {
  it("invokes the wrapped function at most once", () => {
    const fn = vi.fn();
    const wrapped = once(fn);

    wrapped();
    wrapped();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does not retry if the callback throws", () => {
    const fn = vi.fn(() => {
      throw new Error("boom");
    });
    const wrapped = once(fn);

    expect(() => wrapped()).toThrow("boom");
    expect(() => wrapped()).not.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("withRollback", () => {
  it("returns the result and skips rollback when run succeeds", () => {
    const rollback = vi.fn();
    const result = withRollback(() => 42, rollback, "test");

    expect(result).toBe(42);
    expect(rollback).not.toHaveBeenCalled();
  });

  it("runs rollback and rethrows the original error when run throws", () => {
    const rollback = vi.fn();
    expect(() =>
      withRollback(
        () => {
          throw new Error("boom");
        },
        rollback,
        "test",
      ),
    ).toThrow("boom");
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  it("logs rollback errors without masking the original error", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cleanupErr = new Error("cleanup boom");

    expect(() =>
      withRollback(
        () => {
          throw new Error("original boom");
        },
        () => {
          throw cleanupErr;
        },
        "mount error",
      ),
    ).toThrow("original boom");

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.any(String), cleanupErr);
  });
});

describe("disposeAll", () => {
  it("runs in reverse order and empties the array", () => {
    const calls: string[] = [];
    const disposers = [
      () => calls.push("a"),
      () => calls.push("b"),
      () => calls.push("c"),
    ];
    disposeAll(disposers);
    expect(calls).toEqual(["c", "b", "a"]);
    expect(disposers).toHaveLength(0);
  });

  it("keeps going after an error, rethrows the first, and logs the rest", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: string[] = [];
    const first = new Error("c failed");
    const second = new Error("a failed");

    const disposers = [
      () => {
        calls.push("a");
        throw second;
      },
      () => calls.push("b"),
      () => {
        calls.push("c");
        throw first;
      },
    ];

    expect(() => disposeAll(disposers)).toThrow(first);
    expect(calls).toEqual(["c", "b", "a"]);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.any(String), second);
    expect(disposers).toHaveLength(0);
  });
});

describe("whenLoaded", () => {
  it("invokes onLoad when the promise resolves", async () => {
    const onLoad = vi.fn();
    whenLoaded(Promise.resolve("mod"), onLoad, "Failed:");

    await Promise.resolve();
    expect(onLoad).toHaveBeenCalledWith("mod");
  });

  it("skips onLoad if cancelled before resolution", async () => {
    let resolve!: (value: string) => void;
    const promise = new Promise<string>((r) => {
      resolve = r;
    });
    const onLoad = vi.fn();

    const cancel = whenLoaded(promise, onLoad, "Failed:");
    cancel();
    resolve("mod");

    await promise;
    expect(onLoad).not.toHaveBeenCalled();
  });

  it("logs errors on rejection unless cancelled first", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("import failed");

    whenLoaded(Promise.reject(err), vi.fn(), "Failed to load:");
    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("Failed to load:"),
        err,
      );
    });

    errorSpy.mockClear();

    let reject!: (reason: unknown) => void;
    const promise = new Promise<string>((_, r) => {
      reject = r;
    });
    const cancel = whenLoaded(promise, vi.fn(), "Failed to load:");
    cancel();
    reject(err);

    await Promise.resolve();
    await Promise.resolve();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
