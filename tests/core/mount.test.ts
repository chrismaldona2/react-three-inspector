import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ControlsAdapter,
  mountControls,
  mountInspectorControls,
} from "../../src/core/mount";
import type { Schema } from "../../src/types";
import type {
  ControlHandle,
  ControlSpec,
  Group,
  Slot,
} from "../../src/internal-types";
import type { Inspector } from "three/addons/inspector/Inspector.js";
import { Parameters } from "three/addons/inspector/tabs/Parameters.js";
import type { WebGPURenderer } from "three/webgpu";
import { assertRuntimeGroup } from "../../src/adapter/internals";

function fakeGroup(): Group {
  return {} as Group;
}

type FakeControl = {
  kind: string;
  name: string;
  slot?: Slot<unknown>;
  action?: () => void;
  spec?: ControlSpec;
  pushed: unknown[];
  disposed: boolean;
};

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
        group: fakeGroup(),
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

function createFakeRenderer() {
  const tab = new Parameters({} as string);
  let created: Group | undefined;
  const inspector = {
    createParameters: (name: string) => (created = tab.createGroup(name)),
  } as Inspector;

  return {
    renderer: { inspector } as unknown as WebGPURenderer,
    getGroup() {
      if (!created) throw new Error("no root group was created");
      assertRuntimeGroup(created);
      return created;
    },
  };
}

