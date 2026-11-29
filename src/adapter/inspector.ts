import { Inspector } from "three/addons/inspector/Inspector.js";
import type { WebGPURenderer } from "three/webgpu";
import {
  applyNumberLimits,
  removeEditor,
  removeFolder,
  removeRoot,
} from "./internals";
import type {
  ControlHandle,
  ControlSpec,
  Dispose,
  FolderOptions,
  Group,
  NumberOptions,
  Slot,
} from "../types";
import { createError, logError, warnOnce } from "../utils/log";

const STOP_EVENTS = [
  "pointerdown",
  "click",
  "dblclick",
  "contextmenu",
  "wheel",
  "keydown",
  "keyup",
] as const;

interface Shared<T> {
  readonly value: T;
  users: number;
}

interface Editor<T = unknown> {
  name(label: string): unknown;
  info(text: string): unknown;
  setValue(value: T): unknown;
  getValue(): T;
}

function once(fn: Dispose): Dispose {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}

function acquire<K, V>(
  map: Map<K, Shared<V>>,
  key: K,
  create: () => V,
  destroy: (value: V) => void,
): { value: V; dispose: Dispose } {
  let entry = map.get(key);
  if (!entry) {
    entry = { value: create(), users: 0 };
    map.set(key, entry);
  }
  entry.users++;

  const owned = entry;
  return {
    value: owned.value,
    dispose: once(() => {
      if (--owned.users > 0) return;
      try {
        destroy(owned.value);
      } finally {
        if (map.get(key) === owned) map.delete(key);
      }
    }),
  };
}

function isCompatibleInspector(candidate: unknown): candidate is Inspector {
  return (
    candidate instanceof Inspector ||
    (typeof candidate === "object" &&
      candidate !== null &&
      "createParameters" in candidate &&
      typeof candidate.createParameters === "function")
  );
}

export function createInspector(options?: {
  readonly stopPropagation?: boolean;
}): Inspector {
  const inspector = new Inspector();

  if (options?.stopPropagation !== false) {
    for (const type of STOP_EVENTS) {
      inspector.domElement.addEventListener(type, (e) => e.stopPropagation());
    }
  }

  return inspector;
}

export function ensureInspector(renderer: WebGPURenderer): Inspector {
  if (isCompatibleInspector(renderer.inspector)) {
    return renderer.inspector;
  }

  const inspector = createInspector();
  renderer.inspector = inspector;
  return inspector;
}

const adapters = new WeakMap<Inspector, InspectorAdapter>();

export class InspectorAdapter {
  private readonly inspector: Inspector;
  private readonly roots = new Map<string, Shared<Group>>();
  private readonly subfolders = new WeakMap<
    Group,
    Map<string, Shared<Group>>
  >();

  private constructor(inspector: Inspector) {
    this.inspector = inspector;
  }

  static forInspector(inspector: Inspector): InspectorAdapter {
    let adapter = adapters.get(inspector);
    if (!adapter) {
      adapter = new InspectorAdapter(inspector);
      adapters.set(inspector, adapter);
    }
    return adapter;
  }

  static forRenderer(renderer: WebGPURenderer): InspectorAdapter {
    return InspectorAdapter.forInspector(ensureInspector(renderer));
  }

  acquireRoot(
    name: string,
    options?: FolderOptions,
  ): { group: Group; dispose: Dispose } {
    const { value, dispose } = acquire(
      this.roots,
      name,
      () =>
        this.applyFolderOptions(this.inspector.createParameters(name), options),
      (group) => removeRoot(group),
    );
    return { group: value, dispose };
  }

  acquireFolder(
    parent: Group,
    name: string,
    options?: FolderOptions,
  ): { group: Group; dispose: Dispose } {
    let siblings = this.subfolders.get(parent);
    if (!siblings) {
      siblings = new Map();
      this.subfolders.set(parent, siblings);
    }

    const { value, dispose } = acquire(
      siblings,
      name,
      () => this.applyFolderOptions(parent.addFolder(name), options),
      (child) => removeFolder(parent, child),
    );
    return { group: value, dispose };
  }

