import { Color } from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import {
  accessOf,
  axisSlot,
  colorSlot,
  createNotifier,
  hexNumberSlot,
  hexStringSlot,
  resolveTarget,
  rgbSlot,
  typedSlot,
} from "../../src/core/slots";
import type { ControlNode } from "../../src/types";
import {
  hexStringToNumber,
  numberToHexString,
  rgbToHex,
  writeHexToRgb,
} from "../../src/utils/color";
import { isNumber } from "../../src/utils/guards";

describe("resolveTarget", () => {
  it("returns plain objects as-is and unwraps ref-like objects", () => {
    const obj = { speed: 1 };
    expect(resolveTarget(obj)).toBe(obj);
    expect(resolveTarget({ current: obj })).toBe(obj);
  });

  it("returns null for non-records and empty refs", () => {
    expect(resolveTarget(null)).toBeNull();
    expect(resolveTarget(undefined)).toBeNull();
    expect(resolveTarget(42)).toBeNull();
    expect(resolveTarget({ current: null })).toBeNull();
    expect(resolveTarget({ current: "not-an-object" })).toBeNull();
  });
});

describe("accessOf", () => {
  it("reads and writes a property on a target object and ref", () => {
    const target = { speed: 2 };
    const node: ControlNode = {
      target: { current: target },
      property: "speed",
    };
    const access = accessOf(() => node);

    expect(access.get()).toBe(2);
    access.set(5);
    expect(target.speed).toBe(5);
  });

  it("unwraps and writes through `{ value }` wrapper objects (e.g. uniforms)", () => {
    const target = { uTime: { value: 1.5 } };
    const node: ControlNode = { target, property: "uTime" };
    const access = accessOf(() => node);

    expect(access.get()).toBe(1.5);
    access.set(3.25);
    expect(target.uTime.value).toBe(3.25);
  });

  it("reads a direct `{ value }` target when property is omitted", () => {
    const uniform = { value: 10 };
    const node: ControlNode = { target: uniform };
    const access = accessOf(() => node);

    expect(access.get()).toBe(10);
    access.set(20);
    expect(uniform.value).toBe(20);
  });

  it("returns the target itself when property is omitted and target has no `value` key", () => {
    const vec = { x: 1, y: 2, z: 3 };
    const node: ControlNode = { target: vec };
    const access = accessOf(() => node);

    expect(access.get()).toBe(vec);
    access.set({ x: 9, y: 9, z: 9 });
    expect(vec).toEqual({ x: 1, y: 2, z: 3 });
  });

  it("reads controlled values and treats set() as a no-op", () => {
    let current = 7;
    const access = accessOf(() => ({ value: current }));

    expect(access.get()).toBe(7);
    access.set(99);
    expect(current).toBe(7);

    current = 12;
    expect(access.get()).toBe(12);
  });

  it("handles null resolution gracefully", () => {
    const access = accessOf(() => null);
    expect(access.get()).toBeUndefined();
    expect(() => access.set(1)).not.toThrow();
  });

  it("follows dynamic target replacement across renders", () => {
    let target = { speed: 1 };
    const access = accessOf(() => ({ target, property: "speed" }));

    expect(access.get()).toBe(1);

    target = { speed: 10 };
    expect(access.get()).toBe(10);

    access.set(20);
    expect(target.speed).toBe(20);
  });
});

describe("color codecs", () => {
  it("converts 3-digit and 6-digit hex strings to numbers and back", () => {
    expect(hexStringToNumber("#f0a")).toBe(0xff00aa);
    expect(hexStringToNumber("#00ff80")).toBe(0x00ff80);
    expect(numberToHexString(0x00ff80)).toBe("#00ff80");
    expect(numberToHexString(0x000005)).toBe("#000005");
  });

  it("converts rgb [0..1] to hex with clamping and writes hex back to rgb", () => {
    expect(rgbToHex({ r: 1, g: 0, b: 0.5 })).toBe(0xff0080);
    expect(rgbToHex({ r: 2, g: -1, b: 0 })).toBe(0xff0000);

    const rgb = { r: 0, g: 0, b: 0 };
    writeHexToRgb(0xff8000, rgb);
    expect(rgb.r).toBeCloseTo(1);
    expect(rgb.g).toBeCloseTo(128 / 255);
    expect(rgb.b).toBeCloseTo(0);
  });
});

