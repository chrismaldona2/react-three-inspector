import { describe, expect, it, vi } from "vitest";
import {
  configureInspector,
  isInspectorShown,
  isInspectorVisible,
  subscribeInspectorShown,
  toggleInspector,
} from "../src/config";

describe("config", () => {
  it("defaults to enabled and visible", () => {
    expect(isInspectorVisible()).toBe(true);
    expect(isInspectorShown()).toBe(true);
  });

  it("toggles visible state via toggleInspector() and returns the new value", () => {
    expect(toggleInspector()).toBe(false);
    expect(isInspectorVisible()).toBe(false);
    expect(isInspectorShown()).toBe(false);

    expect(toggleInspector()).toBe(true);
    expect(isInspectorVisible()).toBe(true);
    expect(isInspectorShown()).toBe(true);
  });

  it("evaluates effective visibility as enabled && visible while keeping visible raw", () => {
    // enabled: false, visible: true
    configureInspector({ enabled: false });
    expect(isInspectorVisible()).toBe(true);
    expect(isInspectorShown()).toBe(false);

    // toggleInspector() still flips stored visible silently while disabled
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(toggleInspector()).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    expect(isInspectorVisible()).toBe(false);
    expect(isInspectorShown()).toBe(false);

    // Re-enabling preserves the hidden preference
    configureInspector({ enabled: true });
    expect(isInspectorVisible()).toBe(false);
    expect(isInspectorShown()).toBe(false);

    configureInspector({ visible: true });
    expect(isInspectorShown()).toBe(true);
  });

  it("notifies shown subscribers only on actual changes and isolates errors", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const listener = vi.fn();
    const throwing = vi.fn(() => {
      throw new Error("boom");
    });

    const unsubThrowing = subscribeInspectorShown(throwing);
    const unsub = subscribeInspectorShown(listener);

    // No-op updates do not notify
    configureInspector({ enabled: true, visible: true });
    expect(listener).not.toHaveBeenCalled();

    // Actual change notifies all subscribers despite one throwing
    configureInspector({ visible: false });
    expect(throwing).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    unsubThrowing();
    unsub();

    // Unsubscribed listeners are not called again
    configureInspector({ visible: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
