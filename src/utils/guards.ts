import type { Color, WebGPURenderer } from "three/webgpu";
import type { Choice, RgbLike, VectorLike } from "../types";

export type UnknownRecord = Record<string, unknown>;

// 24-bit hex only; #rgba / #rrggbbaa fall through to text inputs so alpha isn't silently dropped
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

/** Checks whether `value` is a valid dropdown option value. */
export function isChoice(value: unknown): value is Choice {
  return isString(value) || isNumber(value) || isBoolean(value);
}

export function isColor(value: unknown): value is Color {
  return (
    isRecord(value) &&
    value.isColor === true &&
    typeof value.getHex === "function" &&
    typeof value.setHex === "function"
  );
}

export function isRgb(value: unknown): value is RgbLike {
  // THREE.Color instances are handled separately via colorSlot
  return (
    isRecord(value) &&
    value.isColor !== true &&
    isNumber(value.r) &&
    isNumber(value.g) &&
    isNumber(value.b)
  );
}

export function isHexColorString(value: unknown): value is string {
  return isString(value) && HEX_COLOR_RE.test(value);
}

export function isVector(value: unknown): value is VectorLike {
  // Quaternions are excluded because editing axes independently breaks unit-length rotations
  if (!isRecord(value) || value.isQuaternion === true) return false;

  if (!isNumber(value.x) || !isNumber(value.y)) return false;

  const hasZ = value.z !== undefined;
  const hasW = value.w !== undefined;
  return (!hasZ || isNumber(value.z)) && (!hasW || (hasZ && isNumber(value.w)));
}

export function isWebGPURenderer(value: unknown): value is WebGPURenderer {
  return isRecord(value) && value.isWebGPURenderer === true;
}
