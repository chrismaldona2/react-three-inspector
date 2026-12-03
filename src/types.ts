import type { Color } from "three/webgpu";
import type { ParametersGroup } from "three/addons/inspector/tabs/Parameters.js";

/*
 * Value & Target Helpers
 */

export type RefLike<T> = { readonly current: T | null };
export type Unwrap<T> = NonNullable<T extends RefLike<infer U> ? U : T>;

export type RgbLike = {
  r: number;
  g: number;
  b: number;
};

export type VectorLike = {
  x: number;
  y: number;
  z?: number;
  w?: number;
  readonly isQuaternion?: never;
};

export type ControlledValue = number | boolean | string;
type ColorLike = Color | RgbLike;
type DirectValue = ColorLike | VectorLike;
type Editable = ControlledValue | DirectValue;

type Wrapped<P> = P extends { value: infer U }
  ? U extends Editable
    ? U
    : never
  : never;

export type ValueOf<P> = [Wrapped<P>] extends [never]
  ? P extends Editable
    ? P
    : never
  : Wrapped<P>;

type SelfValue<P> = [Wrapped<P>] extends [never]
  ? P extends DirectValue
    ? P
    : never
  : Wrapped<P>;

export type EditableKeys<T> = {
  [K in keyof T]-?: [ValueOf<T[K]>] extends [never] ? never : K;
}[keyof T];

type Choice = string | number | boolean;
type Choices<V> = readonly V[] | Readonly<Record<string, V>>;
type AxisLabels = Partial<Record<"x" | "y" | "z" | "w", string>>;

/*
 * Control & Schema Definitions
 */

export type NumberOptions = {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
};

/** Options for configuring a folder in the inspector. */
export type FolderOptions = {
  /** Whether the folder starts collapsed. */
  readonly collapsed?: boolean;
};

/** Options for configuring the inspector controls mounted by the hook. */
export type InspectorControlsOptions = FolderOptions & {
  /** Mounts or unmounts the controls group when toggled. Defaults to `true`. */
  readonly enabled?: boolean;

  /** Rebuilds controls when any dependency changes. */
  readonly deps?: readonly unknown[];
};

export type ControlConfig = NumberOptions & {
  readonly onChange?: (value: unknown) => void;
  readonly labels?: AxisLabels;
  readonly collapsed?: boolean;
  readonly options?: Choices<Choice>;
  readonly color?: boolean;
  readonly info?: string;
  readonly debounce?: number;
};

export type TargetControlNode = ControlConfig & {
  readonly target: unknown;
  readonly property?: string;
  readonly value?: never;
};

export type ControlledControlNode = ControlConfig & {
  readonly value: ControlledValue;
  readonly target?: never;
  readonly property?: never;
};

export type ControlNode = TargetControlNode | ControlledControlNode;

export type FolderNode = {
  readonly isFolder: true;
  readonly children: Schema;
  readonly options?: FolderOptions;
};

export type SchemaNode = ControlNode | FolderNode | (() => void);

export type Schema = Readonly<Record<string, SchemaNode>>;

/*
 * Type-Level Schema Inference
 */

type Opt<V, U, X> = [Extract<V, U>] extends [never] ? never : X;

// Type-checked mirror of ControlConfig that restricts options to compatible value types
type Config<V> = {
  readonly min?: Opt<V, number | VectorLike, number>;
  readonly max?: Opt<V, number | VectorLike, number>;
  readonly step?: Opt<V, number | VectorLike, number>;

  /** Custom labels for vector axes (`x`, `y`, `z`, `w`). */
  readonly labels?: Opt<V, VectorLike, AxisLabels>;

  /** Whether the control's nested folder starts collapsed. */
  readonly collapsed?: Opt<V, VectorLike, boolean>;

  /** Available choices for rendering the control as a dropdown. */
  readonly options?: Opt<V, Choice, Choices<Extract<V, Choice>>>;

  /** Overrides automatic color detection (`true` forces a color picker, `false` disables it). */
  readonly color?: Opt<V, number | string, boolean>;

  /** Optional tooltip text shown on the control. */
  readonly info?: string;

  /** Delay in milliseconds before invoking `onChange`. */
  readonly debounce?: number;

  onChange?(value: V): void;
};

type DefinedKey<P> = Exclude<P, undefined>;

type IsOmittedKey<T, P> = [DefinedKey<P>] extends [never]
  ? true
  : [EditableKeys<Unwrap<T>>] extends [DefinedKey<P>]
    ? true
    : false;

type Widen<T> = T extends number
  ? number
  : T extends boolean
    ? boolean
    : T extends string
      ? string
      : T;

type PropertyValue<U, K> = [K] extends [keyof U] ? ValueOf<U[K]> : Editable;

type ResolveValue<T, P> = T extends ControlledValue
  ? Widen<T>
  : IsOmittedKey<T, P> extends true
    ? [SelfValue<Unwrap<T>>] extends [never]
      ? PropertyValue<Unwrap<T>, DefinedKey<P>>
      : SelfValue<Unwrap<T>>
    : PropertyValue<Unwrap<T>, DefinedKey<P>>;

type ControlConstraints<T> = T extends ControlledValue
  ? { readonly target?: never; readonly property?: never }
  : [SelfValue<Unwrap<T>>] extends [never]
    ? { readonly property: EditableKeys<Unwrap<T>>; readonly value?: never }
    : { readonly property?: EditableKeys<Unwrap<T>>; readonly value?: never };

type SchemaEntry<T, P> =
  | ({
      readonly target?: T;
      readonly value?: T & ControlledValue;
    } & NoInfer<Config<ResolveValue<T, P>>> &
      NoInfer<ControlConstraints<T>>)
  | (unknown extends NoInfer<T> ? FolderNode | (() => void) : never);

export type PropertyKeyMap = Readonly<Record<string, PropertyKey>>;

export type SchemaOf<T extends Record<string, unknown>, P extends object> = {
  readonly [K in keyof T]: SchemaEntry<T[K], K extends keyof P ? P[K] : never>;
} & {
  readonly [K in keyof P]?: { readonly property?: P[K] | (string & {}) };
};

/*
 * Internal Adapter & Mount Types
 */

export type Group = ParametersGroup;
export type Dispose = () => void;

export type Slot<T> = {
  get(): T;
  set(value: T): void;
};

export type ControlSpec = {
  readonly name: string;
  readonly info?: string;
};

export type ControlHandle<T> = {
  readonly push: (value: T) => void;
  readonly dispose: Dispose;
};

export type MountedControls = {
  readonly sync: () => void;
  readonly dispose: Dispose;
};
