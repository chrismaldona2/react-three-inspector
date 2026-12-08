import { StrictMode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configureInspector, toggleInspector } from "../src/config";
import type { mountInspectorControls } from "../src/core/mount";
import { useInspector } from "../src/use-inspector";
import { folder, useInspectorControls } from "../src/use-inspector-controls";

type MockThreeState = {
  gl?: unknown; // R3F v9
  renderer?: unknown; // R3F V10
};

let threeState: MockThreeState = {};

const ensureInspectorMock = vi.fn();
const syncMock = vi.fn();
const disposeMock = vi.fn();
const mountMock = vi.fn<typeof mountInspectorControls>(() => ({
  sync: syncMock,
  dispose: disposeMock,
}));

vi.mock("@react-three/fiber", () => ({
  useThree: (selector: (state: MockThreeState) => unknown) =>
    selector(threeState),
}));

vi.mock("../src/adapter/inspector", () => ({
  ensureInspector: (...args: unknown[]) => ensureInspectorMock(...args),
}));

vi.mock("../src/core/mount", () => ({
  mountInspectorControls: (
    ...args: Parameters<typeof mountInspectorControls>
  ) => mountMock(...args),
}));

const webgpuRenderer = { isWebGPURenderer: true };
const webglRenderer = { isWebGLRenderer: true };

const waitForMounts = (count: number) =>
  waitFor(() => {
    expect(mountMock).toHaveBeenCalledTimes(count);
  });

beforeEach(() => {
  threeState = { gl: webgpuRenderer };
});

