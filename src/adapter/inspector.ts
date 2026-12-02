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
import { isRecord } from "../utils/guards";
import { createError, logError, warnOnce } from "../utils/log";

type Shared<T> = {
  readonly value: T;
  count: number;
};

type GroupHandle = {
  readonly group: Group;
  readonly dispose: Dispose;
};

type SelectOptions<T> = {
  readonly options: readonly T[] | Readonly<Record<string, T>>;
};

type Editor<T = unknown> = {
  name(label: string): unknown;
  info(text: string): unknown;
  setValue(value: T): unknown;
  getValue(): T;
};

// Events stopped on the inspector DOM so UI interactions don't reach the canvas
// pointermove and pointerup are omitted so ValueNumber drags still reach document listeners
const STOP_PROPAGATION_EVENTS = [
  "pointerdown",
  "click",
  "dblclick",
  "contextmenu",
  "wheel",
  "keydown",
  "keyup",
] as const;
const stopPropagation = (event: Event) => event.stopPropagation();

/** Wraps a disposer so it only runs once. */
function once(fn: Dispose): Dispose {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}

/** Gets or creates a shared entry and returns it with a `dispose` callback. */
function acquireShared<K, V>(
  map: Map<K, Shared<V>>,
  key: K,
  create: () => V,
  destroy: (value: V) => void,
): { value: V; dispose: Dispose } {
  const entry = map.get(key) ?? { value: create(), count: 0 };
  map.set(key, entry);
  entry.count++;

  return {
    value: entry.value,
    dispose: once(() => {
      entry.count--;
      if (entry.count > 0) return;

      try {
        destroy(entry.value);
      } finally {
        if (map.get(key) === entry) map.delete(key);
      }
    }),
  };
}

/** Checks whether `value` exposes `createParameters` (renderer defaults to InspectorBase). */
function hasCreateParameters(value: unknown): value is Inspector {
  return isRecord(value) && typeof value.createParameters === "function";
}

/** Validates numeric limits, warning and dropping invalid min/max/step values. */
function sanitizeNumberOptions(
  spec: ControlSpec & NumberOptions,
): NumberOptions {
  const { name, min, max, step } = spec;

  const finiteBounds =
    (min === undefined || Number.isFinite(min)) &&
    (max === undefined || Number.isFinite(max));
  if (!finiteBounds)
    warnOnce(
      `"${name}": \`min\` and \`max\` must be finite numbers, limits ignored.`,
    );

  const validRange =
    finiteBounds && (min === undefined || max === undefined || min <= max);
  if (finiteBounds && !validRange)
    warnOnce(
      `"${name}": \`min\` (${min}) cannot exceed \`max\` (${max}), limits ignored.`,
    );

  const validStep = step === undefined || (Number.isFinite(step) && step > 0);
  if (!validStep)
    warnOnce(`"${name}": \`step\` must be greater than 0, ignored.`);

  return {
    min: validRange ? min : undefined,
    max: validRange ? max : undefined,
    step: validStep ? step : undefined,
  };
}

/** @internal Returns the renderer's Inspector, attaching a full one if needed. */
export function ensureInspector(renderer: WebGPURenderer): Inspector {
  if (hasCreateParameters(renderer.inspector)) return renderer.inspector;

  const inspector = new Inspector();
  for (const type of STOP_PROPAGATION_EVENTS) {
    inspector.domElement.addEventListener(type, stopPropagation);
  }
  renderer.inspector = inspector;
  return inspector;
}

/** @internal Manages shared groups, folders, and editors for an Inspector. */
export class InspectorAdapter {
  private static readonly instances = new WeakMap<
    Inspector,
    InspectorAdapter
  >();
  private readonly roots = new Map<string, Shared<Group>>();
  private readonly subfolders = new WeakMap<
    Group,
    Map<string, Shared<Group>>
  >();

  private constructor(private readonly inspector: Inspector) {}

  /** Returns or creates the adapter for an Inspector instance. */
  static forInspector(inspector: Inspector): InspectorAdapter {
    let adapter = InspectorAdapter.instances.get(inspector);
    if (!adapter) {
      adapter = new InspectorAdapter(inspector);
      InspectorAdapter.instances.set(inspector, adapter);
    }
    return adapter;
  }

  /** Returns or creates the adapter for a WebGPU renderer. */
  static forRenderer(renderer: WebGPURenderer): InspectorAdapter {
    return InspectorAdapter.forInspector(ensureInspector(renderer));
  }

