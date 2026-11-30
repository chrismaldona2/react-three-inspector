import { describe, expect, it } from "vitest";
import { depsKey } from "../../src/utils/deps-key";

describe("depsKey", () => {
  it("returns empty string for empty deps", () => {
    expect(depsKey([])).toBe("");
  });

  it("distinguishes primitives and edge values", () => {
    expect(depsKey([1])).not.toBe(depsKey(["1"]));
    expect(depsKey([null])).not.toBe(depsKey([undefined]));
    expect(depsKey([0])).not.toBe(depsKey([-0]));
    expect(depsKey([NaN])).toBe(depsKey([NaN]));
    expect(depsKey([true])).not.toBe(depsKey(["true"]));
  });

  it("produces stable keys for identical object and function references", () => {
    const obj = { a: 1 };
    const fn = () => {};
    expect(depsKey([obj, fn])).toBe(depsKey([obj, fn]));
  });

  it("produces different keys for distinct object references with identical shape", () => {
    expect(depsKey([{ a: 1 }])).not.toBe(depsKey([{ a: 1 }]));
  });

  it("handles symbols without throwing and distinguishes unique symbols", () => {
    const s1 = Symbol("a");
    const s2 = Symbol("a");
    expect(depsKey([s1])).toBe(depsKey([s1]));
    expect(depsKey([s1])).not.toBe(depsKey([s2]));
  });

  it("is sensitive to order and length", () => {
    expect(depsKey([1, 2])).not.toBe(depsKey([2, 1]));
    expect(depsKey([1])).not.toBe(depsKey([1, undefined]));
  });
});
