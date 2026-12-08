import { describe, expect, it } from "vitest";
import {
  actionOf,
  findNode,
  isActionConfig,
  isActionNode,
  isControlledNode,
  isControlNode,
  isEnabled,
  isFolderNode,
  isTargetNode,
} from "../../src/core/schema";
import type { Schema } from "../../src/types";

describe("schema node guards", () => {
  it("classifies folders, actions, and controls", () => {
    const folder = { isFolder: true as const, children: {} };
    const action = () => {};
    const actionConfig = { onClick: () => {}, enabled: false };
    const targetNode = { target: {} };
    const controlledNode = { value: 1 };

    expect(isFolderNode(folder)).toBe(true);
    expect(isFolderNode(targetNode)).toBe(false);
    expect(isFolderNode(actionConfig)).toBe(false);

    expect(isControlNode(targetNode)).toBe(true);
    expect(isControlNode(controlledNode)).toBe(true);
    expect(isControlNode(folder)).toBe(false);
    expect(isControlNode(action)).toBe(false);
    expect(isControlNode(actionConfig)).toBe(false);
    expect(isControlNode(undefined)).toBe(false);
    expect(isControlNode({})).toBe(false);

    expect(isActionConfig(actionConfig)).toBe(true);
    expect(isActionConfig(action)).toBe(false);
    expect(isActionConfig(targetNode)).toBe(false);
    expect(isActionConfig(undefined)).toBe(false);
    expect(isActionConfig({ onClick: "x" })).toBe(false);

    expect(isActionNode(action)).toBe(true);
    expect(isActionNode(actionConfig)).toBe(true);
    expect(isActionNode(folder)).toBe(false);
    expect(isActionNode(targetNode)).toBe(false);
    expect(isActionNode(undefined)).toBe(false);

    expect(actionOf(action)).toBe(action);
    expect(actionOf(actionConfig)).toBe(actionConfig.onClick);

    expect(isTargetNode(targetNode)).toBe(true);
    expect(isControlledNode(targetNode)).toBe(false);
    expect(isControlledNode(controlledNode)).toBe(true);
    expect(isTargetNode(controlledNode)).toBe(false);
  });
});

describe("findNode", () => {
  const leaf = { value: 1 };
  const schema: Schema = {
    top: leaf,
    group: {
      isFolder: true,
      children: {
        nested: leaf,
      },
    },
  };

  it("finds top-level and nested nodes", () => {
    expect(findNode(schema, ["top"])).toBe(leaf);
    expect(findNode(schema, ["group", "nested"])).toBe(leaf);
  });

  it("returns undefined for missing keys, non-folder traversal, and prototype keys", () => {
    expect(findNode(schema, ["missing"])).toBeUndefined();
    expect(findNode(schema, ["top", "deeper"])).toBeUndefined();
    expect(findNode(schema, ["toString"])).toBeUndefined();
  });
});

describe("isEnabled", () => {
  it("defaults to true and respects explicit enabled: false across node kinds", () => {
    expect(isEnabled(() => {})).toBe(true);
    expect(isEnabled({ onClick: () => {} })).toBe(true);
    expect(isEnabled({ onClick: () => {}, enabled: false })).toBe(false);

    expect(isEnabled({ value: 1 })).toBe(true);
    expect(isEnabled({ value: 1, enabled: false })).toBe(false);

    expect(isEnabled({ isFolder: true, children: {} })).toBe(true);
    expect(
      isEnabled({ isFolder: true, children: {}, options: { enabled: false } }),
    ).toBe(false);
  });

  it("treats null, false, and undefined entries as disabled", () => {
    expect(isEnabled(null)).toBe(false);
    expect(isEnabled(false)).toBe(false);
    expect(isEnabled(undefined)).toBe(false);
  });
});
