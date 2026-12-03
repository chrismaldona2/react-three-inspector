import type { WebGPURenderer } from "three/webgpu";
import { InspectorAdapter } from "../adapter/inspector";
import type {
  ControlHandle,
  ControlNode,
  Dispose,
  FolderOptions,
  Group,
  MountedControls,
  Schema,
  SchemaNode,
  Slot,
} from "../types";
import {
  AXES,
  isBoolean,
  isChoice,
  isColor,
  isControlledNode,
  isControlNode,
  isFolderNode,
  isHexColorString,
  isNumber,
  isRgb,
  isString,
  isTargetNode,
  isVector,
} from "../utils/guards";
import { logError, warnOnce } from "../utils/log";
import {
  type Access,
  type Notifier,
  type Resolve,
  accessOf,
  axisSlot,
  colorSlot,
  createNotifier,
  hexNumberSlot,
  hexStringSlot,
  resolveTarget,
  rgbSlot,
  typedSlot,
} from "./slots";

type Sync = () => void;

/** @internal Subset of InspectorAdapter used to mount controls. */
export type ControlsAdapter = Pick<
  InspectorAdapter,
  | "acquireFolder"
  | "addAction"
  | "addSelect"
  | "addColor"
  | "addNumber"
  | "addBoolean"
  | "addText"
>;

type MountContext = {
  readonly adapter: ControlsAdapter;
  readonly getRoot: () => Schema;
  readonly rootName?: string;
  readonly disposers: Dispose[];
  readonly syncers: Sync[];
};

/** Formats a schema path for warnings, prefixed with the root group name if present. */
function formatPath(
  rootName: string | undefined,
  path: readonly string[],
): string {
  return rootName ? `${rootName}/${path.join("/")}` : path.join("/");
}

/** Walks a schema by key path and returns the matching node, if any. */
function findNode(
  root: Schema,
  path: readonly string[],
): SchemaNode | undefined {
  let schema: Schema = root;
  let node: SchemaNode | undefined;

  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    if (!Object.hasOwn(schema, key)) return undefined;

    node = schema[key];
    if (node === undefined) return undefined;
    if (isFolderNode(node)) schema = node.children;
    else if (i !== path.length - 1) return undefined;
  }

  return node;
}

/** Returns the latest ControlNode at `path`, or null. */
function controlAt(
  getRoot: () => Schema,
  path: readonly string[],
): ControlNode | null {
  const node = findNode(getRoot(), path);
  return isControlNode(node) ? node : null;
}

/** Runs all disposers in reverse order and clears the array. */
function disposeAll(disposers: Dispose[]): void {
  let firstError: unknown;
  let hasError = false;

  // Run in reverse so child controls and subfolders are removed before parent groups
  for (let i = disposers.length - 1; i >= 0; i--) {
    try {
      disposers[i]();
    } catch (error) {
      if (!hasError) {
        firstError = error;
        hasError = true;
      } else {
        logError("Additional cleanup error:", error);
      }
    }
  }

  disposers.length = 0;
  if (hasError) throw firstError;
}

/** Picks a color slot for supported color values, or returns null if the value isn't a color. */
function createColorSlot(
  value: unknown,
  colorFlag: boolean | undefined,
  access: Access,
  onCommit: (value: unknown) => void,
): Slot<number> | null {
  if (colorFlag === true && isNumber(value))
    return hexNumberSlot(access, onCommit);
  if (colorFlag !== false && isHexColorString(value))
    return hexStringSlot(access, onCommit);

  if (isColor(value)) return colorSlot(access, onCommit);
  if (isRgb(value)) return rgbSlot(access, onCommit);

  return null;
}

/** Registers a control and tracks external value changes when controlled. */
function registerControl<T>(
  ctx: MountContext,
  controlled: boolean,
  notifier: Notifier,
  slot: Slot<T>,
  create: (slot: Slot<T>) => ControlHandle<T>,
): void {
  if (!controlled) {
    const handle = create(slot);
    ctx.disposers.push(handle.dispose);
    return;
  }

  // Track the last value so sync() only pushes external changes back to the editor
  let lastValue = slot.get();
  const trackedSlot: Slot<T> = {
    get: () => slot.get(),
    set: (next) => {
      lastValue = next;
      slot.set(next);
    },
  };

  const handle = create(trackedSlot);
  ctx.disposers.push(handle.dispose);

  ctx.syncers.push(() => {
    if (notifier.pending()) return;

    const next = slot.get();
    if (Object.is(next, lastValue)) return;

    lastValue = next;
    handle.push(next);
  });
}

