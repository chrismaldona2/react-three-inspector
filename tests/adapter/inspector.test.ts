import { describe, expect, it, vi } from "vitest";
import type { Inspector } from "three/addons/inspector/Inspector.js";
import type { WebGPURenderer } from "three/webgpu";
import { ensureInspector, InspectorAdapter } from "../../src/adapter/inspector";
import { assertRuntimeGroup } from "../../src/adapter/internals";
import { configureInspector } from "../../src/config";
import type { InspectorGroup, Slot } from "../../src/internal-types";
import { createFakeInspector, query } from "../helpers";

function createAdapter(): InspectorAdapter {
  return InspectorAdapter.forInspector(createFakeInspector().inspector);
}

function queryGroup<T extends Element>(
  group: InspectorGroup,
  selector: string,
): T {
  assertRuntimeGroup(group);
  return query<T>(group.paramList.domElement, selector);
}

function getInput(group: InspectorGroup): HTMLInputElement {
  return queryGroup<HTMLInputElement>(group, "input");
}

function attachGroup(group: InspectorGroup): () => void {
  assertRuntimeGroup(group);
  const container = group.paramList.domElement.parentElement;
  if (!container) throw new Error("Expected group container element");
  document.body.append(container);
  return () => container.remove();
}

describe("InspectorAdapter", () => {
  it("shares a root group across multiple acquirers and removes it only after all dispose", () => {
    const adapter = createAdapter();

    const first = adapter.acquireRoot("Shared");
    const second = adapter.acquireRoot("Shared");

    expect(second.group).toBe(first.group);
    assertRuntimeGroup(first.group);
    expect(first.group.parameters.groups).toHaveLength(1);

    // First dispose leaves the shared group mounted
    first.dispose();
    expect(first.group.parameters.groups).toHaveLength(1);

    // Repeating dispose does not decrement twice
    first.dispose();
    expect(first.group.parameters.groups).toHaveLength(1);

    // Final dispose removes the root group
    second.dispose();
    expect(first.group.parameters.groups).toHaveLength(0);
  });

  it("shares nested folders by name and disposes them safely", () => {
    const adapter = createAdapter();
    const root = adapter.acquireRoot("Root");

    const f1 = adapter.acquireFolder(root.group, "Transform");
    const f2 = adapter.acquireFolder(root.group, "Transform");
    expect(f2.group).toBe(f1.group);

    f1.dispose();
    f1.dispose();
    f2.dispose();
    root.dispose();
  });

  it("does not re-enter the slot setter when push() updates an editor", () => {
    const adapter = createAdapter();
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
    const adapter = createAdapter();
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

    const input = getInput(root.group);

    // Value below min clamps to 0
    input.value = "-10";
    input.dispatchEvent(new Event("change"));
    expect(current).toBe(0);
    expect(input.value).toBe("0");

    // Empty or non-finite inputs revert to the last valid value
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
    const adapter = createAdapter();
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

    const action = adapter.addAction(root.group, onRun, {
      name: "reset",
    });
    expect(root.group.objects).toHaveLength(5);
    action.dispose();

    for (const h of handles) h.dispose();

    expect(root.group.objects).toHaveLength(0);
    root.dispose();
  });

  it("clamps max-only numbers when a larger value is typed", () => {
    const adapter = createAdapter();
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

  it("marks a control as busy while focused or dragging", () => {
    const adapter = createAdapter();
    const root = adapter.acquireRoot("BusyGuard");

    let value = "hello";
    const handle = adapter.addText(
      root.group,
      { get: () => value, set: (v) => (value = v) },
      { name: "label" },
    );

    const detach = attachGroup(root.group);
    try {
      const input = getInput(root.group);

      expect(handle.isBusy()).toBe(false);

      // Focus
      input.focus();
      expect(handle.isBusy()).toBe(true);
      input.blur();
      expect(handle.isBusy()).toBe(false);

      // Dragging
      input.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(handle.isBusy()).toBe(true);

      window.dispatchEvent(new Event("pointerup"));
      expect(handle.isBusy()).toBe(false);
    } finally {
      handle.dispose();
      root.dispose();
      detach();
    }
  });

  it("does not mark checkboxes or sliders as busy on focus, only while dragging", () => {
    const adapter = createAdapter();
    const root = adapter.acquireRoot("NonTextFocus");

    let flag = true;
    let speed = 0.5;
    const checkbox = adapter.addBoolean(
      root.group,
      { get: () => flag, set: (v) => (flag = v) },
      { name: "flag" },
    );
    const slider = adapter.addNumber(
      root.group,
      { get: () => speed, set: (v) => (speed = v) },
      { name: "speed", min: 0, max: 1 },
    );

    const detach = attachGroup(root.group);
    try {
      const checkInput = queryGroup<HTMLInputElement>(
        root.group,
        'input[type="checkbox"]',
      );
      const rangeInput = queryGroup<HTMLInputElement>(
        root.group,
        'input[type="range"]',
      );

      checkInput.focus();
      expect(checkbox.isBusy()).toBe(false);

      rangeInput.focus();
      expect(slider.isBusy()).toBe(false);

      // Dragging the slider still marks it busy
      rangeInput.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(slider.isBusy()).toBe(true);

      window.dispatchEvent(new Event("pointercancel"));
      expect(slider.isBusy()).toBe(false);
    } finally {
      checkbox.dispose();
      slider.dispose();
      root.dispose();
      detach();
    }
  });

  it("clears dragging and removes window listeners when disposed mid-drag", () => {
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const adapter = createAdapter();
    const root = adapter.acquireRoot("MidDragDispose");

    let value = "hello";
    const handle = adapter.addText(
      root.group,
      { get: () => value, set: (v) => (value = v) },
      { name: "label" },
    );

    const input = getInput(root.group);
    input.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(handle.isBusy()).toBe(true);

    handle.dispose();
    expect(handle.isBusy()).toBe(false);
    expect(removeSpy).toHaveBeenCalledWith("pointerup", expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith(
      "pointercancel",
      expect.any(Function),
    );

    root.dispose();
  });

  it("ignores push() on select controls when the value is not in options", () => {
    const adapter = createAdapter();
    const root = adapter.acquireRoot("SelectGuard");

    let mode = "a";
    const handle = adapter.addSelect(
      root.group,
      { get: () => mode, set: (v) => (mode = String(v)) },
      { name: "mode", options: { A: "a", B: "b" } },
    );

    const select = queryGroup<HTMLSelectElement>(root.group, "select");
    expect(select.value).toBe("A");

    handle.push("unknown");
    expect(select.value).toBe("A");

    handle.push("b");
    expect(select.value).toBe("B");

    handle.dispose();
    root.dispose();
  });

  it("votes on shared folder visibility across multiple acquirers and on dispose", () => {
    const adapter = createAdapter();
    const root = adapter.acquireRoot("VotingRoot");

    const a = adapter.acquireFolder(root.group, "Shared");
    const b = adapter.acquireFolder(root.group, "Shared");
    assertRuntimeGroup(a.group);
    const dom = a.group.paramList.domElement;

    // Hiding one acquirer keeps the shared folder visible
    a.setVisible(false);
    expect(dom.style.display).not.toBe("none");

    // Hiding both hides the folder
    b.setVisible(false);
    expect(dom.style.display).toBe("none");

    // Showing one brings it back
    a.setVisible(true);
    expect(dom.style.display).not.toBe("none");

    // Disposing the last visible acquirer hides the folder while the hidden one remains
    a.dispose();
    expect(dom.style.display).toBe("none");

    // setVisible after dispose is a no-op
    a.setVisible(true);
    expect(dom.style.display).toBe("none");

    // A new visible acquirer shows it again
    const c = adapter.acquireFolder(root.group, "Shared");
    expect(dom.style.display).not.toBe("none");

    b.dispose();
    c.dispose();
    root.dispose();
  });
});

describe("addNumber option sanitizing", () => {
  function mount(limits: { min?: number; max?: number; step?: number }) {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const adapter = createAdapter();
    const root = adapter.acquireRoot("Sanitize");

    let current = 1;
    const slot: Slot<number> = {
      get: () => current,
      set: (v) => (current = v),
    };
    const handle = adapter.addNumber(root.group, slot, {
      name: "n",
      ...limits,
    });

    return {
      warn,
      input: getInput(root.group),
      read: () => current,
      dispose: () => {
        handle.dispose();
        root.dispose();
      },
    };
  }

  function baseline() {
    const { input, dispose } = mount({});
    try {
      return { min: input.min, max: input.max, step: input.step };
    } finally {
      dispose();
    }
  }

  it.each([
    ["min > max", { min: 10, max: 0 }],
    ["NaN min", { min: NaN, max: 10 }],
    ["Infinity max", { min: 0, max: Infinity }],
    ["-Infinity min", { min: -Infinity, max: 10 }],
  ])("warns once and ignores limits for %s", (_label, limits) => {
    const base = baseline();
    const { warn, input, read, dispose } = mount(limits);

    try {
      expect(warn).toHaveBeenCalledTimes(1);
      expect(input.min).toBe(base.min);
      expect(input.max).toBe(base.max);

      input.value = "999";
      input.dispatchEvent(new Event("change"));
      expect(read()).toBe(999);
      input.value = "-999";
      input.dispatchEvent(new Event("change"));
      expect(read()).toBe(-999);
    } finally {
      dispose();
    }
  });

  it.each([0, -1, NaN, Infinity])("warns once and ignores step %s", (step) => {
    const base = baseline();
    const { warn, input, dispose } = mount({ step });

    try {
      expect(warn).toHaveBeenCalledTimes(1);
      expect(input.step).toBe(base.step);
    } finally {
      dispose();
    }
  });

  it("keeps valid bounds when only step is invalid", () => {
    const { warn, input, dispose } = mount({ min: 0, max: 10, step: 0 });
    try {
      expect(warn).toHaveBeenCalledTimes(1);
      expect(input.min).toBe("0");
      expect(input.max).toBe("10");
    } finally {
      dispose();
    }
  });

  it("applies a valid step without warning", () => {
    const { warn, input, dispose } = mount({ step: 0.5 });
    try {
      expect(warn).not.toHaveBeenCalled();
      expect(input.step).toBe("0.5");
    } finally {
      dispose();
    }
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

  it("preserves an existing user-created Inspector, guards events, and binds visibility", () => {
    const domElement = document.createElement("div");
    const parent = document.createElement("div");
    parent.appendChild(domElement);

    const existing = {
      createParameters: vi.fn(),
      domElement,
      getVisible: () => domElement.style.display !== "none",
      setVisible(value: boolean) {
        domElement.style.display = value ? "" : "none";
        return this;
      },
    } as unknown as Inspector;
    const fakeRenderer = { inspector: existing } as unknown as WebGPURenderer;

    expect(ensureInspector(fakeRenderer)).toBe(existing);
    expect(fakeRenderer.inspector).toBe(existing);

    const parentSpy = vi.fn();
    parent.addEventListener("pointerdown", parentSpy);
    domElement.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(parentSpy).not.toHaveBeenCalled();

    configureInspector({ visible: false });
    expect(domElement.style.display).toBe("none");

    configureInspector({ visible: true });
    expect(domElement.style.display).toBe("");
  });

  it("replaces a base inspector without createParameters and is idempotent", () => {
    const fakeRenderer = { inspector: {} } as unknown as WebGPURenderer;
    const inspector = ensureInspector(fakeRenderer);

    expect(fakeRenderer.inspector).toBe(inspector);
    expect(typeof inspector.createParameters).toBe("function");
    expect(ensureInspector(fakeRenderer)).toBe(inspector);
  });

  it("replaces an incomplete inspector missing domElement", () => {
    const incomplete = { createParameters: vi.fn() };
    const fakeRenderer = { inspector: incomplete } as unknown as WebGPURenderer;

    const inspector = ensureInspector(fakeRenderer);
    expect(inspector).not.toBe(incomplete);
    expect(fakeRenderer.inspector).toBe(inspector);
  });

  it("hides a newly created inspector when visible is already false", () => {
    configureInspector({ visible: false });
    const fakeRenderer = { inspector: undefined } as unknown as WebGPURenderer;

    const inspector = ensureInspector(fakeRenderer);
    expect(inspector.getVisible()).toBe(false);
    expect(inspector.domElement.style.display).toBe("none");

    configureInspector({ visible: true });
    expect(inspector.getVisible()).toBe(true);
    expect(inspector.domElement.style.display).toBe("");
  });

  it("does not trigger redundant setVisible calls across repeated ensureInspector calls", () => {
    const domElement = document.createElement("div");
    const setVisible = vi.fn((value: boolean) => {
      domElement.style.display = value ? "" : "none";
    });
    const existing = {
      createParameters: vi.fn(),
      domElement,
      getVisible: () => domElement.style.display !== "none",
      setVisible,
    } as unknown as Inspector;
    const fakeRenderer = { inspector: existing } as unknown as WebGPURenderer;

    configureInspector({ visible: false });
    ensureInspector(fakeRenderer);
    ensureInspector(fakeRenderer);

    expect(setVisible).toHaveBeenCalledTimes(1);
    expect(setVisible).toHaveBeenCalledWith(false);
  });
});
