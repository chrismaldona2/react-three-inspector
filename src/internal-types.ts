import type { ParametersGroup } from "three/addons/inspector/tabs/Parameters.js";
import type { InspectorControlsOptions } from "./types";

/** @internal Options accepted when creating a root or folder group. */
export type GroupOptions = {
  readonly collapsed?: boolean;
};

/** @internal Inspector parameter group handle. */
export type InspectorGroup = ParametersGroup;

/** @internal Idempotent cleanup callback. */
export type Dispose = () => void;

/** @internal Read/write binding for an editor's value. */
export type Slot<T> = {
  readonly get: () => T;
  readonly set: (value: T) => void;
};

/** @internal Display metadata for a mounted control. */
export type ControlSpec = {
  readonly name: string;
  readonly info?: string;
};

/** @internal Shared visibility and cleanup handle for mounted nodes. */
export type NodeHandle = {
  readonly setVisible: (visible: boolean) => void;
  readonly dispose: Dispose;
};

/** @internal Handle for a shared root or folder group. */
export type GroupHandle = NodeHandle & {
  readonly group: InspectorGroup;
};

/** @internal Pushes external values into, and controls visibility and cleanup of, a mounted editor. */
export type ControlHandle<T> = NodeHandle & {
  readonly push: (value: T) => void;
  readonly isBusy: () => boolean;
};

/** @internal Handle for syncing and disposing a mounted schema. */
export type MountedControls = {
  readonly sync: () => void;
  readonly dispose: Dispose;
};

/** @internal Initial options forwarded when mounting a hook's root group. */
export type MountOptions = Pick<
  InspectorControlsOptions,
  "collapsed" | "listen"
>;
