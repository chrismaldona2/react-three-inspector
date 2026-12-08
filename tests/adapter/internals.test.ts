import { describe, expect, it } from "vitest";
import {
  UnsupportedThreeError,
  applyNumberLimits,
  assertRuntimeGroup,
} from "../../src/adapter/internals";
import type { InspectorGroup } from "../../src/internal-types";

describe("versioned internal errors", () => {
  it.each([
    ["empty object", {}],
    [
      "missing paramList",
      { objects: [], parameters: { groups: [], hide() {} } },
    ],
    [
      "missing parameters",
      { objects: [], paramList: { remove() {}, parent: null } },
    ],
    [
      "malformed entries",
      {
        objects: [1],
        paramList: { remove() {}, parent: null },
        parameters: { groups: [], hide() {} },
      },
    ],
  ])("assertRuntimeGroup throws for %s", (_label, fake) => {
    expect(() => assertRuntimeGroup(fake as InspectorGroup)).toThrow(
      UnsupportedThreeError,
    );
  });

  it("applyNumberLimits throws when the editor has no HTMLInputElement", () => {
    expect(() => applyNumberLimits({}, { min: 0 })).toThrow(
      UnsupportedThreeError,
    );
    expect(() => applyNumberLimits({ input: {} }, { max: 1 })).toThrow(
      UnsupportedThreeError,
    );
    expect(() => applyNumberLimits(null, { step: 1 })).toThrow(
      UnsupportedThreeError,
    );
  });

  it("applyNumberLimits is a no-op without limits", () => {
    expect(() => applyNumberLimits({}, {})).not.toThrow();
  });
});
