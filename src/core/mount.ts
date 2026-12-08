import type { WebGPURenderer } from "three/webgpu";

import { InspectorAdapter } from "../adapter/inspector";
import { isInspectorShown } from "../config";

import type {
  ControlHandle,
  ControlSpec,
  Dispose,
  InspectorGroup,
  MountedControls,
  MountOptions,
  NodeHandle,
  Slot,
} from "../internal-types";
import type {
  ActionNode,
  ControlNode,
  FolderNode,
  ListenOption,
  Schema,
  VectorLike,
} from "../types";

import {
  isBoolean,
  isChoice,
  isNumber,
  isString,
  isVector,
} from "../utils/guards";
import { disposeAll, once, withRollback } from "../utils/lifecycle";
import { errorMessage, warnOnce } from "../utils/log";
import { subscribeFrame, throttleTick } from "../utils/frame-loop";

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
} from "./schema";
import {
  type Access,
  type Notifier,
  type Resolve,
  accessOf,
  AXES,
  axisSlot,
  createColorSlot,
  createNotifier,
  resolveTarget,
  typedSlot,
} from "./slots";

type ResolvedListen = { readonly fps?: number };

type SyncMode =
  | { readonly kind: "none" }
  | { readonly kind: "render" }
  | ({ readonly kind: "frame" } & ResolvedListen);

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
  readonly getSchema: () => Schema;
  readonly rootName?: string;
  readonly disposers: Dispose[];
  readonly syncers: (() => void)[];
};

type Scope = {
  readonly ctx: MountContext;
  readonly group: InspectorGroup;
  readonly path: readonly string[];
  readonly listen: ResolvedListen | null;
  readonly isParentVisible: () => boolean;
};

type ControlBindings = Pick<Scope, "ctx" | "group"> & {
  readonly node: ControlNode;
  readonly access: Access;
  readonly notifier: Notifier;
  readonly syncMode: SyncMode;
  readonly spec: ControlSpec;
  readonly displayPath: string;
  readonly bindVisibility: (handle: NodeHandle) => () => boolean;
};

/** Builds a readable label path for warning messages. */
function formatPath(
  rootName: string | undefined,
  path: readonly string[],
): string {
  return rootName ? `${rootName}/${path.join("/")}` : path.join("/");
}

