import type { WebGPURenderer } from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { InspectorAdapter } from "../../src/adapter/inspector";
import { assertRuntimeGroup } from "../../src/adapter/internals";
import {
  type ControlsAdapter,
  mountControls,
  mountInspectorControls,
} from "../../src/core/mount";
import type {
  ControlHandle,
  ControlSpec,
  InspectorGroup,
  Slot,
} from "../../src/internal-types";
import type { Schema } from "../../src/types";
import { createFakeInspector, query } from "../helpers";
import { configureInspector } from "../../src/config";

function fakeGroup(): InspectorGroup {
  return {} as InspectorGroup;
}

type FakeControl = {
  kind: string;
  name: string;
  slot?: Slot<unknown>;
  action?: () => void;
  spec?: ControlSpec;
  pushed: unknown[];
  busy: boolean;
  visible: boolean;
  disposed: boolean;
};

type FakeFolder = {
  name: string;
  options?: unknown;
  visible: boolean;
  disposed: boolean;
};

function createFakeAdapter() {
  const controls: FakeControl[] = [];
  const folders: FakeFolder[] = [];

  const nodeHandle = (entry: { visible: boolean; disposed: boolean }) => ({
    setVisible: (visible: boolean) => {
      entry.visible = visible;
    },
    dispose: () => {
      entry.disposed = true;
    },
  });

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
      busy: false,
      visible: true,
      disposed: false,
    };
    controls.push(entry);
    return {
      push: (value) => {
        entry.pushed.push(value);
      },
      isBusy: () => entry.busy,
      ...nodeHandle(entry),
    };
  };

  const adapter: ControlsAdapter = {
    acquireFolder: (_parent, name, options) => {
      const folder: FakeFolder = {
        name,
        options,
        visible: true,
        disposed: false,
      };
      folders.push(folder);
      return {
        group: fakeGroup(),
        ...nodeHandle(folder),
      };
    },
    addAction: (_group, run, spec) => {
      const entry: FakeControl = {
        kind: "action",
        name: spec.name,
        action: run,
        pushed: [],
        busy: false,
        visible: true,
        disposed: false,
      };
      controls.push(entry);
      return nodeHandle(entry);
    },
    addSelect: (_g, slot, spec) => makeHandle("select", slot, spec),
    addColor: (_g, slot, spec) => makeHandle("color", slot, spec),
    addNumber: (_g, slot, spec) => makeHandle("number", slot, spec),
    addBoolean: (_g, slot, spec) => makeHandle("boolean", slot, spec),
    addText: (_g, slot, spec) => makeHandle("text", slot, spec),
  };

  const find = (name: string): FakeControl => {
    const control = controls.find((c) => c.name === name);
    if (!control) throw new Error(`No control named "${name}"`);
    return control;
  };

  return { adapter, controls, folders, find };
}

function createFakeRenderer() {
  const { inspector, getGroup } = createFakeInspector();
  return {
    renderer: { inspector } as unknown as WebGPURenderer,
    getGroup,
  };
}

function failOnNthAddNumber(
  adapter: ControlsAdapter,
  n: number,
  message: string,
): void {
  const original = adapter.addNumber;
  let calls = 0;
  vi.spyOn(adapter, "addNumber").mockImplementation((g, slot, spec) => {
    if (++calls === n) throw new Error(message);
    return original(g, slot, spec);
  });
}

