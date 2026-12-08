/*
 * Value & Target Helpers
 */

type RefLike<T> = { readonly current: T | null };
type Unwrap<T> = NonNullable<T extends RefLike<infer U> ? U : T>;

export type RgbLike = {
  r: number;
  g: number;
  b: number;
};

export type VectorLike = {
  x: number;
  y: number;

  /** Excludes `THREE.Quaternion`, which exposes x/y/z/w but cannot be edited as a vector. */
  readonly isQuaternion?: never;
} & ({ z?: number; w?: never } | { z: number; w: number });

type ControlledValue = number | boolean | string;
type DirectValue = RgbLike | VectorLike;
type Editable = ControlledValue | DirectValue;

/** Extracts an editable value from a .value wrapper (e.g. a TSL uniform). */
type Wrapped<P> = P extends { value: infer U }
  ? U extends Editable
    ? U
    : never
  : never;

type ValueOf<P> = [Wrapped<P>] extends [never]
  ? P extends Editable
    ? P
    : never
  : Wrapped<P>;

/** Resolves a directly editable value from a target or .value wrapper. */
type SelfValue<P> = [Wrapped<P>] extends [never]
  ? P extends DirectValue
    ? P
    : never
  : Wrapped<P>;

type EditableKeys<T> = {
  [K in keyof T]-?: [ValueOf<T[K]>] extends [never] ? never : K;
}[keyof T];

/** Primitive value types supported by dropdown select controls. */
export type Choice = ControlledValue;

/** Dropdown options as a value array or a `{ label: value }` map. */
export type Choices<V> = readonly V[] | Readonly<Record<string, V>>;

/** Supported vector axis keys. */
export type Axis = "x" | "y" | "z" | "w";

type AxisLabels = Partial<Record<Axis, string>>;

/*
 * Control & Schema Definitions
 */

export type NumberOptions = {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
};

/**
 * Synchronizes external target changes back to the inspector.
 * Pass `true` to sync every animation frame, or `{ fps }` to throttle updates per second.
 */
export type ListenOption = boolean | { readonly fps?: number };

/** Options for configuring a folder in the inspector. */
export type FolderOptions = {
  /** Starts the folder collapsed. Applied only when the folder is first created. */
  readonly collapsed?: boolean;

  /** Shows or hides the folder without unmounting it, and pauses listening while hidden. Defaults to `true`. */
  readonly enabled?: boolean;

  /** Default `listen` setting inherited by target-bound controls inside this folder. Frozen at mount. */
  readonly listen?: ListenOption;
};

/** Options for configuring the inspector controls mounted by the hook. */
export type InspectorControlsOptions = {
  /** Mounts or unmounts the controls group when toggled. Defaults to `true`. */
  readonly enabled?: boolean;

  /** Starts the root group collapsed. Read at mount time; pass `deps` to remount. */
  readonly collapsed?: boolean;

  /** Rebuilds controls when any dependency changes. */
  readonly deps?: readonly unknown[];

  /** Default `listen` setting for controls in this group. Read at mount time; pass `deps` to remount. */
  readonly listen?: ListenOption;
};

/** Runtime configuration shared by all control kinds. `SchemaOf` narrows these via `Config<V>`. */
export type ControlConfig = NumberOptions & {
  readonly onChange?: (value: unknown) => void;
  readonly labels?: AxisLabels;
  readonly collapsed?: boolean;
  readonly options?: Choices<Choice>;
  readonly color?: boolean;
  readonly info?: string;
  readonly debounce?: number;
  readonly enabled?: boolean;
};

export type TargetNode = ControlConfig & {
  readonly target: unknown;
  readonly property?: string;
  readonly value?: never;
  readonly listen?: ListenOption;
};

export type ControlledNode = ControlConfig & {
  readonly value: ControlledValue;
  readonly target?: never;
  readonly property?: never;
  readonly listen?: never;
};

export type ControlNode = TargetNode | ControlledNode;

export type FolderNode = {
  readonly isFolder: true;
  readonly children: Schema;
  readonly options?: FolderOptions;
};

export type ActionConfig = {
  readonly onClick: () => void;

  /** Shows or hides the button without unmounting it. Defaults to `true`. */
  readonly enabled?: boolean;

  /** Tooltip text shown on the button. */
  readonly info?: string;
};

