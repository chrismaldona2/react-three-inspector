import { Inspector } from "three/addons/inspector/Inspector.js";
import type { WebGPURenderer } from "three/webgpu";
import {
  applyNumberLimits,
  removeEditor,
  removeFolder,
  removeRoot,
  type InspectorEditor,
} from "./internals";
import type {
  ControlHandle,
  ControlSpec,
  Dispose,
  Group,
  GroupHandle,
  GroupOptions,
  NodeHandle,
  Slot,
} from "../internal-types";
import type { NumberOptions } from "../types";
import { isRecord } from "../utils/guards";
import { createError, warnOnce } from "../utils/log";
import { once, withRollback } from "../utils/lifecycle";

type Shared<T> = {
  readonly value: T;
  count: number;
  visibleVotes: number;
  readonly applyVisibility: (visible: boolean) => void;
};

type SelectOptions<T> = {
  readonly options: readonly T[] | Readonly<Record<string, T>>;
};

type Hideable = {
  show(): unknown;
  hide(): unknown;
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

/** Returns true when element is a text or number input. */
function isTextInput(el: Element | null): boolean {
  return (
    el instanceof HTMLInputElement &&
    (el.type === "text" || el.type === "number")
  );
}

/** Tracks when the user is focusing or dragging an editor. */
function trackInteraction(domElement: HTMLElement) {
  let dragging = false;
  const doc = domElement.ownerDocument;
  const win = doc.defaultView;

  const stopDrag = () => {
    if (!dragging) return;
    dragging = false;
    win?.removeEventListener("pointerup", stopDrag);
    win?.removeEventListener("pointercancel", stopDrag);
  };

  const startDrag = () => {
    if (dragging) return;
    dragging = true;
    win?.addEventListener("pointerup", stopDrag);
    win?.addEventListener("pointercancel", stopDrag);
  };

  domElement.addEventListener("pointerdown", startDrag);

  return {
    isBusy: () =>
      dragging ||
      (domElement.contains(doc.activeElement) &&
        isTextInput(doc.activeElement)),
    dispose: () => {
      domElement.removeEventListener("pointerdown", startDrag);
      stopDrag();
    },
  };
}

/** Returns a visibility toggle that skips redundant show/hide calls. */
function createVisibility(node: Hideable): (visible: boolean) => void {
  let shown = true;
  return (visible: boolean) => {
    if (visible === shown) return;
    shown = visible;
    if (visible) node.show();
    else node.hide();
  };
}

/** Returns a shared group with ref-counted disposal and visibility voting. */
function acquireShared<K, V extends Hideable>(
  map: Map<K, Shared<V>>,
  key: K,
  create: () => V,
  destroy: (value: V) => void,
): { value: V; setVisible: (visible: boolean) => void; dispose: Dispose } {
  let entry = map.get(key);
  if (!entry) {
    const value = create();
    entry = {
      value,
      count: 0,
      visibleVotes: 0,
      applyVisibility: createVisibility(value),
    };
    map.set(key, entry);
  }

  entry.count++;
  entry.visibleVotes++;
  entry.applyVisibility(entry.visibleVotes > 0);

  let visible = true;
  let disposed = false;

  return {
    value: entry.value,
    setVisible: (next: boolean) => {
      if (disposed || next === visible) return;
      visible = next;
      entry.visibleVotes += next ? 1 : -1;
      entry.applyVisibility(entry.visibleVotes > 0);
    },
    dispose: once(() => {
      disposed = true;
      if (visible) entry.visibleVotes--;
      entry.count--;

      if (entry.count > 0) {
        entry.applyVisibility(entry.visibleVotes > 0);
        return;
      }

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
  acquireRoot(name: string, options?: GroupOptions): GroupHandle {
    const { value, setVisible, dispose } = acquireShared(
      this.roots,
      name,
      () =>
        this.applyGroupOptions(this.inspector.createParameters(name), options),
      (group) => removeRoot(group),
    );
    return { group: value, setVisible, dispose };
  }

  /** Acquires a shared subfolder inside `parent`. */
  acquireFolder(
    parent: Group,
    name: string,
    options?: GroupOptions,
  ): GroupHandle {
    let folders = this.subfolders.get(parent);
    if (!folders) {
      folders = new Map();
      this.subfolders.set(parent, folders);
    }

    const { value, setVisible, dispose } = acquireShared(
      folders,
      name,
      () => this.applyGroupOptions(parent.addFolder(name), options),
      (child) => removeFolder(parent, child),
    );
    return { group: value, setVisible, dispose };
  }

  /** Adds a number input, or a slider when both min and max are set. */
  addNumber(
    group: Group,
    slot: Slot<number>,
    spec: ControlSpec & NumberOptions,
  ): ControlHandle<number> {
    const { min, max, step } = sanitizeNumberOptions(spec);
    const isSlider = min !== undefined && max !== undefined;

    return this.mountEditor(
      group,
      slot,
      spec,
      (proxy) => {
        if (isSlider) return group.add(proxy, "val", min, max, step);
        return group.add(proxy, "val");
      },
      {
        setup: (editor) => {
          if (!isSlider) applyNumberLimits(editor, { max, step });
        },
        wrapSlot: (inner, push) => ({
          get: () => inner.get(),
          set: (value) => {
            // Cleared unbounded inputs return -Infinity (or NaN), so revert to the last valid value
            if (!Number.isFinite(value)) {
              push(inner.get());
              return;
            }

            // Setting min without max breaks Three.js dragging, so clamp min-only inputs here
            if (!isSlider && min !== undefined && value < min) {
              inner.set(min);
              push(min);
              return;
            }

            inner.set(value);
          },
        }),
      },
    );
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
    const validValues = new Set<T>(
      Array.isArray(spec.options)
        ? spec.options
        : (Object.values(spec.options) as T[]),
    );

    return this.mountEditor(
      group,
      slot,
      spec,
      (proxy) => group.add(proxy, "val", spec.options),
      { canPush: (value) => validValues.has(value) },
    );
  }

  /** Adds a clickable action button. */
  addAction(group: Group, run: () => void, spec: ControlSpec): NodeHandle {
    const editor = this.configureEditor(
      group,
      group.add({ val: run }, "val"),
      spec,
    );
    return {
      setVisible: createVisibility(editor),
      dispose: once(() => removeEditor(group, editor)),
    };
  }

  /** Applies initial folder options to a newly created group. */
  private applyGroupOptions(group: Group, options?: GroupOptions): Group {
    if (options?.collapsed) group.close();
    return group;
  }

  /** Configures a new editor, rolling it back if setup throws. */
  private configureEditor<T>(
    group: Group,
    createdEditor: unknown,
    spec: ControlSpec,
    setup?: (editor: InspectorEditor<T>) => void,
  ): InspectorEditor<T> {
    if (createdEditor == null) {
      throw createError(
        `Inspector could not create an editor for "${spec.name}".`,
      );
    }

    const editor = createdEditor as InspectorEditor<T>;

    return withRollback(
      () => {
        editor.name(spec.name);
        if (spec.info !== undefined) editor.info(spec.info);
        setup?.(editor);
        return editor;
      },
      () => removeEditor(group, editor),
      "editor setup error",
    );
  }

  /** Binds a slot to a Three.js editor. */
  private mountEditor<T>(
    group: Group,
    slot: Slot<T>,
    spec: ControlSpec,
    create: (proxy: { val: T }) => unknown,
    options?: {
      setup?: (editor: InspectorEditor<T>) => void;
      wrapSlot?: (slot: Slot<T>, push: (value: T) => void) => Slot<T>;
      canPush?: (value: T) => boolean;
    },
  ): ControlHandle<T> {
    // Prevents push() from re-entering slot.set() when Three.js fires its change handler
    let syncing = false;
    let editor: InspectorEditor<T> | null = null;

    const push = (value: T) => {
      if (editor === null || Object.is(editor.getValue(), value)) return;
      if (options?.canPush && !options.canPush(value)) return;
      syncing = true;

      try {
        editor.setValue(value);
      } finally {
        syncing = false;
      }
    };

    const activeSlot = options?.wrapSlot ? options.wrapSlot(slot, push) : slot;

    const proxy = {
      get val() {
        return activeSlot.get();
      },
      set val(value: T) {
        if (syncing) return;
        activeSlot.set(value);
      },
    };

    const created = this.configureEditor(
      group,
      create(proxy),
      spec,
      options?.setup,
    );
    editor = created;

    const interaction = trackInteraction(created.domElement);

    return {
      push,
      isBusy: interaction.isBusy,
      setVisible: createVisibility(created),
      dispose: once(() => {
        interaction.dispose();
        removeEditor(group, created);
      }),
    };
  }
}