/** Resolves the effective `listen` configuration for a node. */
function resolveListen(
  option: ListenOption | undefined,
  inherited: ResolvedListen | null,
  displayPath: string,
): ResolvedListen | null {
  if (option === undefined) return inherited;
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

/** Determines how a control synchronizes external changes. */
function syncModeOf(
  node: ControlNode,
  inherited: ResolvedListen | null,
  displayPath: string,
): SyncMode {
  if (isControlledNode(node)) return { kind: "render" };
  const listen = resolveListen(node.listen, inherited, displayPath);
  return listen === null ? { kind: "none" } : { kind: "frame", ...listen };
}

/** Looks up the current control node at `path`. */
function controlAt(
  getSchema: () => Schema,
  path: readonly string[],
): ControlNode | null {
  const node = findNode(getSchema(), path);
  return isControlNode(node) ? node : null;
}

/** Tracks a node's visibility across renders and returns a getter for its current state. */
function trackVisibility(scope: Scope, handle: NodeHandle): () => boolean {
  const { ctx, path, isParentVisible } = scope;
  let visible = true;

  const update = () => {
    const own = isEnabled(findNode(ctx.getSchema(), path));
    visible = own && isParentVisible();
    handle.setVisible(visible);
  };

  // Apply initial state at mount since sync() does not run after async mount resolves
  update();
  ctx.syncers.push(update);
  return () => visible;
}

/** Mounts a control and sets up its visibility and synchronization. */
function registerControl<T>(
  bindings: ControlBindings,
  slot: Slot<T>,
  create: (slot: Slot<T>) => ControlHandle<T>,
): void {
  const { ctx, access, syncMode, notifier, displayPath, bindVisibility } =
    bindings;

  if (syncMode.kind === "none") {
    const handle = create(slot);
    ctx.disposers.push(handle.dispose);
    bindVisibility(handle);
    return;
  }

  const controlled = syncMode.kind === "render";

  // Cache the last value so we only push when something actually changes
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

  const safePush = () => {
    try {
      pushIfChanged();
    } catch (error) {
      const mode = controlled ? "sync" : "listen";
      warnOnce(
        `"${displayPath}": ${mode} failed: ${errorMessage(error)}`,
        `${displayPath}:${mode}:failed`,
      );
    }
  };

  if (controlled) {
    ctx.syncers.push(safePush);
    return;
  }

  const poll = () => {
    if (!isInspectorShown() || !isVisible() || handle.isBusy()) return;
    safePush();
  };

  const tick =
    syncMode.fps !== undefined ? throttleTick(poll, syncMode.fps) : poll;
  ctx.disposers.push(subscribeFrame(tick));
}

/** Mounts a control with a type-checked slot. */
function mountTyped<T>(
  bindings: ControlBindings,
  guard: (value: unknown) => value is T,
  fallback: T,
  create: (slot: Slot<T>) => ControlHandle<T>,
): void {
  const { access, notifier, displayPath } = bindings;
  const slot = typedSlot(access, guard, fallback, displayPath, notifier.notify);
  registerControl(bindings, slot, create);
}

/** Mounts a vector control as a subfolder of axis inputs. */
function mountVector(bindings: ControlBindings, value: VectorLike): void {
  const { ctx, group, node, access, notifier, spec } = bindings;
  const { min, max, step } = node;

  const folder = ctx.adapter.acquireFolder(group, spec.name, {
    collapsed: node.collapsed,
  });
  ctx.disposers.push(folder.dispose);
  const isVectorVisible = bindings.bindVisibility(folder);
  const axisBindings: ControlBindings = {
    ...bindings,
    bindVisibility: () => isVectorVisible,
  };

  for (const axis of AXES) {
    if (!isNumber(value[axis])) continue;
    const slot = axisSlot(access, axis, notifier.notify);
    registerControl(axisBindings, slot, (s) =>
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

/** Mounts a single control into `scope.group`. */
function mountControl(scope: Scope, label: string, node: ControlNode): void {
  const { ctx, group, path, listen: inheritedListen } = scope;
  const displayPath = formatPath(ctx.rootName, path);

  if (isTargetNode(node) && resolveTarget(node.target) === null) {
    warnOnce(
      `"${displayPath}": target is null, skipped. If this is a ref, pass a ready flag in \`options.deps\`.`,
    );
    return;
  }

  const resolve: Resolve = () => controlAt(ctx.getSchema, path);
  const access = accessOf(resolve);
  const value = access.get();

  if (value === undefined) {
    if (isTargetNode(node) && node.property !== undefined)
      warnOnce(
        `"${displayPath}": property "${node.property}" not found on target.`,
      );
    else warnOnce(`"${displayPath}": value is undefined, skipped.`);
    return;
  }

  const controlled = isControlledNode(node);
  if (controlled && node.onChange === undefined)
    warnOnce(
      `"${displayPath}": controlled \`value\` has no \`onChange\` handler; edits will revert.`,
    );

  const notifier = createNotifier(resolve, displayPath);
  ctx.disposers.push(notifier.cancel);

  const syncMode = syncModeOf(node, inheritedListen, displayPath);

  const { min, max, step, info, options, color } = node;
  const spec: ControlSpec = { name: label, info };
  const bindings: ControlBindings = {
    ctx,
    group,
    node,
    access,
    notifier,
    syncMode,
    spec,
    displayPath,
    bindVisibility: (handle) => trackVisibility(scope, handle),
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
    registerControl(bindings, colorInputSlot, (s) =>
      adapter.addColor(group, s, spec),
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

/** Mounts an action button into `scope.group`. */
function mountAction(scope: Scope, label: string, node: ActionNode): void {
  const { ctx, group, path } = scope;
  // Look up the latest callback on each click to avoid stale closures
  const run = () => {
    const latest = findNode(ctx.getSchema(), path);
    if (!isActionNode(latest) || !isEnabled(latest)) return;
    actionOf(latest)();
  };

  const info = isActionConfig(node) ? node.info : undefined;
  const action = ctx.adapter.addAction(group, run, { name: label, info });
  ctx.disposers.push(action.dispose);
  trackVisibility(scope, action);
}

/** Mounts a folder and its child entries into `scope.group`. */
function mountFolder(scope: Scope, label: string, node: FolderNode): void {
  const { ctx, group, path, listen: inheritedListen } = scope;
  const folder = ctx.adapter.acquireFolder(group, label, {
    collapsed: node.options?.collapsed,
  });
  ctx.disposers.push(folder.dispose);
  const isFolderVisible = trackVisibility(scope, folder);

  const folderPath = formatPath(ctx.rootName, path);
  const folderListen = resolveListen(
    node.options?.listen,
    inheritedListen,
    folderPath,
  );

  mountSchema(
    {
      ctx,
      group: folder.group,
      path,
      listen: folderListen,
      isParentVisible: isFolderVisible,
    },
    node.children,
  );
}

/** Mounts all entries in `schema` into `scope.group`. */
function mountSchema(scope: Scope, schema: Schema): void {
  for (const [key, node] of Object.entries(schema)) {
    const nodeScope: Scope = { ...scope, path: [...scope.path, key] };

    if (isActionNode(node)) {
      mountAction(nodeScope, key, node);
      continue;
    }

    if (isFolderNode(node)) {
      mountFolder(nodeScope, key, node);
      continue;
    }

    // Tolerate falsy or conditional entries
    if (!isControlNode(node)) continue;

    mountControl(nodeScope, key, node);
  }
}

/** @internal Mounts a schema into an existing inspector group. */
export function mountControls(
  adapter: ControlsAdapter,
  group: InspectorGroup,
  getSchema: () => Schema,
  rootName?: string,
  listen?: ListenOption,
): MountedControls {
  const ctx: MountContext = {
    adapter,
    getSchema,
    rootName,
    disposers: [],
    syncers: [],
  };
  const rootListen = resolveListen(listen, null, rootName ?? "Inspector");

  withRollback(
    () =>
      mountSchema(
        {
          ctx,
          group,
          path: [],
          listen: rootListen,
          isParentVisible: () => true,
        },
        getSchema(),
      ),
    () => disposeAll(ctx.disposers),
    "controls mount error",
  );

  return {
    sync: () => {
      for (const run of ctx.syncers) run();
    },
    dispose: () => {
      // Clearing both arrays makes repeated dispose() and later sync() calls no-ops
      ctx.syncers.length = 0;
      disposeAll(ctx.disposers);
    },
  };
}

/** @internal Mounts a schema as a root panel on the renderer's Inspector. */
export function mountInspectorControls(
  renderer: WebGPURenderer,
  name: string,
  getSchema: () => Schema,
  options?: MountOptions,
): MountedControls {
  const adapter = InspectorAdapter.forRenderer(renderer);
  const root = adapter.acquireRoot(name, { collapsed: options?.collapsed });

  const controls = withRollback(
    () => mountControls(adapter, root.group, getSchema, name, options?.listen),
    () => root.dispose(),
    "root mount error",
  );

  return {
    sync: controls.sync,
    // disposeAll runs in reverse, so controls dispose before the root group
    dispose: once(() => disposeAll([root.dispose, controls.dispose])),
  };
}
