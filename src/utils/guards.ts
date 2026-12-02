import type { Color } from "three";
import type { WebGPURenderer } from "three/webgpu";
import type {
  ControlledControlNode,
  ControlNode,
  FolderNode,
  RgbLike,
  SchemaNode,
  TargetControlNode,
  VectorLike,
} from "../types";

export type UnknownRecord = Record<string, unknown>;

export const AXES = ["x", "y", "z", "w"] as const;
export type Axis = (typeof AXES)[number];

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Checks whether `value` is a valid select option value. */
export function isChoice(value: unknown): value is string | number | boolean {
  return isString(value) || isNumber(value) || isBoolean(value);
}

export function isColor(value: unknown): value is Color {
  return isRecord(value) && value.isColor === true;
}

export function isRgb(value: unknown): value is RgbLike {
  // THREE.Color instances excluded
  return (
    isRecord(value) &&
    !isColor(value) &&
    isNumber(value.r) &&
    isNumber(value.g) &&
    isNumber(value.b)
  );
}

export function isHexColorString(value: unknown): value is string {
  return isString(value) && HEX_COLOR_RE.test(value);
}

export function isVector(value: unknown): value is VectorLike {
  // Quaternions excluded (tweaking quaternions axes independently breaks unit-length rotations)
  return (
    isRecord(value) &&
    value.isQuaternion !== true &&
    isNumber(value.x) &&
    isNumber(value.y) &&
    (!("z" in value) || isNumber(value.z)) &&
    (!("w" in value) || isNumber(value.w))
  );
}

export function isFolderNode(node: SchemaNode | undefined): node is FolderNode {
  return node !== undefined && "isFolder" in node && node.isFolder === true;
}

export function isControlNode(
  node: SchemaNode | undefined,
): node is ControlNode {
  return (
    node !== undefined && typeof node !== "function" && !isFolderNode(node)
  );
}

export function isControlledNode(
  node: ControlNode,
): node is ControlledControlNode {
  return !("target" in node);
}

export function isTargetNode(node: ControlNode): node is TargetControlNode {
  return "target" in node;
}

export function isWebGPURenderer(value: unknown): value is WebGPURenderer {
  return isRecord(value) && value.isWebGPURenderer === true;
}
