import type { Slot } from "../internal-types";
import type { Axis, ControlNode, TargetNode } from "../types";
import {
  hexStringToNumber,
  numberToHexString,
  rgbToHex,
  writeHexToRgb,
} from "../utils/color";
import {
  type UnknownRecord,
  isColor,
  isHexColorString,
  isNumber,
  isRecord,
  isRgb,
  isVector,
} from "../utils/guards";
import { logError, warnOnce } from "../utils/log";
import { isControlledNode } from "./schema";

/** @internal Lookup function for a control's latest schema node. */
export type Resolve = () => ControlNode | null;

/** @internal Read/write handle for a control's underlying value. */
export type Access = Slot<unknown>;

/** @internal Handle for triggering or cancelling a control's `onChange`. */
export type Notifier = {
  readonly notify: (value: unknown) => void;
  readonly cancel: () => void;
  readonly pending: () => boolean;
};

/** @internal Ordered vector axis keys. */
export const AXES: readonly Axis[] = ["x", "y", "z", "w"];

/** Checks whether `value` is an object exposing a `.value` field (e.g. a TSL uniform). */
function isValueWrapper(value: unknown): value is { value: unknown } {
  return isRecord(value) && "value" in value;
}

/** Returns the property key to read/write on `target`, or `null` when edited in place. */
function targetKey(node: TargetNode, target: UnknownRecord): string | null {
  // Targets without a property or `.value` wrapper (e.g. THREE.Color, Vector3) are edited in place
  return node.property ?? ("value" in target ? "value" : null);
}

/** Validates `debounce`, warning once and falling back to 0 if invalid. */
function resolveDelay(delay: number | undefined, label: string): number {
  if (delay === undefined) return 0;
  if (Number.isFinite(delay) && delay >= 0) return delay;

  warnOnce(
    `"${label}": \`debounce\` must be a non-negative finite number (got ${delay}), ignored.`,
  );
  return 0;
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
    get: () => {
      const node = resolve();
      if (node === null) return undefined;
      if (isControlledNode(node)) return node.value;

      const target = resolveTarget(node.target);
      if (target === null) return undefined;

      const key = targetKey(node, target);
      if (key === null) return target;

      const current = target[key];
      return isValueWrapper(current) ? current.value : current;
    },
    set: (value) => {
      const node = resolve();
      // Controlled nodes are updated by React via onChange rather than direct mutation
      if (node === null || isControlledNode(node)) return;

      const target = resolveTarget(node.target);
      if (target === null) return;

      const key = targetKey(node, target);
      if (key === null) return;

      const current = target[key];
      if (isValueWrapper(current)) current.value = value;
      else target[key] = value;
    },
  };
}

/** @internal Creates a Notifier for a control. */
export function createNotifier(resolve: Resolve, label: string): Notifier {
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
    notify: (value) => {
      if (cancelled) return;
      clearTimer();

      const delay = resolveDelay(resolve()?.debounce, label);
      if (delay === 0) {
        emit(value);
        return;
      }

      timer = setTimeout(() => {
        timer = null;
        emit(value);
      }, delay);
    },
    pending: () => timer !== null,
    cancel: () => {
      cancelled = true;
      clearTimer();
    },
  };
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
    get: () => {
      const value = access.get();
      if (guard(value)) return value;
      warnOnce(
        `"${label}": value changed type after mount; falling back to default value.`,
      );
      return fallback;
    },
    set: (value) => {
      if (!guard(access.get())) return;
      access.set(value);
      onWrite(value);
    },
  };
}

/** @internal Creates a hex color slot backed by a `THREE.Color` like object. */
export function colorSlot(
  access: Access,
  onWrite: (value: unknown) => void,
): Slot<number> {
  return {
    get: () => {
      const color = access.get();
      return isColor(color) ? color.getHex() : 0;
    },
    set: (hex) => {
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
    get: () => {
      const rgb = access.get();
      return isRgb(rgb) ? rgbToHex(rgb) : 0;
    },
    set: (hex) => {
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
    get: () => {
      const value = access.get();
      return isHexColorString(value) ? hexStringToNumber(value) : 0;
    },
    set: (hex) => {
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
    get: () => {
      const value = access.get();
      return isNumber(value) ? value : 0;
    },
    set: (hex) => {
      if (!isNumber(access.get())) return;
      access.set(hex);
      onWrite(hex);
    },
  };
}

/** @internal Picks a color slot for supported color values, or returns null if not a color. */
export function createColorSlot(
  value: unknown,
  color: boolean | undefined,
  access: Access,
  onWrite: (value: unknown) => void,
): Slot<number> | null {
  if (color === true && isNumber(value)) return hexNumberSlot(access, onWrite);
  if (color !== false && isHexColorString(value))
    return hexStringSlot(access, onWrite);
  if (isColor(value)) return colorSlot(access, onWrite);
  if (isRgb(value)) return rgbSlot(access, onWrite);
  return null;
}

/** @internal Creates a numeric slot for one axis (`x`, `y`, `z`, `w`) of a vector object. */
export function axisSlot(
  access: Access,
  axis: Axis,
  onWrite: (value: unknown) => void,
): Slot<number> {
  return {
    get: () => {
      const vector = access.get();
      return isVector(vector) ? (vector[axis] ?? 0) : 0;
    },
    set: (value) => {
      const vector = access.get();
      if (!isVector(vector)) return;
      vector[axis] = value;
      onWrite(vector);
    },
  };
}