describe("slots", () => {
  it("typedSlot reads, writes, and guards against post-mount type changes", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const target: { val: unknown } = { val: 10 };
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target, property: "val" }));
    const slot = typedSlot(access, isNumber, 0, "Box/val", onWrite);

    expect(slot.get()).toBe(10);
    slot.set(25);
    expect(target.val).toBe(25);
    expect(onWrite).toHaveBeenCalledWith(25);

    target.val = "oops";
    expect(slot.get()).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);

    slot.set(99);
    expect(target.val).toBe("oops");
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("hexStringSlot formats writes and ignores writes if type changed", () => {
    const target: { color: unknown } = { color: "#ff0000" };
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target, property: "color" }));
    const slot = hexStringSlot(access, onWrite);

    expect(slot.get()).toBe(0xff0000);
    slot.set(0x00ff00);
    expect(target.color).toBe("#00ff00");
    expect(onWrite).toHaveBeenCalledWith("#00ff00");

    target.color = 123;
    expect(slot.get()).toBe(0);
    slot.set(0x0000ff);
    expect(target.color).toBe(123);
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("hexNumberSlot reads/writes hex numbers and guards type changes", () => {
    const target: { hex: unknown } = { hex: 0x112233 };
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target, property: "hex" }));
    const slot = hexNumberSlot(access, onWrite);

    expect(slot.get()).toBe(0x112233);
    slot.set(0x445566);
    expect(target.hex).toBe(0x445566);
    expect(onWrite).toHaveBeenCalledWith(0x445566);

    target.hex = "#445566";
    slot.set(0xffffff);
    expect(target.hex).toBe("#445566");
  });

  it("colorSlot mutates Color-like instances in place via setHex", () => {
    let hex = 0xff0000;
    const color = {
      isColor: true as const,
      r: 1,
      g: 0,
      b: 0,
      getHex: () => hex,
      setHex: (next: number) => {
        hex = next;
      },
    };
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target: color }));
    const slot = colorSlot(access, onWrite);

    expect(slot.get()).toBe(0xff0000);
    slot.set(0x0000ff);
    expect(hex).toBe(0x0000ff);
    expect(onWrite).toHaveBeenCalledWith(color);
  });

  it("rgbSlot mutates plain { r, g, b } objects in place", () => {
    const rgb = { r: 1, g: 0, b: 0 };
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target: rgb }));
    const slot = rgbSlot(access, onWrite);

    expect(slot.get()).toBe(0xff0000);
    slot.set(0x00ff00);
    expect(rgb).toEqual({ r: 0, g: 1, b: 0 });
    expect(onWrite).toHaveBeenCalledWith(rgb);
  });

  it("colorSlot reads and mutates a real THREE.Color instance in place", () => {
    const color = new Color("#ff0000");
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target: color }));
    const slot = colorSlot(access, onWrite);

    expect(slot.get()).toBe(0xff0000);
    slot.set(0x00ff00);
    expect(color.getHex()).toBe(0x00ff00);
    expect(onWrite).toHaveBeenCalledWith(color);
  });

  it("documents the color-space gap between colorSlot and rgbSlot", () => {
    const color = new Color().setRGB(0.5, 0.5, 0.5);
    const plain = { r: 0.5, g: 0.5, b: 0.5 };

    const fromColor = colorSlot(
      accessOf(() => ({ target: color })),
      vi.fn(),
    ).get();
    const fromPlain = rgbSlot(
      accessOf(() => ({ target: plain })),
      vi.fn(),
    ).get();

    expect(fromPlain).toBe(0x808080);
    expect(fromColor).toBe(0xbcbcbc);
  });

  it("axisSlot reads and mutates a single vector axis", () => {
    const vec = { x: 1, y: 2, z: 3 };
    const onWrite = vi.fn();
    const access = accessOf(() => ({ target: vec }));
    const slot = axisSlot(access, "y", onWrite);

    expect(slot.get()).toBe(2);
    slot.set(10);
    expect(vec).toEqual({ x: 1, y: 10, z: 3 });
    expect(onWrite).toHaveBeenCalledWith(vec);
  });
});

describe("createNotifier", () => {
  it("invokes onChange synchronously when debounce is not set", () => {
    const onChange = vi.fn();
    const notifier = createNotifier(() => ({ value: 1, onChange }), "test");

    notifier.notify(42);
    expect(onChange).toHaveBeenCalledWith(42);
  });

  it("debounces rapid calls and emits only the latest value", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const notifier = createNotifier(
      () => ({ value: 1, debounce: 100, onChange }),
      "test",
    );

    notifier.notify(1);
    vi.advanceTimersByTime(50);
    notifier.notify(2);
    vi.advanceTimersByTime(99);
    expect(onChange).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it("cancels pending debounced notifications and ignores future calls", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const notifier = createNotifier(
      () => ({ value: 1, debounce: 100, onChange }),
      "test",
    );

    notifier.notify(1);
    notifier.cancel();
    vi.advanceTimersByTime(200);
    notifier.notify(2);

    expect(onChange).not.toHaveBeenCalled();
  });

  it("catches and logs errors thrown inside onChange", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const notifier = createNotifier(
      () => ({
        value: 1,
        onChange: () => {
          throw new Error("boom");
        },
      }),
      "test",
    );

    expect(() => notifier.notify(1)).not.toThrow();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it.each([-50, NaN, Infinity, -Infinity])(
    "warns once for invalid debounce %s and still emits synchronously",
    (debounce) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onChange = vi.fn();
      const notifier = createNotifier(
        () => ({ value: 1, debounce, onChange }),
        "test",
      );

      notifier.notify(1);
      notifier.notify(2);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledTimes(2);
    },
  );

  it.each([undefined, 0, 100])(
    "does not warn for valid debounce %s",
    (debounce) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const notifier = createNotifier(
        () => ({ value: 1, debounce, onChange: () => {} }),
        "test",
      );

      notifier.notify(1);
      notifier.cancel();

      expect(warn).not.toHaveBeenCalled();
    },
  );

  it("uses the latest onChange handler at emit time", () => {
    const first = vi.fn();
    const second = vi.fn();
    let handler = first;
    const notifier = createNotifier(
      () => ({ value: 1, onChange: handler }),
      "test",
    );

    handler = second;
    notifier.notify(1);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(1);
  });

  it("reports pending only while a debounced notification is waiting", () => {
    vi.useFakeTimers();
    const notifier = createNotifier(
      () => ({ value: 1, debounce: 100, onChange: () => {} }),
      "test",
    );

    expect(notifier.pending()).toBe(false);
    notifier.notify(1);
    expect(notifier.pending()).toBe(true);
    vi.advanceTimersByTime(100);
    expect(notifier.pending()).toBe(false);

    notifier.notify(2);
    expect(notifier.pending()).toBe(true);
    notifier.cancel();
    expect(notifier.pending()).toBe(false);
  });

  it("is never pending without debounce", () => {
    const notifier = createNotifier(
      () => ({ value: 1, onChange: () => {} }),
      "test",
    );
    notifier.notify(1);
    expect(notifier.pending()).toBe(false);
  });
});