  addNumber(
    group: Group,
    slot: Slot<number>,
    spec: ControlSpec & NumberOptions,
  ): ControlHandle<number> {
    const validRange =
      spec.min === undefined || spec.max === undefined || spec.min <= spec.max;

    const min = validRange ? spec.min : undefined;
    const max = validRange ? spec.max : undefined;
    const step =
      spec.step !== undefined && spec.step > 0 ? spec.step : undefined;

    if (!validRange)
      warnOnce(
        `"${spec.name}": \`min\` (${spec.min}) cannot exceed \`max\` (${spec.max}), limits ignored.`,
      );

    if (spec.step !== undefined && step === undefined)
      warnOnce(`"${spec.name}": \`step\` must be greater than 0, ignored.`);

    const isBounded = min !== undefined && max !== undefined;
    const isMinOnly = min !== undefined && max === undefined;
    let push = (_value: number) => {};

    const guardedSlot: Slot<number> = {
      get: () => slot.get(),
      set: (value) => {
        if (!Number.isFinite(value)) {
          push(slot.get());
          return;
        }

        if (isMinOnly && value < min) {
          slot.set(min);
          push(min);
          return;
        }

        slot.set(value);
      },
    };

    const handle: ControlHandle<number> = isBounded
      ? this.mountEditor(group, guardedSlot, spec, (proxy) =>
          group.add(proxy, "val", min, max, step),
        )
      : this.mountEditor(
          group,
          guardedSlot,
          spec,
          (proxy) => group.add(proxy, "val"),
          (editor) =>
            applyNumberLimits(editor, {
              min: isMinOnly ? undefined : min,
              max,
              step,
            }),
        );

    push = handle.push;
    return handle;
  }

  addBoolean(
    group: Group,
    slot: Slot<boolean>,
    spec: ControlSpec,
  ): ControlHandle<boolean> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.add(proxy, "val"),
    );
  }

  addText(
    group: Group,
    slot: Slot<string>,
    spec: ControlSpec,
  ): ControlHandle<string> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.add(proxy, "val"),
    );
  }

  addColor(
    group: Group,
    slot: Slot<number>,
    spec: ControlSpec,
  ): ControlHandle<number> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.addColor(proxy, "val"),
    );
  }

  addSelect<T extends string | number | boolean>(
    group: Group,
    slot: Slot<T>,
    spec: ControlSpec & {
      readonly options: readonly T[] | Readonly<Record<string, T>>;
    },
  ): ControlHandle<T> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.add(proxy, "val", spec.options),
    );
  }

  addAction(group: Group, run: () => void, spec: ControlSpec): Dispose {
    const editor = this.configureEditor(
      group,
      group.add({ val: run }, "val"),
      spec,
    );
    return once(() => removeEditor(group, editor));
  }

  private applyFolderOptions(group: Group, options?: FolderOptions): Group {
    if (options?.collapsed) group.close();
    return group;
  }

  private configureEditor<T>(
    group: Group,
    raw: unknown,
    spec: ControlSpec,
    setup?: (editor: Editor<T>) => void,
  ): Editor<T> {
    if (raw == null)
      throw createError(
        `Inspector could not create an editor for "${spec.name}".`,
      );

    const editor = raw as Editor<T>;

    try {
      editor.name(spec.name);
      if (spec.info !== undefined) editor.info(spec.info);
      setup?.(editor);
    } catch (error) {
      try {
        removeEditor(group, editor);
      } catch (cleanupError) {
        logError("Cleanup failed after editor setup error:", cleanupError);
      }
      throw error;
    }

    return editor;
  }

  private mountEditor<T>(
    group: Group,
    slot: Slot<T>,
    spec: ControlSpec,
    create: (proxy: { val: T }) => unknown,
    setup?: (editor: Editor<T>) => void,
  ): ControlHandle<T> {
    let syncing = false;

    const proxy = {
      get val() {
        return slot.get();
      },
      set val(v: T) {
        if (syncing) return;
        slot.set(v);
      },
    };

    const editor = this.configureEditor(group, create(proxy), spec, setup);

    const push = (value: T) => {
      if (Object.is(editor.getValue(), value)) return;
      syncing = true;
      try {
        editor.setValue(value);
      } finally {
        syncing = false;
      }
    };

    return {
      push,
      dispose: once(() => removeEditor(group, editor)),
    };
  }
}
