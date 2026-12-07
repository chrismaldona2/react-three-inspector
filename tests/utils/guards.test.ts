import { describe, expect, it } from "vitest";
import {
  actionOf,
  isActionConfig,
  isActionNode,
  isChoice,
  isColor,
  isControlledNode,
  isControlNode,
  isFolderNode,
  isHexColorString,
  isRecord,
  isRgb,
  isTargetNode,
  isVector,
  isWebGPURenderer,
} from "../../src/utils/guards";
import type { SchemaNode } from "../../src/types";

describe("guards", () => {
  it("isRecord", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord("str")).toBe(false);
    expect(isRecord(42)).toBe(false);
  });

  it("isChoice", () => {
    expect(isChoice("a")).toBe(true);
    expect(isChoice(1)).toBe(true);
    expect(isChoice(false)).toBe(true);
    expect(isChoice({})).toBe(false);
    expect(isChoice(null)).toBe(false);
  });

  it("isHexColorString", () => {
    expect(isHexColorString("#fff")).toBe(true);
    expect(isHexColorString("#09aF3c")).toBe(true);
    expect(isHexColorString("#ff00ff")).toBe(true);
    expect(isHexColorString("ff00ff")).toBe(false);
    expect(isHexColorString("#1234")).toBe(false);
    expect(isHexColorString("#12345678")).toBe(false);
    expect(isHexColorString("#ggg")).toBe(false);
    expect(isHexColorString(0xff0000)).toBe(false);
  });

  it("isColor vs isRgb", () => {
    const threeColor = { isColor: true, r: 1, g: 0, b: 0 };
    const plainRgb = { r: 1, g: 0.5, b: 0 };

    expect(isColor(threeColor)).toBe(true);
    expect(isRgb(threeColor)).toBe(false);

    expect(isColor(plainRgb)).toBe(false);
    expect(isRgb(plainRgb)).toBe(true);

    expect(isRgb({ r: 1, g: 0 })).toBe(false);
    expect(isRgb({ r: "1", g: 0, b: 0 })).toBe(false);
  });

  it("isVector accepts 2D/3D/4D vectors and rejects Quaternions", () => {
    expect(isVector({ x: 1, y: 2 })).toBe(true);
    expect(isVector({ x: 1, y: 2, z: 3 })).toBe(true);
    expect(isVector({ x: 1, y: 2, z: 3, w: 4 })).toBe(true);

    expect(isVector({ x: 0, y: 0, z: 0, w: 1, isQuaternion: true })).toBe(
      false,
    );
    expect(isVector({ x: 1 })).toBe(false);
    expect(isVector({ x: 1, y: 2, z: "3" })).toBe(false);
  });

  it("isVector treats explicit undefined z/w as absent, matching VectorLike", () => {
    expect(isVector({ x: 1, y: 2, z: undefined })).toBe(true);
    expect(isVector({ x: 1, y: 2, w: undefined })).toBe(true);
    expect(isVector({ x: 1, y: 2, z: undefined, w: undefined })).toBe(true);
    expect(isVector({ x: 1, y: 2, z: null })).toBe(false);
  });

  it("schema node guards", () => {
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

    expect(isActionConfig(actionConfig)).toBe(true);
    expect(isActionConfig(action)).toBe(false);
    expect(isActionConfig(targetNode)).toBe(false);
    expect(isActionConfig(undefined)).toBe(false);
    expect(isActionConfig({ onClick: "x" } as unknown as SchemaNode)).toBe(
      false,
    );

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

  it("isWebGPURenderer", () => {
    expect(isWebGPURenderer({ isWebGPURenderer: true })).toBe(true);
    expect(isWebGPURenderer({ isWebGLRenderer: true })).toBe(false);
    expect(isWebGPURenderer(null)).toBe(false);
  });
});