describe("useInspector", () => {
  it("lazily initializes the inspector for a WebGPU renderer", async () => {
    renderHook(() => useInspector());

    await waitFor(() => {
      expect(ensureInspectorMock).toHaveBeenCalledTimes(1);
    });
    expect(ensureInspectorMock).toHaveBeenCalledWith(webgpuRenderer);
  });

  it("prefers state.renderer over state.gl without accessing state.gl", async () => {
    const nextRenderer = { isWebGPURenderer: true, id: "next" };
    const glGetter = vi.fn(() => webglRenderer);
    threeState = {
      renderer: nextRenderer,
      get gl() {
        return glGetter();
      },
    };

    renderHook(() => useInspector());

    await waitFor(() => {
      expect(ensureInspectorMock).toHaveBeenCalledWith(nextRenderer);
    });
    expect(glGetter).not.toHaveBeenCalled();
  });

  it("warns once and skips initialization for non-WebGPU renderers", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    threeState = { gl: webglRenderer };

    renderHook(() => useInspector());
    await vi.dynamicImportSettled();

    expect(ensureInspectorMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("does not initialize when globally disabled", async () => {
    configureInspector({ enabled: false });
    renderHook(() => useInspector());
    await vi.dynamicImportSettled();

    expect(ensureInspectorMock).not.toHaveBeenCalled();
  });

  it("does not initialize when unmounted before the import resolves", async () => {
    const { unmount } = renderHook(() => useInspector());
    unmount();
    await vi.dynamicImportSettled();

    expect(ensureInspectorMock).not.toHaveBeenCalled();
  });

  it("silently skips when the renderer is not yet available", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    threeState = {};

    renderHook(() => useInspector());
    await vi.dynamicImportSettled();

    expect(ensureInspectorMock).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs an error when inspector initialization throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("init boom");
    ensureInspectorMock.mockImplementationOnce(() => {
      throw boom;
    });

    renderHook(() => useInspector());

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
    expect(errorSpy).toHaveBeenCalledWith(expect.any(String), boom);
  });
});

describe("useInspectorControls", () => {
  it("mounts controls after lazy import resolves and disposes on unmount", async () => {
    const state = { speed: 1 };
    const { unmount } = renderHook(() =>
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      }),
    );

    await waitForMounts(1);
    expect(disposeMock).not.toHaveBeenCalled();

    unmount();
    expect(disposeMock).toHaveBeenCalledTimes(1);
  });

  it("does not mount when unmounted before the lazy import resolves", async () => {
    const state = { speed: 1 };
    const { unmount } = renderHook(() =>
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      }),
    );

    unmount();
    await vi.dynamicImportSettled();

    expect(mountMock).not.toHaveBeenCalled();
    expect(disposeMock).not.toHaveBeenCalled();
  });

  it("skips mounting when locally disabled", async () => {
    const state = { speed: 1 };
    renderHook(() =>
      useInspectorControls(
        "Box",
        { speed: { target: state, property: "speed" } },
        { enabled: false },
      ),
    );

    await vi.dynamicImportSettled();
    expect(mountMock).not.toHaveBeenCalled();
  });

  it("syncs without remounting on schema rerender, and remounts when deps change", async () => {
    const { rerender } = renderHook(
      ({ count, dep }: { count: number; dep: string }) =>
        useInspectorControls(
          "Box",
          { count: { value: count } },
          { deps: [dep] },
        ),
      { initialProps: { count: 1, dep: "a" } },
    );

    await waitForMounts(1);

    // Schema changes with identical dependencies sync in place without remounting
    rerender({ count: 2, dep: "a" });
    expect(mountMock).toHaveBeenCalledTimes(1);
    expect(disposeMock).not.toHaveBeenCalled();
    expect(syncMock).toHaveBeenCalled();

    // Dependency changes dispose of the previous instance and remount
    rerender({ count: 2, dep: "b" });
    await waitForMounts(2);
    expect(disposeMock).toHaveBeenCalledTimes(1);
  });

  it("does not remount when collapsed or listen change after mount", async () => {
    const { rerender } = renderHook(
      ({ flag }: { flag: boolean }) =>
        useInspectorControls(
          "Box",
          { count: { value: 1 } },
          { collapsed: flag, listen: flag },
        ),
      { initialProps: { flag: false } },
    );

    await waitForMounts(1);

    rerender({ flag: true });
    expect(mountMock).toHaveBeenCalledTimes(1);
    expect(disposeMock).not.toHaveBeenCalled();
  });

  it("disposes when globally disabled and remounts when re-enabled", async () => {
    const state = { speed: 1 };
    renderHook(() =>
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      }),
    );

    await waitForMounts(1);

    act(() => {
      configureInspector({ enabled: false });
    });
    expect(disposeMock).toHaveBeenCalledTimes(1);

    act(() => {
      configureInspector({ enabled: true });
    });
    await waitForMounts(2);
  });

  it("avoids unnecessary rerenders on mount, no-op config updates, and target mutations", async () => {
    const state = { speed: 1 };
    let renders = 0;

    renderHook(() => {
      renders++;
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      });
    });

    await waitForMounts(1);
    expect(renders).toBe(1);

    // No-op config call (already enabled) should not rerender
    act(() => {
      configureInspector({ enabled: true });
    });
    expect(renders).toBe(1);

    // Direct target mutation should not rerender
    state.speed = 5;
    expect(renders).toBe(1);

    // Toggling global visibility must not rerender or unmount controls
    act(() => {
      toggleInspector();
    });
    expect(renders).toBe(1);
    expect(disposeMock).not.toHaveBeenCalled();

    act(() => {
      configureInspector({ visible: true });
    });
    expect(renders).toBe(1);
    expect(disposeMock).not.toHaveBeenCalled();

    // Actual enabled toggle should trigger exactly one rerender
    act(() => {
      configureInspector({ enabled: false });
    });
    expect(renders).toBe(2);
  });

  it("survives React StrictMode double-mount with one active mount", async () => {
    const state = { speed: 1 };
    const { unmount } = renderHook(
      () =>
        useInspectorControls("Box", {
          speed: { target: state, property: "speed" },
        }),
      { wrapper: StrictMode },
    );

    await vi.dynamicImportSettled();
    expect(mountMock).toHaveBeenCalledTimes(1);
    expect(disposeMock).not.toHaveBeenCalled();

    unmount();
    expect(disposeMock).toHaveBeenCalledTimes(1);
  });

  it("disposes and remounts when local enabled toggles", async () => {
    const state = { speed: 1 };
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useInspectorControls(
          "Box",
          { speed: { target: state, property: "speed" } },
          { enabled },
        ),
      { initialProps: { enabled: true } },
    );

    await waitForMounts(1);

    rerender({ enabled: false });
    expect(disposeMock).toHaveBeenCalledTimes(1);

    rerender({ enabled: true });
    await waitForMounts(2);
  });

  it("disposes and remounts when the renderer instance changes", async () => {
    const state = { speed: 1 };
    const { rerender } = renderHook(() =>
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      }),
    );

    await waitForMounts(1);

    threeState = { gl: { isWebGPURenderer: true, id: "next" } };
    rerender();

    await waitForMounts(2);
    expect(disposeMock).toHaveBeenCalledTimes(1);
  });

  it("forwards renderer, name, collapsed, listen, and a live schema getter to mount", async () => {
    const { rerender } = renderHook(
      ({ speed }: { speed: number }) =>
        useInspectorControls(
          "Box",
          { speed: { value: speed } },
          { collapsed: true, listen: { fps: 15 } },
        ),
      { initialProps: { speed: 1 } },
    );

    await waitForMounts(1);

    const [renderer, name, getSchema, options] = mountMock.mock.calls[0];
    expect(renderer).toBe(webgpuRenderer);
    expect(name).toBe("Box");
    expect(options).toEqual({ collapsed: true, listen: { fps: 15 } });

    expect(getSchema()).toEqual({ speed: { value: 1 } });
    rerender({ speed: 2 });
    expect(getSchema()).toEqual({ speed: { value: 2 } });
  });

  it("logs mount failures and still unmounts cleanly", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("mount boom");
    mountMock.mockImplementationOnce(() => {
      throw boom;
    });

    const state = { speed: 1 };
    const { unmount } = renderHook(() =>
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      }),
    );

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
    expect(errorSpy).toHaveBeenCalledWith(expect.any(String), boom);

    expect(() => unmount()).not.toThrow();
    expect(disposeMock).not.toHaveBeenCalled();
  });

  it("logs disposal failures without throwing during unmount", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("dispose boom");
    disposeMock.mockImplementationOnce(() => {
      throw boom;
    });

    const state = { speed: 1 };
    const { unmount } = renderHook(() =>
      useInspectorControls("Box", {
        speed: { target: state, property: "speed" },
      }),
    );

    await waitForMounts(1);

    expect(() => unmount()).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("Failed to dispose"),
      boom,
    );
  });

  it("disposes and remounts when the name changes", async () => {
    const state = { speed: 1 };
    const { rerender } = renderHook(
      ({ name }: { name: string }) =>
        useInspectorControls(name, {
          speed: { target: state, property: "speed" },
        }),
      { initialProps: { name: "A" } },
    );

    await waitForMounts(1);

    rerender({ name: "B" });
    await waitForMounts(2);
    expect(disposeMock).toHaveBeenCalledTimes(1);
    expect(mountMock.mock.calls[1][1]).toBe("B");
  });

  it("warns once for a non-WebGPU renderer", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    threeState = { gl: webglRenderer };

    renderHook(() => useInspectorControls("Box", { speed: { value: 1 } }));
    await vi.dynamicImportSettled();

    expect(mountMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("does not warn about the renderer when locally disabled", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    threeState = { gl: webglRenderer };

    renderHook(() =>
      useInspectorControls("Box", { speed: { value: 1 } }, { enabled: false }),
    );
    await vi.dynamicImportSettled();

    expect(warn).not.toHaveBeenCalled();
  });

  it("cancels a pending lazy mount if name changes before the import resolves", async () => {
    const state = { speed: 1 };
    const { rerender } = renderHook(
      ({ name }: { name: string }) =>
        useInspectorControls(name, {
          speed: { target: state, property: "speed" },
        }),
      { initialProps: { name: "First" } },
    );

    rerender({ name: "Second" });
    await vi.dynamicImportSettled();

    expect(mountMock).toHaveBeenCalledTimes(1);
    expect(mountMock.mock.calls[0][1]).toBe("Second");
    expect(disposeMock).not.toHaveBeenCalled();
  });

  it("syncs per-node enabled changes without remounting", async () => {
    const state = { speed: 1 };
    const { rerender } = renderHook(
      ({ show }: { show: boolean }) =>
        useInspectorControls("Box", {
          speed: { target: state, property: "speed", enabled: show },
        }),
      { initialProps: { show: true } },
    );

    await waitForMounts(1);

    const getSchema = mountMock.mock.calls[0][2];
    expect(getSchema()).toEqual({
      speed: { target: state, property: "speed", enabled: true },
    });

    rerender({ show: false });
    expect(mountMock).toHaveBeenCalledTimes(1);
    expect(disposeMock).not.toHaveBeenCalled();
    expect(syncMock).toHaveBeenCalled();
    expect(getSchema()).toEqual({
      speed: { target: state, property: "speed", enabled: false },
    });
  });

  it("folder() wraps children and options into a FolderNode", () => {
    const children = { speed: { value: 1 } };
    expect(folder(children, { collapsed: true })).toEqual({
      isFolder: true,
      children,
      options: { collapsed: true },
    });
  });
});
