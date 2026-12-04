import { describe, expect, it, vi } from "vitest";
import { disposeAll, once, withRollback } from "../../src/utils/lifecycle";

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
