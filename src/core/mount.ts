import type { WebGPURenderer } from "three/webgpu";
import { InspectorAdapter } from "../adapter/inspector";
import type {
  ControlHandle,
  ControlSpec,
  Dispose,
  Group,
  MountedControls,
  MountOptions,
  NodeHandle,
  Slot,
} from "../internal-types";
import type {
  ControlNode,
  ListenOption,
  Schema,
  SchemaNode,
  VectorLike,
} from "../types";
import {
  actionOf,
  AXES,
  isActionConfig,
  isActionNode,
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
import { warnOnce } from "../utils/log";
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
import { disposeAll, once, withRollback } from "../utils/lifecycle";
import { subscribeFrame, throttleTick } from "../utils/frame-loop";

type Sync = () => void;

type ResolvedListen = { readonly fps?: number };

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

type ControlBindings = {
  readonly ctx: MountContext;
  readonly group: Group;
  readonly path: readonly string[];
  readonly parentVisible: () => boolean;
  readonly node: ControlNode;
  readonly access: Access;
  readonly notifier: Notifier;
  readonly controlled: boolean;
  readonly listen: ResolvedListen | null;
  readonly spec: ControlSpec;
  readonly displayPath: string;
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

/** Resolves a listen option, warning and falling back to every frame if `fps` is invalid. */
function resolveListen(
  option: ListenOption | undefined,
  displayPath: string,
): ResolvedListen | null {
  if (!option) return null;
  if (option === true) return {};

  const { fps } = option;
  if (fps === undefined) return {};
  if (Number.isFinite(fps) && fps > 0) return { fps };

  warnOnce(
    `"${displayPath}": \`listen.fps\` must be greater than 0, syncing every frame.`,
  );
  return {};
}

/** Returns the latest ControlNode at `path`, or null. */
function controlAt(
  getRoot: () => Schema,
  path: readonly string[],
): ControlNode | null {
  const node = findNode(getRoot(), path);
  return isControlNode(node) ? node : null;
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

/** Returns whether the node at `path` is currently enabled (`false` if removed). */
function enabledAt(getRoot: () => Schema, path: readonly string[]): boolean {
  const node = findNode(getRoot(), path);
  if (node === undefined) return false;
  if (isFolderNode(node)) return node.options?.enabled !== false;
  if (isActionNode(node))
    return isActionConfig(node) ? node.enabled !== false : true;
  return node.enabled !== false;
}

/**
 * Syncs a node's DOM visibility on render and returns its effective visibility.
 * Folders register before children, so parent state updates first.
 */
function trackVisibility(
  ctx: MountContext,
  path: readonly string[],
  parentVisible: () => boolean,
  handle: NodeHandle,
): () => boolean {
  let visible = true;

  const update = () => {
    const own = enabledAt(ctx.getRoot, path);
    visible = own && parentVisible();
    handle.setVisible(own);
  };

  // Apply initial state at mount since sync() doesn't run after async mount resolves
  update();
  ctx.syncers.push(update);
  return () => visible;
}

/** Registers a control and wires visibility, controlled sync, or frame-loop listening. */
function registerControl<T>(
  bindings: ControlBindings,
  slot: Slot<T>,
  bindVisibility: (handle: NodeHandle) => () => boolean,
  create: (slot: Slot<T>) => ControlHandle<T>,
): void {
  const { ctx, access, controlled, listen, notifier, displayPath } = bindings;

  if (!controlled && listen === null) {
    const handle = create(slot);
    ctx.disposers.push(handle.dispose);
    bindVisibility(handle);
    return;
  }

  // Track the last value so we only push when the value actually changes
  let lastValue = slot.get();
  const trackedSlot: Slot<T> = {
    get: () => slot.get(),
    set: (next) => {
      slot.set(next);
      // Controlled values update on the next render; target values update immediately
      lastValue = controlled ? next : slot.get();
    },
  };

  const handle = create(trackedSlot);
  ctx.disposers.push(handle.dispose);
  const isVisible = bindVisibility(handle);

  const pushIfChanged = () => {
    if (notifier.pending() || access.get() === undefined) return;

    const next = slot.get();
    if (Object.is(next, lastValue)) return;

    lastValue = next;
    handle.push(next);
  };

  if (controlled) {
    ctx.syncers.push(pushIfChanged);
    return;
  }

  const poll = () => {
    if (!isVisible() || handle.isBusy()) return;
    try {
      pushIfChanged();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      warnOnce(`"${displayPath}": listen failed: ${detail}`);
    }
  };

  const tick =
    listen?.fps !== undefined ? throttleTick(poll, listen.fps) : poll;
  ctx.disposers.push(subscribeFrame(tick));
}

/** Creates a typed slot and registers the control. */
function mountTyped<T>(
  bindings: ControlBindings,
  guard: (value: unknown) => value is T,
  fallback: T,
  create: (slot: Slot<T>) => ControlHandle<T>,
): void {
  const { ctx, path, parentVisible, access, notifier, displayPath } = bindings;
  const slot = typedSlot(access, guard, fallback, displayPath, notifier.notify);
  registerControl(
    bindings,
    slot,
    (h) => trackVisibility(ctx, path, parentVisible, h),
    create,
  );
}

/** Mounts a vector control as a subfolder with one numeric control per defined axis. */
function mountVector(bindings: ControlBindings, value: VectorLike): void {
  const { ctx, path, parentVisible, group, node, access, notifier, spec } =
    bindings;
  const { min, max, step } = node;

  const folder = ctx.adapter.acquireFolder(group, spec.name, {
    collapsed: node.collapsed,
  });
  ctx.disposers.push(folder.dispose);
  const isVectorVisible = trackVisibility(ctx, path, parentVisible, folder);

  for (const axis of AXES) {
    if (!isNumber(value[axis])) continue;
    const slot = axisSlot(access, axis, notifier.notify);
    registerControl(
      bindings,
      slot,
      () => isVectorVisible,
      (s) =>
        ctx.adapter.addNumber(folder.group, s, {
          name: node.labels?.[axis] ?? axis,
          info: spec.info,
          min,
          max,
          step,
        }),
    );
  }
}

/** Resolves a control's value, picks the matching editor, and registers it in `group`. */
function mountControl(
  ctx: MountContext,
  group: Group,
  label: string,
  displayPath: string,
  resolve: Resolve,
  inheritedListen: ResolvedListen | null,
  path: readonly string[],
  parentVisible: () => boolean,
): void {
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
  ctx.disposers.push(notifier.cancel);

  const listen = controlled
    ? null
    : node.listen === undefined
      ? inheritedListen
      : resolveListen(node.listen, displayPath);

  const { min, max, step, info, options, color } = node;
  const spec: ControlSpec = { name: label, info };
  const bindings: ControlBindings = {
    ctx,
    path,
    parentVisible,
    group,
    node,
    access,
    notifier,
    controlled,
    listen,
    spec,
    displayPath,
  };
  const { adapter } = ctx;

  if (options !== undefined) {
    if (isChoice(value)) {
      mountTyped(bindings, isChoice, value, (s) =>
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
    registerControl(
      bindings,
      colorInputSlot,
      (h) => trackVisibility(ctx, path, parentVisible, h),
      (s) => adapter.addColor(group, s, spec),
    );
    return;
  }

  if (isNumber(value)) {
    mountTyped(bindings, isNumber, 0, (s) =>
      adapter.addNumber(group, s, { ...spec, min, max, step }),
    );
    return;
  }

  if (isBoolean(value)) {
    mountTyped(bindings, isBoolean, false, (s) =>
      adapter.addBoolean(group, s, spec),
    );
    return;
  }

  if (isString(value)) {
    mountTyped(bindings, isString, "", (s) => adapter.addText(group, s, spec));
    return;
  }

  if (isVector(value)) {
    mountVector(bindings, value);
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
  inheritedListen: ResolvedListen | null,
  parentVisible: () => boolean,
): void {
  for (const [key, node] of Object.entries(schema)) {
    const nodePath = [...path, key];

    if (isActionNode(node)) {
      // Look up the latest callback on each click so actions never run stale closures
      const run = () => {
        const latest = findNode(ctx.getRoot(), nodePath);
        if (!isActionNode(latest)) return;
        if (isActionConfig(latest) && latest.enabled === false) return;
        actionOf(latest)();
      };
      const info = isActionConfig(node) ? node.info : undefined;
      const action = ctx.adapter.addAction(group, run, { name: key, info });
      ctx.disposers.push(action.dispose);
      trackVisibility(ctx, nodePath, parentVisible, action);
      continue;
    }

    if (isFolderNode(node)) {
      const folder = ctx.adapter.acquireFolder(group, key, {
        collapsed: node.options?.collapsed,
      });
      ctx.disposers.push(folder.dispose);
      const isFolderVisible = trackVisibility(
        ctx,
        nodePath,
        parentVisible,
        folder,
      );

      const folderPath = formatPath(ctx.rootName, nodePath);
      const folderListen =
        node.options?.listen === undefined
          ? inheritedListen
          : resolveListen(node.options.listen, folderPath);

      mountSchema(
        ctx,
        folder.group,
        node.children,
        nodePath,
        folderListen,
        isFolderVisible,
      );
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
    mountControl(
      ctx,
      group,
      key,
      displayPath,
      resolve,
      inheritedListen,
      nodePath,
      parentVisible,
    );
  }
}

/** @internal Mounts a schema into an existing group and returns sync/dispose controls. */
export function mountControls(
  adapter: ControlsAdapter,
  group: Group,
  getRoot: () => Schema,
  rootName?: string,
  listen?: ListenOption,
): MountedControls {
  const ctx: MountContext = {
    adapter,
    getRoot,
    rootName,
    disposers: [],
    syncers: [],
  };
  const rootListen = resolveListen(listen, rootName ?? "Inspector");

  withRollback(
    () => mountSchema(ctx, group, getRoot(), [], rootListen, () => true),
    () => disposeAll(ctx.disposers),
    "mount error",
  );

  return {
    sync() {
      for (const run of ctx.syncers) run();
    },
    dispose() {
      // Both arrays end up empty, so repeated dispose() and later sync() are no-ops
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
  options?: MountOptions,
): MountedControls {
  const adapter = InspectorAdapter.forRenderer(renderer);
  const root = adapter.acquireRoot(name, { collapsed: options?.collapsed });

  const controls = withRollback(
    () => mountControls(adapter, root.group, getRoot, name, options?.listen),
    () => root.dispose(),
    "mount error",
  );

  return {
    sync: controls.sync,
    // disposeAll runs in reverse, so controls are disposed before the root group
    dispose: once(() => disposeAll([root.dispose, controls.dispose])),
  };
}
