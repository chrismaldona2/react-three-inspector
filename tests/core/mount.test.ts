import { describe, expect, it, vi } from "vitest";
import { type ControlsAdapter, mountControls } from "../../src/core/mount";
import type {
  ControlHandle,
  ControlSpec,
  Group,
  Schema,
  Slot,
} from "../../src/types";

interface FakeControl {
  kind: string;
  name: string;
  slot?: Slot<unknown>;
  action?: () => void;
  spec?: ControlSpec;
  pushed: unknown[];
  disposed: boolean;
}

function createFakeAdapter() {
  const controls: FakeControl[] = [];
  const folders: { name: string; options?: unknown; disposed: boolean }[] = [];

  const makeHandle = <T>(
    kind: string,
    slot: Slot<T>,
    spec: ControlSpec,
  ): ControlHandle<T> => {
    const entry: FakeControl = {
      kind,
      name: spec.name,
      slot: slot as Slot<unknown>,
      spec,
      pushed: [],
      disposed: false,
    };
    controls.push(entry);
    return {
      push: (value) => {
        entry.pushed.push(value);
      },
      dispose: () => {
        entry.disposed = true;
      },
    };
  };

  const adapter: ControlsAdapter = {
    acquireFolder: (_parent, name, options) => {
      const folder = { name, options, disposed: false };
      folders.push(folder);
      return {
        group: {} as Group,
        dispose: () => {
          folder.disposed = true;
        },
      };
    },
    addAction: (_group, run, spec) => {
      const entry: FakeControl = {
        kind: "action",
        name: spec.name,
        action: run,
        pushed: [],
        disposed: false,
      };
      controls.push(entry);
      return () => {
        entry.disposed = true;
      };
    },
    addSelect: (_g, slot, spec) => makeHandle("select", slot, spec),
    addColor: (_g, slot, spec) => makeHandle("color", slot, spec),
    addNumber: (_g, slot, spec) => makeHandle("number", slot, spec),
    addBoolean: (_g, slot, spec) => makeHandle("boolean", slot, spec),
    addText: (_g, slot, spec) => makeHandle("text", slot, spec),
  };

  return { adapter, controls, folders };
}

describe("mountControls", () => {
  it("mounts every supported control type, nested folders, vectors, and actions", () => {
    const { adapter, controls, folders } = createFakeAdapter();
    const state = {
      mode: "fast",
      hexNum: 0xff0000,
      hexStr: "#00ff00",
      rgb: { r: 0, g: 0, b: 1 },
      speed: 2,
      active: true,
      label: "box",
      pos: { x: 1, y: 2, z: 3 },
    };
    const onReset = vi.fn();

    const schema: Schema = {
      mode: { target: state, property: "mode", options: ["fast", "slow"] },
      hexNum: { target: state, property: "hexNum", color: true },
      hexStr: { target: state, property: "hexStr" },
      rgb: { target: state, property: "rgb" },
      speed: { target: state, property: "speed", min: 0, max: 10 },
      active: { target: state, property: "active" },
      label: { target: state, property: "label" },
      pos: { target: state, property: "pos", labels: { x: "X-Axis" } },
      nested: {
        isFolder: true,
        children: {
          reset: onReset,
        },
      },
    };

    const mounted = mountControls(adapter, {} as Group, () => schema, "Root");

    expect(controls.map((c) => [c.name, c.kind])).toEqual([
      ["mode", "select"],
      ["hexNum", "color"],
      ["hexStr", "color"],
      ["rgb", "color"],
      ["speed", "number"],
      ["active", "boolean"],
      ["label", "text"],
      ["X-Axis", "number"],
      ["y", "number"],
      ["z", "number"],
      ["reset", "action"],
    ]);
    expect(folders.map((f) => f.name)).toEqual(["pos", "nested"]);

    controls.find((c) => c.name === "reset")?.action?.();
    expect(onReset).toHaveBeenCalledTimes(1);

    mounted.dispose();
    expect(controls.every((c) => c.disposed)).toBe(true);
    expect(folders.every((f) => f.disposed)).toBe(true);
  });

  it("syncs controlled values only when external value changes", () => {
    const { adapter, controls } = createFakeAdapter();
    let count = 1;
    const onChange = vi.fn((next: unknown) => {
      count = next as number;
    });

    const mounted = mountControls(adapter, {} as Group, () => ({
      count: { value: count, onChange },
    }));

    const ctrl = controls[0];
    // No change, no push
    mounted.sync();
    expect(ctrl.pushed).toEqual([]);

    // User edits through the inspector update the tracked value directly, so sync doesn't echo back
    ctrl.slot?.set(5);
    expect(onChange).toHaveBeenCalledWith(5);
    mounted.sync();
    expect(ctrl.pushed).toEqual([]);

    // In the case of an external state change, sync pushes to editor
    count = 9;
    mounted.sync();
    expect(ctrl.pushed).toEqual([9]);

    // After dispose, sync is a no-op
    mounted.dispose();
    count = 99;
    mounted.sync();
    expect(ctrl.pushed).toEqual([9]);
  });

  it("rolls back already-mounted controls if a later control throws during mount", () => {
    const { adapter, controls } = createFakeAdapter();
    const originalAddNumber = adapter.addNumber;
    let calls = 0;

    vi.spyOn(adapter, "addNumber").mockImplementation((g, slot, spec) => {
      calls++;
      if (calls === 2) throw new Error("mount failed");
      return originalAddNumber(g, slot, spec);
    });

    const state = { a: 1, b: 2 };
    expect(() =>
      mountControls(adapter, {} as Group, () => ({
        a: { target: state, property: "a" },
        b: { target: state, property: "b" },
      })),
    ).toThrow("mount failed");

    expect(controls).toHaveLength(1);
    expect(controls[0].disposed).toBe(true);
  });

  it("warns and skips null targets, undefined properties, and unsupported types", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, controls } = createFakeAdapter();
    const target = { weird: Symbol("x") };

    mountControls(
      adapter,
      {} as Group,
      () => ({
        nullRef: { target: { current: null }, property: "x" },
        missingProp: { target, property: "doesNotExist" },
        unsupported: { target, property: "weird" },
      }),
      "WarnTest",
    );

    expect(controls).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
