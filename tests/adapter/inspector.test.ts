import { describe, expect, it, vi } from "vitest";
import type { Inspector } from "three/addons/inspector/Inspector.js";
import type { WebGPURenderer } from "three/webgpu";
import { ensureInspector, InspectorAdapter } from "../../src/adapter/inspector";
import { assertRuntimeGroup } from "../../src/adapter/internals";
import type { Slot, Group } from "../../src/internal-types";
import { Parameters } from "three/examples/jsm/inspector/tabs/Parameters.js";

function createTestAdapter() {
  const tab = new Parameters({} as string);
  const fakeInspector = {
    createParameters: (name: string) => tab.createGroup(name),
  } as Inspector;

  return {
    tab,
    adapter: InspectorAdapter.forInspector(fakeInspector),
  };
}

function getInput(group: Group): HTMLInputElement {
  assertRuntimeGroup(group);
  const input = group.paramList.domElement.querySelector("input");
  expect(input).toBeInstanceOf(HTMLInputElement);
  return input as HTMLInputElement;
}

describe("InspectorAdapter", () => {
  it("shares a root group across multiple acquirers and removes it only after all dispose", () => {
    const { adapter } = createTestAdapter();

    const first = adapter.acquireRoot("Shared");
    const second = adapter.acquireRoot("Shared");

    expect(second.group).toBe(first.group);
    assertRuntimeGroup(first.group);
    expect(first.group.parameters.groups).toHaveLength(1);

    // First dispose leaves the shared group mounted
    first.dispose();
    expect(first.group.parameters.groups).toHaveLength(1);

    // Double disposing the first handle is a no-op (does not decrement twice)
    first.dispose();
    expect(first.group.parameters.groups).toHaveLength(1);

    // Final dispose removes the root group
    second.dispose();
    expect(first.group.parameters.groups).toHaveLength(0);
  });

  it("shares nested folders by name and disposes them safely", () => {
    const { adapter } = createTestAdapter();
    const root = adapter.acquireRoot("Root");

    const f1 = adapter.acquireFolder(root.group, "Transform");
    const f2 = adapter.acquireFolder(root.group, "Transform");
    expect(f2.group).toBe(f1.group);

    f1.dispose();
    f1.dispose(); // Idempotent
    f2.dispose();
    root.dispose();
  });

  it("does not re-enter the slot setter when push() updates an editor", () => {
    const { adapter } = createTestAdapter();
    const root = adapter.acquireRoot("SyncGuard");

    let current = 1;
    const set = vi.fn((next: number) => {
      current = next;
    });
    const slot: Slot<number> = { get: () => current, set };

    const handle = adapter.addNumber(root.group, slot, {
      name: "speed",
      min: 0,
      max: 10,
      step: 0.5,
    });

    handle.push(4);
    expect(set).not.toHaveBeenCalled();

    // Pushing the same value again is a no-op
    handle.push(4);
    expect(set).not.toHaveBeenCalled();

    handle.dispose();
    root.dispose();
  });

  it("clamps min-only numbers and reverts non-finite input values", () => {
    const { adapter } = createTestAdapter();
    const root = adapter.acquireRoot("NumberGuard");

    let current = 5;
    const set = vi.fn((next: number) => {
      current = next;
    });
    const slot: Slot<number> = { get: () => current, set };

    const handle = adapter.addNumber(root.group, slot, {
      name: "height",
      min: 0,
    });

    assertRuntimeGroup(root.group);
    const input = getInput(root.group);

    // Value below min should clamp to 0
    input.value = "-10";
    input.dispatchEvent(new Event("change"));
    expect(current).toBe(0);
    expect(input.value).toBe("0");

    // Empty or non finite inputs should revert to the last valid value
    current = 7;
    handle.push(7);
    input.value = "";
    input.dispatchEvent(new Event("change"));
    expect(current).toBe(7);
    expect(input.value).toBe("7");

    handle.dispose();
    root.dispose();
  });

  it("mounts and disposes boolean, text, select, color, and action controls", () => {
    const { adapter } = createTestAdapter();
    const root = adapter.acquireRoot("AllControls");
    assertRuntimeGroup(root.group);

    let flag = true;
    let text = "hello";
    let mode = "a";
    let hex = 0xff0000;
    const onRun = vi.fn();

    const handles = [
      adapter.addBoolean(
        root.group,
        { get: () => flag, set: (v) => (flag = v) },
        { name: "flag" },
      ),
      adapter.addText(
        root.group,
        { get: () => text, set: (v) => (text = v) },
        { name: "text" },
      ),
      adapter.addSelect(
        root.group,
        { get: () => mode, set: (v) => (mode = String(v)) },
        { name: "mode", options: ["a", "b"] },
      ),
      adapter.addColor(
        root.group,
        { get: () => hex, set: (v) => (hex = v) },
        { name: "color" },
      ),
    ];
    const disposeAction = adapter.addAction(root.group, onRun, {
      name: "reset",
    });

    expect(root.group.objects).toHaveLength(5);

    disposeAction();
    for (const h of handles) h.dispose();

    expect(root.group.objects).toHaveLength(0);
    root.dispose();
  });

  it("clamps max-only numbers when a larger value is typed", () => {
    const { adapter } = createTestAdapter();
    const root = adapter.acquireRoot("MaxOnlyGuard");

    let current = 5;
    const set = vi.fn((next: number) => {
      current = next;
    });
    const slot: Slot<number> = { get: () => current, set };

    const handle = adapter.addNumber(root.group, slot, {
      name: "height",
      max: 10,
    });

    assertRuntimeGroup(root.group);
    const input = getInput(root.group);
    expect(input.max).toBe("10");

    input.value = "20";
    input.dispatchEvent(new Event("change"));
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(10);
    expect(current).toBe(10);
    expect(input.value).toBe("10");

    handle.dispose();
    root.dispose();
  });
});