export type ActionNode = (() => void) | ActionConfig;

export type SchemaNode = ControlNode | FolderNode | ActionNode;

export type Schema = Readonly<Record<string, SchemaNode>>;

/*
 * Type-Level Schema Inference
 */

/** Exposes an option type `X` only when `V` overlaps the supported value types `U`. */
type CompatibleOption<V, U, X> = [Extract<V, U>] extends [never] ? never : X;

/** Type-checked mirror of `ControlConfig` that restricts options to compatible value types. */
type Config<V> = {
  readonly min?: CompatibleOption<V, number | VectorLike, number>;
  readonly max?: CompatibleOption<V, number | VectorLike, number>;
  readonly step?: CompatibleOption<V, number | VectorLike, number>;

  /** Custom labels for vector axes (`x`, `y`, `z`, `w`). */
  readonly labels?: CompatibleOption<V, VectorLike, AxisLabels>;

  /** Whether the control's nested folder starts collapsed. */
  readonly collapsed?: CompatibleOption<V, VectorLike, boolean>;

  /** Available choices for rendering the control as a dropdown. */
  readonly options?: CompatibleOption<V, Choice, Choices<Extract<V, Choice>>>;

  /** Overrides automatic color detection (`true` forces a color picker, `false` disables it). */
  readonly color?: CompatibleOption<V, number | string, boolean>;

  /** Optional tooltip text shown on the control. */
  readonly info?: string;

  /** Delay in milliseconds before invoking `onChange`. */
  readonly debounce?: number;

  /** Shows or hides the control without unmounting it, and pauses listening while hidden. Defaults to `true`. */
  readonly enabled?: boolean;

  onChange?(value: V): void;
};

type DefinedKey<P> = Exclude<P, undefined>;

type IsOmittedKey<T, P> = [DefinedKey<P>] extends [never]
  ? true
  : [EditableKeys<Unwrap<T>>] extends [DefinedKey<P>]
    ? true
    : false;

type IsUnion<T, U = T> = T extends unknown
  ? [U] extends [T]
    ? false
    : true
  : never;

type Widen<T> =
  IsUnion<T> extends true
    ? T
    : T extends number
      ? number
      : T extends boolean
        ? boolean
        : T extends string
          ? string
          : T;

type PropertyValue<U, K> = [K] extends [keyof U] ? ValueOf<U[K]> : Editable;

/** Resolves the value type used to type-check a schema entry's options and `onChange`. */
type ResolveValue<T, P> = [T] extends [ControlledValue]
  ? Widen<T>
  : IsOmittedKey<T, P> extends true
    ? [SelfValue<Unwrap<T>>] extends [never]
      ? PropertyValue<Unwrap<T>, DefinedKey<P>>
      : SelfValue<Unwrap<T>>
    : PropertyValue<Unwrap<T>, DefinedKey<P>>;

type TargetConstraints = {
  readonly value?: never;
  readonly listen?: ListenOption;
};

/** Enforces valid `target`/`property`/`value` combinations per entry. */
type ControlConstraints<T> = [T] extends [ControlledValue]
  ? {
      readonly target?: never;
      readonly property?: never;
      readonly listen?: never;
    }
  : TargetConstraints &
      ([SelfValue<Unwrap<T>>] extends [never]
        ? { readonly property: EditableKeys<Unwrap<T>> }
        : { readonly property?: EditableKeys<Unwrap<T>> });

type IsActionFn<T> = [T] extends [never]
  ? false
  : [T] extends [() => void]
    ? true
    : false;

type SchemaEntry<T, P> =
  | (IsActionFn<NoInfer<T>> extends true
      ? never
      : {
          readonly target?: T;
          readonly value?: T & ControlledValue;
        } & NoInfer<Config<ResolveValue<T, P>>> &
          NoInfer<ControlConstraints<T>>)
  | ({
      readonly onClick: T;
    } & NoInfer<ActionConfig & { readonly property?: never }>)
  | (unknown extends NoInfer<T> ? FolderNode | (() => void) : never);

export type SchemaOf<T extends Record<string, unknown>, P extends object> = {
  readonly [K in keyof T]: SchemaEntry<T[K], K extends keyof P ? P[K] : never>;
} & {
  readonly [K in keyof P]?: { readonly property?: P[K] | (string & {}) };
};
