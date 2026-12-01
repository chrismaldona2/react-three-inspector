import { describe, expect, it, vi } from "vitest";
import type { Inspector } from "three/addons/inspector/Inspector.js";
import { Parameters } from "three/addons/inspector/tabs/Parameters.js";
import { InspectorAdapter } from "../../src/adapter/inspector";
import { assertRuntimeGroup } from "../../src/adapter/internals";
import type { Slot } from "../../src/types";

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
    const input = root.group.paramList.domElement.querySelector("input");
    expect(input).toBeInstanceOf(HTMLInputElement);

    // Value below min should clamp to 0
    input!.value = "-10";
    input!.dispatchEvent(new Event("change"));
    expect(current).toBe(0);
    expect(input!.value).toBe("0");

    // Empty or non finite inputs should revert to the last valid value
    current = 7;
    handle.push(7);
    input!.value = "";
    input!.dispatchEvent(new Event("change"));
    expect(current).toBe(7);
    expect(input!.value).toBe("7");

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
});