describe("mountControls", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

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

    const mounted = mountControls(adapter, fakeGroup(), () => schema, "Root");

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

    const mounted = mountControls(adapter, fakeGroup(), () => ({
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
      mountControls(adapter, fakeGroup(), () => ({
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
      fakeGroup(),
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

  it("does not push a stale controlled value back while a debounced edit is pending", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    let count = 1;
    const onChange = vi.fn((next: unknown) => {
      count = next as number;
    });

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      count: { value: count, debounce: 100, onChange },
    }));
    const ctrl = controls[0];

    ctrl.slot?.set(5);
    expect(onChange).not.toHaveBeenCalled();

    // Unrelated rerender mid-drag must not snap the editor back to 1
    mounted.sync();
    expect(ctrl.pushed).toEqual([]);

    // Debounce fires, parent state catches up, and sync stays quiet
    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenCalledWith(5);
    mounted.sync();
    expect(ctrl.pushed).toEqual([]);

    // Subsequent external state changes still push to the editor
    count = 9;
    mounted.sync();
    expect(ctrl.pushed).toEqual([9]);

    mounted.dispose();
  });

  it("does not resolve removed schema keys to Object.prototype members", () => {
    const { adapter, controls } = createFakeAdapter();
    const leaked = vi.fn();
    Object.defineProperty(Object.prototype, "polluted", {
      value: leaked,
      configurable: true,
    });

    try {
      const onRun = vi.fn();
      let schema: Schema = { polluted: onRun };
      const mounted = mountControls(adapter, fakeGroup(), () => schema);

      schema = {};
      controls.find((c) => c.name === "polluted")?.action?.();

      expect(leaked).not.toHaveBeenCalled();
      expect(onRun).not.toHaveBeenCalled();
      mounted.dispose();
    } finally {
      delete (Object.prototype as Record<string, unknown>).polluted;
    }
  });

  it("rolls back nested folders and controls if mounting throws mid-folder", () => {
    const { adapter, controls, folders } = createFakeAdapter();
    const originalAddNumber = adapter.addNumber;
    let calls = 0;

    vi.spyOn(adapter, "addNumber").mockImplementation((g, slot, spec) => {
      calls++;
      if (calls === 3) throw new Error("nested fail");
      return originalAddNumber(g, slot, spec);
    });

    const state = { a: 1, b: 2, c: 3 };
    expect(() =>
      mountControls(adapter, fakeGroup(), () => ({
        a: { target: state, property: "a" },
        nested: {
          isFolder: true,
          children: {
            b: { target: state, property: "b" },
            c: { target: state, property: "c" },
          },
        },
      })),
    ).toThrow("nested fail");

    expect(controls).toHaveLength(2);
    expect(controls.every((c) => c.disposed)).toBe(true);
    expect(folders).toHaveLength(1);
    expect(folders[0].disposed).toBe(true);
  });

  it("treats repeated dispose() calls as idempotent", () => {
    const { adapter } = createFakeAdapter();
    const disposeSpy = vi.fn();
    vi.spyOn(adapter, "addNumber").mockReturnValue({
      push: () => {},
      dispose: disposeSpy,
    });

    const state = { a: 1 };
    const mounted = mountControls(adapter, fakeGroup(), () => ({
      a: { target: state, property: "a" },
    }));

    mounted.dispose();
    mounted.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("warns when a controlled value has no onChange handler", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, controls } = createFakeAdapter();

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({ readOnly: { value: 1 } }),
      "EdgeCases",
    );

    expect(warn).toHaveBeenCalledTimes(1);
    expect(controls.map((c) => [c.name, c.kind])).toEqual([
      ["readOnly", "number"],
    ]);
    mounted.dispose();
  });

  it("warns when options are passed to a non-choice value and falls through", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, controls } = createFakeAdapter();
    const state = { vec: { x: 1, y: 2 } };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      badOptions: { target: state, property: "vec", options: ["a", "b"] },
    }));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(controls.map((c) => [c.name, c.kind])).toEqual([
      ["x", "number"],
      ["y", "number"],
    ]);
    mounted.dispose();
  });

  it.each([
    [undefined, "color"],
    [true, "color"],
    [false, "text"],
  ] as const)("mounts hex string with color: %s as %s", (color, kind) => {
    const { adapter, controls } = createFakeAdapter();
    const state = { hex: "#ff0000" };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      hex: { target: state, property: "hex", color },
    }));

    expect(controls.map((c) => c.kind)).toEqual([kind]);
    mounted.dispose();
  });

  it("mounts only defined numeric axes for vectors with explicit undefined z/w", () => {
    const { adapter, controls } = createFakeAdapter();
    const state = { pos: { x: 1, y: 2, z: undefined, w: undefined } };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      pos: { target: state, property: "pos" },
    }));

    expect(controls.map((c) => c.name)).toEqual(["x", "y"]);
    mounted.dispose();
  });

  it("does not push external target mutations on sync()", () => {
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed" },
    }));

    state.speed = 42;
    mounted.sync();
    expect(controls[0].pushed).toEqual([]);
    mounted.dispose();
  });

  it("always invokes the latest action and onChange callbacks without remounting", () => {
    const { adapter, controls } = createFakeAdapter();
    const firstAction = vi.fn();
    const secondAction = vi.fn();
    const firstOnChange = vi.fn();
    const secondOnChange = vi.fn();

    const state = { speed: 1 };
    let schema: Schema = {
      speed: { target: state, property: "speed", onChange: firstOnChange },
      run: firstAction,
    };

    const mounted = mountControls(adapter, fakeGroup(), () => schema);

    // Swap callbacks on a later render without remounting
    schema = {
      speed: { target: state, property: "speed", onChange: secondOnChange },
      run: secondAction,
    };

    controls.find((c) => c.name === "speed")?.slot?.set(4);
    controls.find((c) => c.name === "run")?.action?.();

    expect(firstOnChange).not.toHaveBeenCalled();
    expect(secondOnChange).toHaveBeenCalledWith(4);
    expect(firstAction).not.toHaveBeenCalled();
    expect(secondAction).toHaveBeenCalledTimes(1);

    mounted.dispose();
  });

  it("cancels a pending debounced onChange when disposed", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const onChange = vi.fn();

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      count: { value: 1, debounce: 100, onChange },
    }));

    controls[0].slot?.set(5);
    mounted.dispose();
    vi.advanceTimersByTime(200);

    expect(onChange).not.toHaveBeenCalled();
  });

  it("follows a replaced target without remounting", () => {
    const { adapter, controls } = createFakeAdapter();
    let target = { speed: 1 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target, property: "speed" },
    }));
    const slot = controls[0].slot!;

    const next = { speed: 7 };
    target = next;

    expect(slot.get()).toBe(7);
    slot.set(9);
    expect(next.speed).toBe(9);
    mounted.dispose();
  });
});

describe("mountInspectorControls", () => {
  it("mounts into a root group, syncs real editors, and tears down idempotently", () => {
    const { renderer, getGroup } = createFakeRenderer();
    const state = { active: true };
    let count = 1;

    const mounted = mountInspectorControls(renderer, "Box", () => ({
      active: { target: state, property: "active" },
      count: { value: count, onChange: () => {} },
    }));

    const group = getGroup();
    expect(group.objects).toHaveLength(2);
    expect(group.parameters.groups).toContain(group);

    count = 9;
    mounted.sync();
    const inputs = group.paramList.domElement.querySelectorAll("input");
    expect([...inputs].some((i) => i.value === "9")).toBe(true);

    mounted.dispose();
    expect(group.objects).toHaveLength(0);
    expect(group.parameters.groups).not.toContain(group);

    expect(() => mounted.dispose()).not.toThrow();
  });

  it("releases the root group if mounting throws", () => {
    const { renderer, getGroup } = createFakeRenderer();

    expect(() =>
      mountInspectorControls(renderer, "Broken", () => {
        throw new Error("schema exploded");
      }),
    ).toThrow("schema exploded");

    const group = getGroup();
    expect(group.parameters.groups).not.toContain(group);
  });
});
