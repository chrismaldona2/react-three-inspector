import type { Color } from "three";
import type { ParametersGroup } from "three/addons/inspector/tabs/Parameters.js";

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

export type NumberOptions = {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
};

type AxisLabels = Partial<Record<"x" | "y" | "z" | "w", string>>;

export type FolderOptions = {
  readonly collapsed?: boolean;
};

export type InspectorControlsOptions = FolderOptions & {
  readonly enabled?: boolean;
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

export interface FolderNode {
  readonly isFolder: true;
  readonly children: Schema;
  readonly options?: FolderOptions;
}

export type SchemaNode = ControlNode | FolderNode | (() => void);

export type Schema = Readonly<Record<string, SchemaNode>>;

type Opt<V, U, X> = [Extract<V, U>] extends [never] ? never : X;

type Config<V> = {
  readonly min?: Opt<V, number | VectorLike, number>;
  readonly max?: Opt<V, number | VectorLike, number>;
  readonly step?: Opt<V, number | VectorLike, number>;
  readonly labels?: Opt<V, VectorLike, AxisLabels>;
  readonly collapsed?: Opt<V, VectorLike, boolean>;
  readonly options?: Opt<V, Choice, Choices<Extract<V, Choice>>>;
  readonly color?: Opt<V, number | string, boolean>;
  readonly info?: string;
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

type ResolveValue<T, P> = T extends ControlledValue
  ? Widen<T>
  : IsOmittedKey<T, P> extends true
    ? [SelfValue<Unwrap<T>>] extends [never]
      ? [DefinedKey<P>] extends [keyof Unwrap<T>]
        ? ValueOf<Unwrap<T>[DefinedKey<P>]>
        : Editable
      : SelfValue<Unwrap<T>>
    : [DefinedKey<P>] extends [keyof Unwrap<T>]
      ? ValueOf<Unwrap<T>[DefinedKey<P>]>
      : Editable;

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