describe("mountControls", () => {
  it("mounts every supported control type, nested folders, vectors, and actions", () => {
    const { adapter, controls, folders, find } = createFakeAdapter();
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

    find("reset").action?.();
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
    failOnNthAddNumber(adapter, 2, "mount failed");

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
    expect(warn.mock.calls.map(([msg]) => msg)).toEqual([
      expect.stringContaining("WarnTest/nullRef"),
      expect.stringContaining("WarnTest/missingProp"),
      expect.stringContaining("WarnTest/unsupported"),
    ]);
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
    const { adapter, find } = createFakeAdapter();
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
      find("polluted").action?.();

      expect(leaked).not.toHaveBeenCalled();
      expect(onRun).not.toHaveBeenCalled();
      mounted.dispose();
    } finally {
      delete (Object.prototype as Record<string, unknown>).polluted;
    }
  });

  it("rolls back nested folders and controls if mounting throws mid-folder", () => {
    const { adapter, controls, folders } = createFakeAdapter();
    failOnNthAddNumber(adapter, 3, "nested fail");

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
      isBusy: () => false,
      setVisible: () => {},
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
    const { adapter, find } = createFakeAdapter();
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

    find("speed").slot?.set(4);
    find("run").action?.();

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

  it("silently skips falsy conditional entries at mount without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, controls } = createFakeAdapter();

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      skippedFalse: false as unknown as Schema[string],
      skippedNull: null as unknown as Schema[string],
      active: { value: 1, onChange: () => {} },
    }));

    expect(controls.map((c) => c.name)).toEqual(["active"]);
    expect(warn).not.toHaveBeenCalled();
    mounted.dispose();
  });

  it("isolates a throwing controlled getter so other controls still sync", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, find } = createFakeAdapter();
    let shouldThrow = false;
    let count = 1;

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({
        broken: {
          get value() {
            if (shouldThrow) throw new Error("getter boom");
            return 1;
          },
          onChange: () => {},
        },
        healthy: { value: count, onChange: () => {} },
      }),
      "SyncIsolation",
    );

    shouldThrow = true;
    count = 42;
    expect(() => mounted.sync()).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("SyncIsolation/broken");
    expect(find("healthy").pushed).toEqual([42]);

    mounted.dispose();
  });

  it("continues syncing controlled values while globally hidden", () => {
    const { adapter, controls } = createFakeAdapter();
    let count = 1;

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      count: { value: count, onChange: () => {} },
    }));

    configureInspector({ visible: false });
    count = 42;
    mounted.sync();
    expect(controls[0].pushed).toEqual([42]);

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

  it("syncs external target mutations to real editors when listen is enabled", () => {
    vi.useFakeTimers();
    const { renderer, getGroup } = createFakeRenderer();
    const state = { speed: 1 };
    const onChange = vi.fn();

    const mounted = mountInspectorControls(
      renderer,
      "LiveBox",
      () => ({
        speed: { target: state, property: "speed", onChange },
      }),
      { listen: true },
    );

    const input = query<HTMLInputElement>(
      getGroup().paramList.domElement,
      "input",
    );

    state.speed = 7;
    vi.advanceTimersToNextFrame();

    expect(input.value).toBe("7");
    expect(onChange).not.toHaveBeenCalled();

    mounted.dispose();
  });
});

describe("listen", () => {
  it("pushes external target changes on animation frames and stops on dispose", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", listen: true },
    }));

    // Unchanged target does not push
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([]);

    // External change pushes once
    state.speed = 5;
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([5]);

    // User edit updates tracked value without echoing back
    controls[0].slot?.set(8);
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([5]);

    // Stops after dispose
    mounted.dispose();
    state.speed = 99;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([5]);
  });

  it("pauses pushing while the control is busy and catches up once idle", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", listen: true },
    }));

    controls[0].busy = true;
    state.speed = 10;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([]);

    controls[0].busy = false;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([10]);

    mounted.dispose();
  });

  it("throttles polling when listen.fps is set", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", listen: { fps: 10 } },
    }));

    // First frame runs immediately
    state.speed = 2;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([2]);

    // Next frame is throttled
    state.speed = 3;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([2]);

    // After 100ms, throttled tick fires
    vi.advanceTimersByTime(100);
    expect(controls[0].pushed).toEqual([2, 3]);

    mounted.dispose();
  });

  it("inherits listen from hook and folders, and allows opting out with false", () => {
    vi.useFakeTimers();
    const { adapter, find } = createFakeAdapter();
    const state = { a: 1, b: 1, c: 1, d: 1 };

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({
        fromHook: { target: state, property: "a" },
        optOut: { target: state, property: "b", listen: false },
        mutedFolder: {
          isFolder: true,
          options: { listen: false },
          children: {
            muted: { target: state, property: "c" },
            optIn: { target: state, property: "d", listen: true },
          },
        },
      }),
      "Root",
      true,
    );

    state.a = 2;
    state.b = 2;
    state.c = 2;
    state.d = 2;
    vi.advanceTimersToNextFrame();

    expect(find("fromHook").pushed).toEqual([2]);
    expect(find("optOut").pushed).toEqual([]);
    expect(find("muted").pushed).toEqual([]);
    expect(find("optIn").pushed).toEqual([2]);

    mounted.dispose();
  });

  it("ignores inherited listen for controlled values", () => {
    vi.useFakeTimers();
    const raf = vi.spyOn(globalThis, "requestAnimationFrame");
    const { adapter } = createFakeAdapter();

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({ count: { value: 1, onChange: () => {} } }),
      "Root",
      true,
    );

    expect(raf).not.toHaveBeenCalled();
    mounted.dispose();
  });

  it("listens to each axis of a vector control", () => {
    vi.useFakeTimers();
    const { adapter, find } = createFakeAdapter();
    const pos = { x: 0, y: 0, z: 0 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      pos: { target: pos, listen: true },
    }));

    pos.x = 3;
    pos.z = -1;
    vi.advanceTimersToNextFrame();

    expect(find("x").pushed).toEqual([3]);
    expect(find("y").pushed).toEqual([]);
    expect(find("z").pushed).toEqual([-1]);

    mounted.dispose();
  });

  it("warns once and falls back to every frame on invalid listen.fps", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({
        speed: { target: state, property: "speed", listen: { fps: 0 } },
      }),
      "InvalidFps",
    );

    expect(warn).toHaveBeenCalledTimes(1);

    state.speed = 4;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([4]);

    mounted.dispose();
  });

  it("makes zero push calls across 100 listening controls when nothing changes", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`k${i}`, i]),
    );
    const schema: Schema = Object.fromEntries(
      Object.keys(state).map((key) => [
        key,
        { target: state, property: key, listen: true },
      ]),
    );

    const mounted = mountControls(adapter, fakeGroup(), () => schema);

    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();

    expect(controls).toHaveLength(100);
    expect(controls.every((c) => c.pushed.length === 0)).toBe(true);

    mounted.dispose();
  });

  it("warns only once when hook-level listen.fps is invalid across multiple controls", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter } = createFakeAdapter();
    const state = { a: 1, b: 2, c: 3 };

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({
        a: { target: state, property: "a" },
        b: { target: state, property: "b" },
        c: { target: state, property: "c" },
      }),
      "HookInvalidFps",
      { fps: 0 },
    );

    expect(warn).toHaveBeenCalledTimes(1);
    mounted.dispose();
  });

  it("warns once with the control path if reading a listened target throws", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter } = createFakeAdapter();
    let shouldThrow = false;
    const state = {
      get speed() {
        if (shouldThrow) throw new Error("read failed");
        return 1;
      },
      set speed(_v: number) {},
    };

    const mounted = mountControls(
      adapter,
      fakeGroup(),
      () => ({
        speed: { target: state, property: "speed", listen: true },
      }),
      "ThrowPath",
    );

    shouldThrow = true;
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("ThrowPath/speed");

    mounted.dispose();
  });

  it("skips pushing and does not warn when a ref target becomes null", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter, controls } = createFakeAdapter();
    const ref: { current: { speed: number } | null } = {
      current: { speed: 5 },
    };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: ref, property: "speed", listen: true },
    }));

    ref.current = null;
    vi.advanceTimersToNextFrame();

    expect(controls[0].pushed).toEqual([]);
    expect(warn).not.toHaveBeenCalled();

    // Resumes once the ref is populated again
    ref.current = { speed: 9 };
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([9]);

    mounted.dispose();
  });

  it("pauses listen polling while globally hidden and catches up when shown", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", listen: true },
    }));

    configureInspector({ visible: false });
    state.speed = 5;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([]);

    configureInspector({ visible: true });
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([5]);

    mounted.dispose();
  });
});

