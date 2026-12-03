import type { ControlNode, RgbLike, Slot, TargetControlNode } from "../types";
import {
  type Axis,
  type UnknownRecord,
  isColor,
  isControlledNode,
  isHexColorString,
  isNumber,
  isRecord,
  isRgb,
  isVector,
} from "../utils/guards";
import { logError, warnOnce } from "../utils/log";

type TargetBinding = {
  readonly target: UnknownRecord;
  readonly key: string | null;
};

/** @internal Lookup function for a control's latest schema node. */
export type Resolve = () => ControlNode | null;

/** @internal Read/write handle for a control's underlying value. */
export type Access = {
  get(): unknown;
  set(value: unknown): void;
};

/** @internal Handle for triggering or cancelling a control's `onChange`. */
export type Notifier = {
  notify(value: unknown): void;
  cancel(): void;
  pending(): boolean;
};

/** Checks whether `value` is an object exposing a `.value` field (e.g. a TSL uniform). */
function isValueWrapper(value: unknown): value is { value: unknown } {
  return isRecord(value) && "value" in value;
}

/** Resolves a target node to the object and property key to read/write. */
function locate(node: TargetControlNode): TargetBinding | null {
  const target = resolveTarget(node.target);
  if (target === null) return null;

  // Targets without a property or `.value` wrapper (e.g. THREE.Color, Vector3) are edited in place
  const key = node.property ?? ("value" in target ? "value" : null);
  return { target, key };
}

/** Clamps a number to the `[0, 1]` range. */
function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** @internal Resolves a target or ref to its underlying object. */
export function resolveTarget(target: unknown): UnknownRecord | null {
  const resolved =
    isRecord(target) && "current" in target ? target.current : target;
  return isRecord(resolved) ? resolved : null;
}

/** @internal Creates an Access handle for a control. */
export function accessOf(resolve: Resolve): Access {
  return {
    get() {
      const node = resolve();
      if (node === null) return undefined;
      if (isControlledNode(node)) return node.value;

      const location = locate(node);
      if (location === null) return undefined;
      if (location.key === null) return location.target;

      const current = location.target[location.key];
      return isValueWrapper(current) ? current.value : current;
    },
    set(value) {
      const node = resolve();
      // Controlled nodes are updated by React via onChange rather than direct mutation
      if (node === null || isControlledNode(node)) return;

      const location = locate(node);
      if (location === null || location.key === null) return;

      const current = location.target[location.key];
      if (isValueWrapper(current)) current.value = value;
      else location.target[location.key] = value;
    },
  };
}

/** @internal Creates a Notifier for a control. */
export function createNotifier(resolve: Resolve, label?: string): Notifier {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;

  const clearTimer = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  const emit = (value: unknown) => {
    if (cancelled) return;
    try {
      resolve()?.onChange?.(value);
    } catch (error) {
      logError("Error inside `onChange` callback:", error);
    }
  };

  return {
    notify(value) {
      if (cancelled) return;
      clearTimer();

      const delay = resolve()?.debounce ?? 0;

      if (!Number.isFinite(delay) || delay < 0) {
        warnOnce(
          `${label ? `"${label}": ` : ""}\`debounce\` must be a non-negative finite number (got ${delay}), ignored.`,
        );
        emit(value);
        return;
      }

      if (delay > 0) {
        timer = setTimeout(() => {
          timer = null;
          emit(value);
        }, delay);
        return;
      }

      emit(value);
    },
    pending: () => timer !== null,
    cancel() {
      cancelled = true;
      clearTimer();
    },
  };
}

/** @internal Parses a `#rgb` or `#rrggbb` string into a 24-bit hex number. */
export function hexStringToNumber(hex: string): number {
  const raw = hex.slice(1);
  const full =
    raw.length === 3
      ? raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2]
      : raw;
  return parseInt(full, 16);
}

/** @internal Formats a 24-bit hex number as a `#rrggbb` string. */
export function numberToHexString(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** @internal Converts a normalized `{ r, g, b }` object into a 24-bit hex number. */
export function rgbToHex(rgb: RgbLike): number {
  const r = Math.round(clamp01(rgb.r) * 255);
  const g = Math.round(clamp01(rgb.g) * 255);
  const b = Math.round(clamp01(rgb.b) * 255);
  return (r << 16) | (g << 8) | b;
}

/** @internal Writes a 24-bit hex number into a normalized `{ r, g, b }` object in place. */
export function writeHexToRgb(hex: number, target: RgbLike): void {
  target.r = ((hex >> 16) & 255) / 255;
  target.g = ((hex >> 8) & 255) / 255;
  target.b = (hex & 255) / 255;
}

/** @internal Creates a validated slot for primitive and select values. */
export function typedSlot<T>(
  access: Access,
  guard: (value: unknown) => value is T,
  fallback: T,
  label: string,
  onWrite: (value: T) => void,
): Slot<T> {
  return {
    get() {
      const value = access.get();
      if (guard(value)) return value;
      warnOnce(
        `"${label}": value changed type after mount; falling back to default value.`,
      );
      return fallback;
    },
    set(value) {
      if (!guard(access.get())) return;
      access.set(value);
      onWrite(value);
    },
  };
}

/** @internal Creates a hex color slot backed by a `THREE.Color`-like object. */
export function colorSlot(
  access: Access,
  onWrite: (value: unknown) => void,
): Slot<number> {
  return {
    get() {
      const color = access.get();
      return isColor(color) ? color.getHex() : 0;
    },
    set(hex) {
      const color = access.get();
      if (!isColor(color)) return;
      color.setHex(hex);
      onWrite(color);
    },
  };
}

/** @internal Creates a hex color slot backed by a normalized `{ r, g, b }` object. */
export function rgbSlot(
  access: Access,
  onWrite: (value: unknown) => void,
): Slot<number> {
  return {
    get() {
      const rgb = access.get();
      return isRgb(rgb) ? rgbToHex(rgb) : 0;
    },
    set(hex) {
      const rgb = access.get();
      if (!isRgb(rgb)) return;
      writeHexToRgb(hex, rgb);
      onWrite(rgb);
    },
  };
}

/** @internal Creates a hex color slot backed by a `#rgb` or `#rrggbb` string. */
export function hexStringSlot(
  access: Access,
  onWrite: (value: string) => void,
): Slot<number> {
  return {
    get() {
      const value = access.get();
      return isHexColorString(value) ? hexStringToNumber(value) : 0;
    },
    set(hex) {
      if (!isHexColorString(access.get())) return;
      const formatted = numberToHexString(hex);
      access.set(formatted);
      onWrite(formatted);
    },
  };
}

/** @internal Creates a hex color slot backed by a numeric hex value. */
export function hexNumberSlot(
  access: Access,
  onWrite: (value: number) => void,
): Slot<number> {
  return {
    get() {
      const value = access.get();
      return isNumber(value) ? value : 0;
    },
    set(hex) {
      if (!isNumber(access.get())) return;
      access.set(hex);
      onWrite(hex);
    },
  };
}

/** @internal Creates a numeric slot for one axis (`x`, `y`, `z`, `w`) of a vector object. */
export function axisSlot(
  access: Access,
  axis: Axis,
  onWrite: (value: unknown) => void,
): Slot<number> {
  return {
    get() {
      const vector = access.get();
      return isVector(vector) ? (vector[axis] ?? 0) : 0;
    },
    set(value) {
      const vector = access.get();
      if (!isVector(vector)) return;
      vector[axis] = value;
      onWrite(vector);
    },
  };
}