/** Resolves a control's value, picks the matching editor, and registers it in `group`. */
function mountControl(
  ctx: MountContext,
  group: Group,
  label: string,
  displayPath: string,
  resolve: Resolve,
): void {
  const { adapter, disposers } = ctx;
  const node = resolve();
  if (node === null) return;

  const access = accessOf(resolve);
  const value = access.get();

  if (value === undefined) {
    if (isTargetNode(node) && node.property !== undefined) {
      warnOnce(
        `"${displayPath}": property "${node.property}" not found on target.`,
      );
    } else {
      warnOnce(`"${displayPath}": value is undefined, skipped.`);
    }
    return;
  }

  const controlled = isControlledNode(node);
  if (controlled && node.onChange === undefined) {
    warnOnce(
      `"${displayPath}": controlled \`value\` has no \`onChange\` handler; edits will revert.`,
    );
  }

  const notifier = createNotifier(resolve, displayPath);
  disposers.push(notifier.cancel);

  const { min, max, step, info, options, color } = node;
  const spec = { name: label, info };

  if (options !== undefined) {
    if (isChoice(value)) {
      const slot = typedSlot(
        access,
        isChoice,
        value,
        displayPath,
        notifier.notify,
      );
      registerControl(ctx, controlled, notifier, slot, (s) =>
        adapter.addSelect(group, s, { ...spec, options }),
      );
      return;
    }

    warnOnce(
      `"${displayPath}": \`options\` ignored because value is not a string, number, or boolean.`,
    );
  }

  const colorInputSlot = createColorSlot(value, color, access, notifier.notify);
  if (colorInputSlot !== null) {
    registerControl(ctx, controlled, notifier, colorInputSlot, (s) =>
      adapter.addColor(group, s, spec),
    );
    return;
  }

  if (isNumber(value)) {
    const slot = typedSlot(access, isNumber, 0, displayPath, notifier.notify);
    registerControl(ctx, controlled, notifier, slot, (s) =>
      adapter.addNumber(group, s, { ...spec, min, max, step }),
    );
    return;
  }

  if (isBoolean(value)) {
    const slot = typedSlot(
      access,
      isBoolean,
      false,
      displayPath,
      notifier.notify,
    );
    registerControl(ctx, controlled, notifier, slot, (s) =>
      adapter.addBoolean(group, s, spec),
    );
    return;
  }

  if (isString(value)) {
    const slot = typedSlot(access, isString, "", displayPath, notifier.notify);
    registerControl(ctx, controlled, notifier, slot, (s) =>
      adapter.addText(group, s, spec),
    );
    return;
  }

  if (isVector(value)) {
    const folder = adapter.acquireFolder(group, label, {
      collapsed: node.collapsed,
    });
    disposers.push(folder.dispose);

    for (const axis of AXES) {
      if (!isNumber(value[axis])) continue;
      const slot = axisSlot(access, axis, notifier.notify);
      registerControl(ctx, controlled, notifier, slot, (s) =>
        adapter.addNumber(folder.group, s, {
          name: node.labels?.[axis] ?? axis,
          info,
          min,
          max,
          step,
        }),
      );
    }
    return;
  }

  warnOnce(
    `"${displayPath}": unsupported value type (${typeof value}), skipped.`,
  );
}

/** Recursively walks `schema` and registers its actions, folders, and controls into `ctx`. */
function mountSchema(
  ctx: MountContext,
  group: Group,
  schema: Schema,
  path: readonly string[],
): void {
  for (const [key, node] of Object.entries(schema)) {
    const nodePath = [...path, key];

    if (typeof node === "function") {
      // Look up the latest callback on each click so actions never run stale closures
      const run = () => {
        const latest = findNode(ctx.getRoot(), nodePath);
        if (typeof latest === "function") latest();
      };
      ctx.disposers.push(ctx.adapter.addAction(group, run, { name: key }));
      continue;
    }

    if (isFolderNode(node)) {
      const folder = ctx.adapter.acquireFolder(group, key, node.options);
      ctx.disposers.push(folder.dispose);
      mountSchema(ctx, folder.group, node.children, nodePath);
      continue;
    }

    const displayPath = formatPath(ctx.rootName, nodePath);

    if (isTargetNode(node) && resolveTarget(node.target) === null) {
      warnOnce(
        `"${displayPath}": target is null, skipped. If this is a ref, pass a ready flag in \`options.deps\`.`,
      );
      continue;
    }

    const resolve: Resolve = () => controlAt(ctx.getRoot, nodePath);
    mountControl(ctx, group, key, displayPath, resolve);
  }
}

/** @internal Mounts a schema into an existing group and returns sync/dispose controls. */
export function mountControls(
  adapter: ControlsAdapter,
  group: Group,
  getRoot: () => Schema,
  rootName?: string,
): MountedControls {
  const ctx: MountContext = {
    adapter,
    getRoot,
    rootName,
    disposers: [],
    syncers: [],
  };
  let disposed = false;

  try {
    mountSchema(ctx, group, getRoot(), []);
  } catch (error) {
    try {
      disposeAll(ctx.disposers);
    } catch (cleanupError) {
      logError("Cleanup failed after mount error:", cleanupError);
    }
    throw error;
  }

  return {
    sync() {
      if (disposed) return;
      for (const run of ctx.syncers) run();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ctx.syncers.length = 0;
      disposeAll(ctx.disposers);
    },
  };
}

/** @internal Acquires a root group on the renderer's Inspector and mounts a schema into it. */
export function mountInspectorControls(
  renderer: WebGPURenderer,
  name: string,
  getRoot: () => Schema,
  options?: FolderOptions,
): MountedControls {
  const adapter = InspectorAdapter.forRenderer(renderer);
  const root = adapter.acquireRoot(name, options);

  let controls: MountedControls;
  try {
    controls = mountControls(adapter, root.group, getRoot, name);
  } catch (error) {
    try {
      root.dispose();
    } catch (cleanupError) {
      logError("Cleanup failed after mount error:", cleanupError);
    }
    throw error;
  }

  let disposed = false;

  return {
    sync: controls.sync,
    dispose() {
      if (disposed) return;
      disposed = true;
      // disposeAll runs in reverse, so controls are disposed before the root group
      disposeAll([root.dispose, controls.dispose]);
    },
  };
}