describe("per-node enabled", () => {
  it("applies initial enabled: false at mount for controls, vectors, folders, and actions", () => {
    const { adapter, folders, find } = createFakeAdapter();
    const state = { speed: 1, pos: { x: 1, y: 2 } };
    const onRun = vi.fn();

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", enabled: false },
      pos: { target: state, property: "pos", enabled: false },
      action: { onClick: onRun, enabled: false },
      bareAction: onRun,
      nested: {
        isFolder: true,
        options: { enabled: false },
        children: {
          inner: { target: state, property: "speed" },
        },
      },
    }));

    expect(find("speed").visible).toBe(false);
    expect(folders.find((f) => f.name === "pos")?.visible).toBe(false);
    expect(find("action").visible).toBe(false);
    expect(find("bareAction").visible).toBe(true);
    expect(folders.find((f) => f.name === "nested")?.visible).toBe(false);

    // Effective visibility propagates so children hide even inside shared folders
    expect(find("inner").visible).toBe(false);

    // Disabled ActionConfig does not run even if invoked directly
    find("action").action?.();
    expect(onRun).not.toHaveBeenCalled();

    mounted.dispose();
  });

  it("reactively toggles visibility on sync() without remounting", () => {
    const { adapter, folders, find } = createFakeAdapter();
    const state = { speed: 1, pos: { x: 1, y: 2 } };
    const onRun = vi.fn();
    let enabled = true;

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", enabled },
      pos: { target: state, property: "pos", enabled },
      action: { onClick: onRun, enabled },
      nested: {
        isFolder: true,
        options: { enabled },
        children: {},
      },
    }));

    enabled = false;
    mounted.sync();

    expect(find("speed").visible).toBe(false);
    expect(folders.find((f) => f.name === "pos")?.visible).toBe(false);
    expect(find("action").visible).toBe(false);
    expect(folders.find((f) => f.name === "nested")?.visible).toBe(false);

    enabled = true;
    mounted.sync();

    expect(find("speed").visible).toBe(true);
    expect(folders.find((f) => f.name === "pos")?.visible).toBe(true);
    expect(find("action").visible).toBe(true);
    expect(folders.find((f) => f.name === "nested")?.visible).toBe(true);

    find("action").action?.();
    expect(onRun).toHaveBeenCalledTimes(1);

    mounted.dispose();
  });

  it("pauses listen while a control is hidden and catches up when shown again", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };
    let enabled = false;

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: { target: state, property: "speed", listen: true, enabled },
    }));

    state.speed = 5;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([]);

    // Re-showing resumes polling and catches up on the next frame
    enabled = true;
    mounted.sync();
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([5]);

    mounted.dispose();
  });

  it("pauses listen on children and vector axes when an ancestor folder is hidden", () => {
    vi.useFakeTimers();
    const { adapter, find } = createFakeAdapter();
    const state = { speed: 1, pos: { x: 0, y: 0 } };
    let folderEnabled = true;

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      group: {
        isFolder: true,
        options: { enabled: folderEnabled, listen: true },
        children: {
          speed: { target: state, property: "speed" },
          pos: { target: state, property: "pos" },
        },
      },
    }));

    // Hide the folder
    folderEnabled = false;
    mounted.sync();

    state.speed = 10;
    state.pos.x = 4;
    vi.advanceTimersToNextFrame();

    expect(find("speed").pushed).toEqual([]);
    expect(find("x").pushed).toEqual([]);

    // Show the folder again: both catch up
    folderEnabled = true;
    mounted.sync();
    vi.advanceTimersToNextFrame();

    expect(find("speed").pushed).toEqual([10]);
    expect(find("x").pushed).toEqual([4]);

    mounted.dispose();
  });

  it("continues syncing controlled values while hidden so they are fresh when shown", () => {
    const { adapter, controls } = createFakeAdapter();
    let count = 1;
    let enabled = false;

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      count: { value: count, enabled, onChange: () => {} },
    }));

    count = 42;
    mounted.sync();
    expect(controls[0].visible).toBe(false);
    expect(controls[0].pushed).toEqual([42]);

    // Re-showing does not push again since the editor already has 42
    enabled = true;
    mounted.sync();
    expect(controls[0].visible).toBe(true);
    expect(controls[0].pushed).toEqual([42]);

    mounted.dispose();
  });

  it("hides a node and pauses listen when its key is removed from the schema", () => {
    vi.useFakeTimers();
    const { adapter, controls } = createFakeAdapter();
    const state = { speed: 1 };
    let schema: Schema = {
      speed: { target: state, property: "speed", listen: true },
    };

    const mounted = mountControls(adapter, fakeGroup(), () => schema);

    schema = {};
    mounted.sync();
    expect(controls[0].visible).toBe(false);

    state.speed = 99;
    vi.advanceTimersToNextFrame();
    expect(controls[0].pushed).toEqual([]);

    mounted.dispose();
  });

  it("hides a disabled hook's children inside a shared folder that stays visible", () => {
    const { renderer, getGroup } = createFakeRenderer();
    const state = { a: 1, b: 2 };
    let enableA = true;

    const hookA = mountInspectorControls(renderer, "SharedPanel", () => ({
      Common: {
        isFolder: true,
        options: { enabled: enableA },
        children: {
          fromA: { target: state, property: "a" },
        },
      },
    }));

    const hookB = mountInspectorControls(renderer, "SharedPanel", () => ({
      Common: {
        isFolder: true,
        children: {
          fromB: { target: state, property: "b" },
        },
      },
    }));

    const group = getGroup();

    // Hook A disables the shared folder; folder stays visible via Hook B, but A's control hides
    enableA = false;
    hookA.sync();

    const adapter = InspectorAdapter.forRenderer(renderer);
    const probe = adapter.acquireFolder(group, "Common");
    probe.setVisible(false);
    assertRuntimeGroup(probe.group);
    const [rowA, rowB] = probe.group.objects.map(
      (o) => (o.subItem as { domElement: HTMLElement }).domElement,
    );

    expect(probe.group.paramList.domElement.style.display).not.toBe("none");
    expect(rowA.style.display).toBe("none");
    expect(rowB.style.display).not.toBe("none");

    probe.dispose();
    hookA.dispose();
    hookB.dispose();
  });

  it("hides a control without throwing when its schema entry becomes null or false", () => {
    const { adapter, controls } = createFakeAdapter();
    let entry: unknown = { value: 1, onChange: () => {} };

    const mounted = mountControls(adapter, fakeGroup(), () => ({
      speed: entry as Schema[string],
    }));

    expect(controls[0].visible).toBe(true);

    entry = null;
    expect(() => mounted.sync()).not.toThrow();
    expect(controls[0].visible).toBe(false);

    entry = false;
    expect(() => mounted.sync()).not.toThrow();
    expect(controls[0].visible).toBe(false);

    mounted.dispose();
  });
});