  /** Acquires a shared root group by name. */
  acquireRoot(name: string, options?: FolderOptions): GroupHandle {
    const { value, dispose } = acquireShared(
      this.roots,
      name,
      () =>
        this.applyFolderOptions(this.inspector.createParameters(name), options),
      (group) => removeRoot(group),
    );
    return { group: value, dispose };
  }

  /** Acquires a shared subfolder inside `parent`. */
  acquireFolder(
    parent: Group,
    name: string,
    options?: FolderOptions,
  ): GroupHandle {
    let folders = this.subfolders.get(parent);
    if (!folders) {
      folders = new Map();
      this.subfolders.set(parent, folders);
    }

    const { value, dispose } = acquireShared(
      folders,
      name,
      () => this.applyFolderOptions(parent.addFolder(name), options),
      (child) => removeFolder(parent, child),
    );
    return { group: value, dispose };
  }

  /** Adds a number input, or a slider when both min and max are set. */
  addNumber(
    group: Group,
    slot: Slot<number>,
    spec: ControlSpec & NumberOptions,
  ): ControlHandle<number> {
    const { min, max, step } = sanitizeNumberOptions(spec);
    const isSlider = min !== undefined && max !== undefined;

    // Assigned once mountEditor returns so guardedSlot can update the editor
    let push: (value: number) => void = () => {};

    const guardedSlot: Slot<number> = {
      get: () => slot.get(),
      set: (value) => {
        // Cleared unbounded inputs return -Infinity (or NaN), so revert to the last valid value
        if (!Number.isFinite(value)) {
          push(slot.get());
          return;
        }

        // Setting min without max breaks Three.js dragging, so clamp min-only inputs here
        if (!isSlider && min !== undefined && value < min) {
          slot.set(min);
          push(min);
          return;
        }

        slot.set(value);
      },
    };
    const handle = this.mountEditor(
      group,
      guardedSlot,
      spec,
      (proxy) => {
        if (isSlider) return group.add(proxy, "val", min, max, step);
        return group.add(proxy, "val");
      },
      (editor) => {
        if (!isSlider) applyNumberLimits(editor, { max, step });
      },
    );

    push = handle.push;
    return handle;
  }

  /** Adds a checkbox control. */
  addBoolean(
    group: Group,
    slot: Slot<boolean>,
    spec: ControlSpec,
  ): ControlHandle<boolean> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.add(proxy, "val"),
    );
  }

  /** Adds a text input control. */
  addText(
    group: Group,
    slot: Slot<string>,
    spec: ControlSpec,
  ): ControlHandle<string> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.add(proxy, "val"),
    );
  }

  /** Adds a color picker control. */
  addColor(
    group: Group,
    slot: Slot<number>,
    spec: ControlSpec,
  ): ControlHandle<number> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.addColor(proxy, "val"),
    );
  }

  /** Adds a dropdown select control. */
  addSelect<T extends string | number | boolean>(
    group: Group,
    slot: Slot<T>,
    spec: ControlSpec & SelectOptions<T>,
  ): ControlHandle<T> {
    return this.mountEditor(group, slot, spec, (proxy) =>
      group.add(proxy, "val", spec.options),
    );
  }

  /** Adds a clickable action button. */
  addAction(group: Group, run: () => void, spec: ControlSpec): Dispose {
    const editor = this.configureEditor(
      group,
      group.add({ val: run }, "val"),
      spec,
    );
    return once(() => removeEditor(group, editor));
  }

  /** Closes the group if `options.collapsed` is true and returns it. */
  private applyFolderOptions(group: Group, options?: FolderOptions): Group {
    if (options?.collapsed) group.close();
    return group;
  }

  /** Labels and configures a new editor, rolling it back if setup throws. */
  private configureEditor<T>(
    group: Group,
    createdEditor: unknown,
    spec: ControlSpec,
    setup?: (editor: Editor<T>) => void,
  ): Editor<T> {
    if (createdEditor == null) {
      throw createError(
        `Inspector could not create an editor for "${spec.name}".`,
      );
    }

    const editor = createdEditor as Editor<T>;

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

  /** Binds a Slot to a Three.js editor via a proxy and returns a ControlHandle. */
  private mountEditor<T>(
    group: Group,
    slot: Slot<T>,
    spec: ControlSpec,
    create: (proxy: { val: T }) => unknown,
    setup?: (editor: Editor<T>) => void,
  ): ControlHandle<T> {
    // Prevents push() from re-entering slot.set() when Three.js fires its change handler
    let syncing = false;

    const proxy = {
      get val() {
        return slot.get();
      },
      set val(value: T) {
        if (syncing) return;
        slot.set(value);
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
