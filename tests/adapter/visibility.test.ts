import type { Inspector } from "three/addons/inspector/Inspector.js";
import { describe, expect, it, vi } from "vitest";
import { bindInspectorVisibility } from "../../src/adapter/visibility";
import { configureInspector, toggleInspector } from "../../src/config";

function makeInspector(initialVisible = true) {
  let visible = initialVisible;
  const setVisible = vi.fn((next: boolean) => {
    visible = next;
  });
  const getVisible = vi.fn(() => visible);
  const inspector = { getVisible, setVisible } as unknown as Inspector;
  return { inspector, setVisible, getVisible };
}

describe("bindInspectorVisibility", () => {
  it("does not write to the inspector on initial bind when already visible", () => {
    const { inspector, setVisible } = makeInspector(true);

    bindInspectorVisibility(inspector);
    expect(setVisible).not.toHaveBeenCalled();
  });

  it("applies initial visible: false immediately on bind", () => {
    configureInspector({ visible: false });
    const { inspector, setVisible, getVisible } = makeInspector(true);

    bindInspectorVisibility(inspector);
    expect(setVisible).toHaveBeenCalledTimes(1);
    expect(setVisible).toHaveBeenCalledWith(false);
    expect(getVisible()).toBe(false);
  });

  it("toggles visibility and hides when globally disabled", () => {
    const { inspector, setVisible, getVisible } = makeInspector(true);
    bindInspectorVisibility(inspector);

    toggleInspector();
    expect(getVisible()).toBe(false);

    toggleInspector();
    expect(getVisible()).toBe(true);

    configureInspector({ enabled: false });
    expect(getVisible()).toBe(false);

    configureInspector({ enabled: true });
    expect(getVisible()).toBe(true);
    expect(setVisible).toHaveBeenCalledTimes(4);
  });

  it("leaves a manually hidden inspector alone on bind, but shows it on global toggle", () => {
    const { inspector, setVisible, getVisible } = makeInspector(false);
    bindInspectorVisibility(inspector);

    // Initial bind with default visible: true must not touch the DOM
    expect(setVisible).not.toHaveBeenCalled();
    expect(getVisible()).toBe(false);

    // Explicitly toggling global visibility back on shows it
    configureInspector({ visible: false });
    expect(setVisible).not.toHaveBeenCalled();

    configureInspector({ visible: true });
    expect(setVisible).toHaveBeenCalledTimes(1);
    expect(setVisible).toHaveBeenCalledWith(true);
    expect(getVisible()).toBe(true);
  });

  it("is idempotent across repeated binds and updates multiple inspectors", () => {
    const a = makeInspector(true);
    const b = makeInspector(true);

    bindInspectorVisibility(a.inspector);
    bindInspectorVisibility(a.inspector);
    bindInspectorVisibility(b.inspector);

    configureInspector({ visible: false });
    expect(a.setVisible).toHaveBeenCalledTimes(1);
    expect(b.setVisible).toHaveBeenCalledTimes(1);
  });

  it("prunes dead WeakRefs without throwing", () => {
    let alive = true;

    class FakeWeakRef<T extends object> {
      private value: T;
      constructor(value: T) {
        this.value = value;
      }
      deref(): T | undefined {
        return alive ? this.value : undefined;
      }
    }

    vi.stubGlobal("WeakRef", FakeWeakRef);
    try {
      const { inspector, setVisible } = makeInspector(true);
      bindInspectorVisibility(inspector);

      alive = false;
      expect(() => configureInspector({ visible: false })).not.toThrow();
      expect(setVisible).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("isolates a throwing inspector so other bound inspectors still update", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = {
      getVisible: () => {
        throw new Error("boom");
      },
      setVisible: vi.fn(),
    } as unknown as Inspector;
    const healthy = makeInspector(true);

    expect(() => bindInspectorVisibility(broken)).not.toThrow();
    bindInspectorVisibility(healthy.inspector);

    configureInspector({ visible: false });
    expect(healthy.getVisible()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
