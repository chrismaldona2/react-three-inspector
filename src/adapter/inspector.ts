import { Inspector } from "three/addons/inspector/Inspector.js";
import type { WebGPURenderer } from "three/webgpu";
import type {
  ControlHandle,
  ControlSpec,
  GroupHandle,
  GroupOptions,
  InspectorGroup,
  NodeHandle,
  Slot,
} from "../internal-types";
import type { Choice, Choices, NumberOptions } from "../types";
import { isRecord } from "../utils/guards";
import { once, withRollback } from "../utils/lifecycle";
import { InspectorError, warnOnce } from "../utils/log";
import {
  applyNumberLimits,
  assertInspectorEditor,
  assertRuntimeGroup,
  assertValueEditor,
  removeEditor,
  removeFolder,
  removeRoot,
  type InspectorEditor,
  type ValueEditor,
} from "./internals";
import { bindInspectorVisibility } from "./visibility";

type Shared<T> = {
  readonly value: T;
  count: number;

  /** Number of active holders keeping this shared group visible; hidden only when 0. */
  visibleCount: number;
  readonly updateVisibility: (visible: boolean) => void;
};

type Hideable = {
  show(): unknown;
  hide(): unknown;
};

type EditorHooks<T> = {
  readonly setup?: (editor: ValueEditor<T>) => void;

  /** Returns the value to commit, or `null` to reject the edit and revert the UI. */
  readonly normalize?: (value: T) => T | null;
  readonly canPush?: (value: T) => boolean;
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

function isTextEntry(el: Element | null): boolean {
  if (el === null || el.tagName !== "INPUT") return false;
  const { type } = el as HTMLInputElement;
  return type === "text" || type === "number";
}

function isFiniteOrUndefined(value: number | undefined): boolean {
  return value === undefined || Number.isFinite(value);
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
    if (dragging || !win) return;
    dragging = true;
    win.addEventListener("pointerup", stopDrag);
    win.addEventListener("pointercancel", stopDrag);
  };

  domElement.addEventListener("pointerdown", startDrag);

  return {
    isBusy: () => {
      if (dragging) return true;
      const active = doc.activeElement;
      return isTextEntry(active) && domElement.contains(active);
    },
    dispose: () => {
      domElement.removeEventListener("pointerdown", startDrag);
      stopDrag();
    },
  };
}

/** Returns a visibility toggle that skips redundant show/hide calls. Assumes `node` starts visible. */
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
): NodeHandle & { readonly value: V } {
  let entry = map.get(key);
  if (!entry) {
    const value = create();
    entry = {
      value,
      count: 0,
      visibleCount: 0,
      updateVisibility: createVisibility(value),
    };
    map.set(key, entry);
  }

  const refresh = () => entry.updateVisibility(entry.visibleCount > 0);

  entry.count++;
  entry.visibleCount++;
  refresh();

  let visible = true;
  let disposed = false;

  return {
    value: entry.value,
    setVisible: (next: boolean) => {
      if (disposed || next === visible) return;
      visible = next;
      entry.visibleCount += next ? 1 : -1;
      refresh();
    },
    dispose: once(() => {
      disposed = true;
      if (visible) entry.visibleCount--;
      if (--entry.count > 0) {
        refresh();
        return;
      }

      map.delete(key);
      destroy(entry.value);
    }),
  };
}

/** Checks whether `value` is a full Three.js `Inspector` instance. */
function isFullInspector(value: unknown): value is Inspector {
  // Three attaches a minimal `InspectorBase` by default; only the full `Inspector` has `createParameters`.
  return (
    isRecord(value) &&
    typeof value.createParameters === "function" &&
    isRecord(value.domElement) &&
    typeof value.domElement.addEventListener === "function"
  );
}

/** Validates numeric limits, warning and dropping invalid min/max/step values. */
function sanitizeNumberOptions({
  name,
  min,
  max,
  step,
}: ControlSpec & NumberOptions): NumberOptions {
  let bounds: NumberOptions = { min, max };

  if (!isFiniteOrUndefined(min) || !isFiniteOrUndefined(max)) {
    warnOnce(
      `"${name}": \`min\` and \`max\` must be finite numbers, limits ignored.`,
    );
    bounds = {};
  } else if (min !== undefined && max !== undefined && min > max) {
    warnOnce(
      `"${name}": \`min\` (${min}) cannot exceed \`max\` (${max}), limits ignored.`,
    );
    bounds = {};
  }

  const validStep = step === undefined || (Number.isFinite(step) && step > 0);
  if (!validStep)
    warnOnce(`"${name}": \`step\` must be greater than 0, ignored.`);

  return { ...bounds, step: validStep ? step : undefined };
}

/** Validates a newly created group's runtime shape and applies initial options. */
function configureGroup(
  group: InspectorGroup,
  options?: GroupOptions,
): InspectorGroup {
  assertRuntimeGroup(group);
  if (options?.collapsed) group.close();
  return group;
}

/** Validates and configures a newly created editor, rolling it back if setup throws. */
function configureEditor(
  group: InspectorGroup,
  createdEditor: unknown,
  spec: ControlSpec,
  setup?: (editor: InspectorEditor) => void,
): InspectorEditor {
  if (createdEditor == null)
    throw new InspectorError(
      `Inspector could not create an editor for "${spec.name}".`,
    );

  return withRollback(
    () => {
      assertInspectorEditor(createdEditor);
      createdEditor.name(spec.name);
      if (spec.info !== undefined) createdEditor.info(spec.info);
      setup?.(createdEditor);
      return createdEditor;
    },
    () => removeEditor(group, createdEditor),
    "editor setup error",
  );
}

