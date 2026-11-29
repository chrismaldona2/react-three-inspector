import { useEffect, useRef } from "react";
import type { WebGPURenderer } from "three/webgpu";
import type {
  FolderNode,
  FolderOptions,
  InspectorControlsOptions,
  MountedControls,
  PropertyMap,
  Schema,
  SchemaOf,
} from "./types";
import { depsKey } from "./utils/deps-key";
import { logError } from "./utils/log";
import { resolveWebGPURenderer, useRenderer } from "./utils/renderer";
import { useInspectorEnabled } from "./config";

const NO_DEPS: readonly unknown[] = [];

function mountLazily(
  renderer: WebGPURenderer,
  name: string,
  getState: () => { readonly schema: Schema; readonly collapsed?: boolean },
): MountedControls {
  let cancelled = false;
  let controls: MountedControls | null = null;

  import("./core/mount")
    .then(({ mountInspectorControls }) => {
      if (cancelled) return;
      controls = mountInspectorControls(
        renderer,
        name,
        () => getState().schema,
        {
          collapsed: getState().collapsed,
        },
      );
    })
    .catch((error) => {
      if (!cancelled) logError(`Failed to mount "${name}":`, error);
    });

  return {
    sync: () => controls?.sync(),
    dispose() {
      cancelled = true;
      controls?.dispose();
      controls = null;
    },
  };
}

export function folder<
  T extends Record<string, unknown>,
  const P extends PropertyMap<T>,
>(children: SchemaOf<T, P>, options?: FolderOptions): FolderNode {
  return {
    isFolder: true,
    children: children as Schema,
    options,
  };
}

export function useInspectorControls<
  T extends Record<string, unknown>,
  const P extends PropertyMap<T>,
>(
  name: string,
  schema: SchemaOf<T, P>,
  options?: InspectorControlsOptions,
): void {
  const renderer = useRenderer();
  const inspectorEnabled = useInspectorEnabled();
  const enabled = inspectorEnabled && (options?.enabled ?? true);
  const collapsed = options?.collapsed;
  const remountKey = depsKey(options?.deps ?? NO_DEPS);

  const latest = useRef({ schema: schema as Schema, collapsed });
  const mounted = useRef<MountedControls | null>(null);

  useEffect(() => {
    latest.current = { schema: schema as Schema, collapsed };
  });

  useEffect(() => {
    if (!enabled) return;

    const gpuRenderer = resolveWebGPURenderer(renderer);
    if (!gpuRenderer) return;

    const handle = mountLazily(gpuRenderer, name, () => latest.current);
    mounted.current = handle;

    return () => {
      if (mounted.current === handle) mounted.current = null;
      handle.dispose();
    };
  }, [renderer, name, enabled, remountKey]);

  useEffect(() => {
    mounted.current?.sync();
  });
}
