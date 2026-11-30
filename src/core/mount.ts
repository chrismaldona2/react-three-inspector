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

type Syncer = () => void;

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

interface MountContext {
  readonly adapter: ControlsAdapter;
  readonly getRoot: () => Schema;
  readonly rootName?: string;
  readonly disposers: Dispose[];
  readonly syncers: Syncer[];
}

function formatPath(
  rootName: string | undefined,
  path: readonly string[],
): string {
  return rootName ? `${rootName}/${path.join("/")}` : path.join("/");
}

function findNode(
  root: Schema,
  path: readonly string[],
): SchemaNode | undefined {
  let schema: Schema = root;
  let node: SchemaNode | undefined;

  for (let i = 0; i < path.length; i++) {
    node = schema[path[i]];
    if (node === undefined) return undefined;
    if (isFolderNode(node)) schema = node.children;
    else if (i !== path.length - 1) return undefined;
  }

  return node;
}

function controlAt(
  getRoot: () => Schema,
  path: readonly string[],
): ControlNode | null {
  const node = findNode(getRoot(), path);
  return isControlNode(node) ? node : null;
}

function registerControl<T>(
  ctx: MountContext,
  controlled: boolean,
  slot: Slot<T>,
  create: (slot: Slot<T>) => ControlHandle<T>,
): void {
  let last = slot.get();
  const tracked: Slot<T> = controlled
    ? {
        get: () => slot.get(),
        set: (next) => {
          last = next;
          slot.set(next);
        },
      }
    : slot;

  const handle = create(tracked);
  ctx.disposers.push(handle.dispose);
  if (!controlled) return;

  ctx.syncers.push(() => {
    const next = slot.get();
    if (Object.is(next, last)) return;
    last = next;
    handle.push(next);
  });
}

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

  const notifier = createNotifier(resolve);
  disposers.push(notifier.cancel);

  const { min, max, step, info, options: choices, color } = node;
  const spec = { name: label, info };

  if (choices !== undefined && !isChoice(value)) {
    warnOnce(
      `"${displayPath}": \`options\` ignored because value is not a string, number, or boolean.`,
    );
  }

  if (choices !== undefined && isChoice(value)) {
    const slot = typedSlot(
      access,
      isChoice,
      value,
      displayPath,
      notifier.notify,
    );
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addSelect(group, s, { ...spec, options: choices }),
    );
  } else if (color === true && isNumber(value)) {
    const slot = hexNumberSlot(access, notifier.notify);
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addColor(group, s, spec),
    );
  } else if (color !== false && isHexColorString(value)) {
    const slot = hexStringSlot(access, notifier.notify);
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addColor(group, s, spec),
    );
  } else if (isColor(value)) {
    const slot = colorSlot(access, notifier.notify);
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addColor(group, s, spec),
    );
  } else if (isRgb(value)) {
    const slot = rgbSlot(access, notifier.notify);
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addColor(group, s, spec),
    );
  } else if (isNumber(value)) {
    const slot = typedSlot(access, isNumber, 0, displayPath, notifier.notify);
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addNumber(group, s, { ...spec, min, max, step }),
    );
  } else if (isBoolean(value)) {
    const slot = typedSlot(
      access,
      isBoolean,
      false,
      displayPath,
      notifier.notify,
    );
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addBoolean(group, s, spec),
    );
  } else if (isString(value)) {
    const slot = typedSlot(access, isString, "", displayPath, notifier.notify);
    registerControl(ctx, controlled, slot, (s) =>
      adapter.addText(group, s, spec),
    );
  } else if (isVector(value)) {
    const folder = adapter.acquireFolder(group, label, {
      collapsed: node.collapsed,
    });
    disposers.push(folder.dispose);

    for (const axis of AXES) {
      if (!isNumber(value[axis])) continue;
      const slot = axisSlot(access, axis, notifier.notify);
      registerControl(ctx, controlled, slot, (s) =>
        adapter.addNumber(folder.group, s, {
          name: node.labels?.[axis] ?? axis,
          info,
          min,
          max,
          step,
        }),
      );
    }
  } else {
    warnOnce(
      `"${displayPath}": unsupported value type (${typeof value}), skipped.`,
    );
  }
}

function disposeAll(disposers: Dispose[]): void {
  let firstError: unknown;
  let hasError = false;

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

function mountSchema(
  ctx: MountContext,
  group: Group,
  schema: Schema,
  path: readonly string[],
): void {
  for (const [key, node] of Object.entries(schema)) {
    const nodePath = [...path, key];

    if (typeof node === "function") {
      const run = () => {
        const latest = findNode(ctx.getRoot(), nodePath);
        if (typeof latest === "function") latest();
      };
      ctx.disposers.push(ctx.adapter.addAction(group, run, { name: key }));
      continue;
    }

    if (isFolderNode(node)) {
      const sub = ctx.adapter.acquireFolder(group, key, node.options);
      ctx.disposers.push(sub.dispose);
      mountSchema(ctx, sub.group, node.children, nodePath);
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

  return {
    sync: controls.sync,
    dispose() {
      disposeAll([root.dispose, controls.dispose]);
    },
  };
}
