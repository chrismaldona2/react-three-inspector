import type { Color, WebGPURenderer } from "three/webgpu";
import type {
  TargetNode,
  ControlledNode,
  ControlNode,
  FolderNode,
  RgbLike,
  SchemaNode,
  VectorLike,
  ActionNode,
  ActionConfig,
} from "../types";

/** @internal */
export type UnknownRecord = Record<string, unknown>;

/** @internal */
export const AXES = ["x", "y", "z", "w"] as const;

/** @internal */
export type Axis = (typeof AXES)[number];

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** @internal */
export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

/** @internal */
export function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

/** @internal */
export function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

/** @internal */
export function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** @internal Checks whether `value` is a valid select option value. */
export function isChoice(value: unknown): value is string | number | boolean {
  return isString(value) || isNumber(value) || isBoolean(value);
}

/** @internal */
export function isColor(value: unknown): value is Color {
  return isRecord(value) && value.isColor === true;
}

/** @internal */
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

/** @internal */
export function isHexColorString(value: unknown): value is string {
  return isString(value) && HEX_COLOR_RE.test(value);
}

/** @internal */
export function isVector(value: unknown): value is VectorLike {
  // Quaternions excluded (tweaking quaternions axes independently breaks unit-length rotations)
  return (
    isRecord(value) &&
    value.isQuaternion !== true &&
    isNumber(value.x) &&
    isNumber(value.y) &&
    (value.z === undefined || isNumber(value.z)) &&
    (value.w === undefined || isNumber(value.w))
  );
}

/** @internal */
export function isActionConfig(
  node: SchemaNode | undefined,
): node is ActionConfig {
  return (
    isRecord(node) && "onClick" in node && typeof node.onClick === "function"
  );
}

/** @internal */
export function isActionNode(node: SchemaNode | undefined): node is ActionNode {
  return typeof node === "function" || isActionConfig(node);
}

/** @internal Returns the click handler of a bare function or `ActionConfig` node. */
export function actionOf(node: ActionNode): () => void {
  return typeof node === "function" ? node : node.onClick;
}

/** @internal */
export function isFolderNode(node: SchemaNode | undefined): node is FolderNode {
  return node !== undefined && "isFolder" in node && node.isFolder === true;
}

/** @internal */
export function isControlNode(
  node: SchemaNode | undefined,
): node is ControlNode {
  return node !== undefined && !isActionNode(node) && !isFolderNode(node);
}

/** @internal */
export function isControlledNode(node: ControlNode): node is ControlledNode {
  return !("target" in node);
}

/** @internal */
export function isTargetNode(node: ControlNode): node is TargetNode {
  return "target" in node;
}

/** @internal */
export function isWebGPURenderer(value: unknown): value is WebGPURenderer {
  return isRecord(value) && value.isWebGPURenderer === true;
}