/** Validates and configures a value editor, rolling it back if setup throws. */
function configureValueEditor<T>(
  group: InspectorGroup,
  createdEditor: unknown,
  spec: ControlSpec,
  setup?: (editor: ValueEditor<T>) => void,
): ValueEditor<T> {
  return configureEditor(group, createdEditor, spec, (editor) => {
    assertValueEditor<T>(editor);
    setup?.(editor);
  }) as ValueEditor<T>;
}

/** Binds a slot to a Three.js value editor. */
function mountEditor<T>(
  group: InspectorGroup,
  slot: Slot<T>,
  spec: ControlSpec,
  create: (proxy: { val: T }) => unknown,
  hooks?: EditorHooks<T>,
): ControlHandle<T> {
  // Prevents push() from re-entering slot.set() when Three.js fires its change handler
  let syncing = false;
  let editor: ValueEditor<T> | null = null;

  const push = (value: T) => {
    if (editor === null || Object.is(editor.getValue(), value)) return;
    if (hooks?.canPush && !hooks.canPush(value)) return;
    syncing = true;

    try {
      editor.setValue(value);
    } finally {
      syncing = false;
    }
  };

  const proxy = {
    get val() {
      return slot.get();
    },
    set val(value: T) {
      if (syncing) return;
      const next = hooks?.normalize ? hooks.normalize(value) : value;
      if (next === null) {
        push(slot.get());
        return;
      }
      slot.set(next);
      if (!Object.is(next, value)) push(next);
    },
  };

  const created = configureValueEditor<T>(
    group,
    create(proxy),
    spec,
    hooks?.setup,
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

function guardEvents(inspector: Inspector): void {
  for (const type of STOP_PROPAGATION_EVENTS)
    inspector.domElement.addEventListener(type, stopPropagation);
}

/** @internal Ensures `renderer` has a full Three.js `Inspector`. */
export function ensureInspector(renderer: WebGPURenderer): Inspector {
  if (isFullInspector(renderer.inspector)) {
    guardEvents(renderer.inspector);
    bindInspectorVisibility(renderer.inspector);
    return renderer.inspector;
  }

  const inspector = new Inspector();
  guardEvents(inspector);
  bindInspectorVisibility(inspector);
  renderer.inspector = inspector;
  return inspector;
}

/** @internal Manages shared groups, folders, and editors for an Inspector. */
export class InspectorAdapter {
  private static readonly instances = new WeakMap<
    Inspector,
    InspectorAdapter
  >();
  private readonly roots = new Map<string, Shared<InspectorGroup>>();
  private readonly subfolders = new WeakMap<
    InspectorGroup,
    Map<string, Shared<InspectorGroup>>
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
    const { value, ...handle } = acquireShared(
      this.roots,
      name,
      () => configureGroup(this.inspector.createParameters(name), options),
      removeRoot,
    );
    return { group: value, ...handle };
  }

  /** Acquires a shared subfolder inside `parent`. */
  acquireFolder(
    parent: InspectorGroup,
    name: string,
    options?: GroupOptions,
  ): GroupHandle {
    let folders = this.subfolders.get(parent);
    if (!folders) {
      folders = new Map();
      this.subfolders.set(parent, folders);
    }

    const { value, ...handle } = acquireShared(
      folders,
      name,
      () => configureGroup(parent.addFolder(name), options),
      (child) => removeFolder(parent, child),
    );
    return { group: value, ...handle };
  }

  /** Adds a number input, or a slider when both min and max are set. */
  addNumber(
    group: InspectorGroup,
    slot: Slot<number>,
    spec: ControlSpec & NumberOptions,
  ): ControlHandle<number> {
    const { min, max, step } = sanitizeNumberOptions(spec);
    const isSlider = min !== undefined && max !== undefined;

    return mountEditor(
      group,
      slot,
      spec,
      (proxy) =>
        isSlider
          ? group.add(proxy, "val", min, max, step)
          : group.add(proxy, "val"),
      {
        setup: (editor) => {
          // `min` is intentionally omitted here because min-only breaks Three.js dragging
          if (!isSlider) applyNumberLimits(editor, { max, step });
        },
        normalize: (value) => {
          // Cleared unbounded inputs return -Infinity (or NaN), so revert to the last valid value
          if (!Number.isFinite(value)) return null;
          if (!isSlider && min !== undefined && value < min) return min;
          return value;
        },
      },
    );
  }

  addBoolean(
    group: InspectorGroup,
    slot: Slot<boolean>,
    spec: ControlSpec,
  ): ControlHandle<boolean> {
    return mountEditor(group, slot, spec, (proxy) => group.add(proxy, "val"));
  }

  addText(
    group: InspectorGroup,
    slot: Slot<string>,
    spec: ControlSpec,
  ): ControlHandle<string> {
    return mountEditor(group, slot, spec, (proxy) => group.add(proxy, "val"));
  }

  addColor(
    group: InspectorGroup,
    slot: Slot<number>,
    spec: ControlSpec,
  ): ControlHandle<number> {
    return mountEditor(group, slot, spec, (proxy) =>
      group.addColor(proxy, "val"),
    );
  }

  addSelect<T extends Choice>(
    group: InspectorGroup,
    slot: Slot<T>,
    spec: ControlSpec & { readonly options: Choices<T> },
  ): ControlHandle<T> {
    const allowedValues = new Set<T>(Object.values(spec.options));
    return mountEditor(
      group,
      slot,
      spec,
      (proxy) => group.add(proxy, "val", spec.options),
      { canPush: (value) => allowedValues.has(value) },
    );
  }

  addAction(
    group: InspectorGroup,
    run: () => void,
    spec: ControlSpec,
  ): NodeHandle {
    const editor = configureEditor(group, group.add({ val: run }, "val"), spec);
    return {
      setVisible: createVisibility(editor),
      dispose: once(() => removeEditor(group, editor)),
    };
  }
}
