import type { ParametersGroup } from "three/addons/inspector/tabs/Parameters.js";

/** @internal Options accepted when creating a root or folder group. */
export type RootOptions = {
  readonly collapsed?: boolean;
};

/** @internal Inspector parameter group handle. */
export type Group = ParametersGroup;

/** @internal Idempotent cleanup callback. */
export type Dispose = () => void;

/** @internal Read/write binding for an editor's value. */
export type Slot<T> = {
  get(): T;
  set(value: T): void;
};

/** @internal Display metadata for a mounted control. */
export type ControlSpec = {
  readonly name: string;
  readonly info?: string;
};

/** @internal Handle for pushing updates to and disposing a mounted editor. */
export type ControlHandle<T> = {
  readonly push: (value: T) => void;
  readonly dispose: Dispose;
};

/** @internal Handle for syncing and disposing a mounted schema. */
export type MountedControls = {
  readonly sync: () => void;
  readonly dispose: Dispose;
};