describe("addNumber option sanitizing", () => {
  function mount(limits: { min?: number; max?: number; step?: number }) {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter } = createTestAdapter();
    const root = adapter.acquireRoot("Sanitize");

    let current = 1;
    const slot: Slot<number> = {
      get: () => current,
      set: (v) => (current = v),
    };
    adapter.addNumber(root.group, slot, { name: "n", ...limits });

    assertRuntimeGroup(root.group);
    const input = getInput(root.group);
    return { warn, input, read: () => current };
  }

  function baseline() {
    const { input } = mount({});
    return { min: input.min, max: input.max, step: input.step };
  }

  it.each([
    ["min > max", { min: 10, max: 0 }],
    ["NaN min", { min: NaN, max: 10 }],
    ["Infinity max", { min: 0, max: Infinity }],
    ["-Infinity min", { min: -Infinity, max: 10 }],
  ])("warns once and ignores limits for %s", (_label, limits) => {
    const base = baseline();
    const { warn, input, read } = mount(limits);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(input.min).toBe(base.min);
    expect(input.max).toBe(base.max);

    input.value = "999";
    input.dispatchEvent(new Event("change"));
    expect(read()).toBe(999);
    input.value = "-999";
    input.dispatchEvent(new Event("change"));
    expect(read()).toBe(-999);
  });

  it.each([0, -1, NaN, Infinity])("warns once and ignores step %s", (step) => {
    const base = baseline();
    const { warn, input } = mount({ step });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(input.step).toBe(base.step);
  });

  it("keeps valid bounds when only step is invalid", () => {
    const { warn, input } = mount({ min: 0, max: 10, step: 0 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(input.min).toBe("0");
    expect(input.max).toBe("10");
  });

  it("applies a valid step without warning", () => {
    const { warn, input } = mount({ step: 0.5 });
    expect(warn).not.toHaveBeenCalled();
    expect(input.step).toBe("0.5");
  });
});

describe("ensureInspector", () => {
  it.each([
    "pointerdown",
    "click",
    "dblclick",
    "contextmenu",
    "wheel",
    "keydown",
    "keyup",
  ])("stops %s from bubbling out of the inspector DOM", (type) => {
    const fakeRenderer = { inspector: undefined } as unknown as WebGPURenderer;
    const inspector = ensureInspector(fakeRenderer);
    const parent = document.createElement("div");
    parent.appendChild(inspector.domElement);

    const parentSpy = vi.fn();
    parent.addEventListener(type, parentSpy);
    inspector.domElement.dispatchEvent(new Event(type, { bubbles: true }));
    expect(parentSpy).not.toHaveBeenCalled();
  });

  it.each(["pointermove", "pointerup"])(
    "lets %s bubble so number drags reach document listeners",
    (type) => {
      const fakeRenderer = {
        inspector: undefined,
      } as unknown as WebGPURenderer;
      const inspector = ensureInspector(fakeRenderer);
      const parent = document.createElement("div");
      parent.appendChild(inspector.domElement);

      const parentSpy = vi.fn();
      parent.addEventListener(type, parentSpy);
      inspector.domElement.dispatchEvent(new Event(type, { bubbles: true }));
      expect(parentSpy).toHaveBeenCalledTimes(1);
    },
  );

  it("preserves an existing user-created Inspector", () => {
    const existing = { createParameters: vi.fn() } as unknown as Inspector;
    const fakeRenderer = { inspector: existing } as unknown as WebGPURenderer;

    expect(ensureInspector(fakeRenderer)).toBe(existing);
    expect(fakeRenderer.inspector).toBe(existing);
  });

  it("replaces a base inspector without createParameters and is idempotent", () => {
    const fakeRenderer = { inspector: {} } as unknown as WebGPURenderer;
    const inspector = ensureInspector(fakeRenderer);

    expect(fakeRenderer.inspector).toBe(inspector);
    expect(typeof inspector.createParameters).toBe("function");
    expect(ensureInspector(fakeRenderer)).toBe(inspector);
  });
});
