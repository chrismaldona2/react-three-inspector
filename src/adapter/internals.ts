import { REVISION } from "three/webgpu";
import type { Group } from "../internal-types";
import type { NumberOptions } from "../types";
import { isRecord } from "../utils/guards";
import { PREFIX } from "../utils/log";

type ItemNode = {
  readonly parent: ItemNode | null;
  remove(item: unknown): unknown;
};

type GroupEntry = {
  readonly editor: unknown;
  readonly subItem: unknown;
};

type ParametersTab = {
  readonly groups: unknown[];
  hide(): unknown;
};

type RuntimeGroup = Group & {
  readonly objects: GroupEntry[];
  readonly paramList: ItemNode;
  readonly parameters: ParametersTab;
};

/** @internal Runtime shape of a Three.js Inspector Value editor (fills gaps in `@types/three`). */
export type InspectorEditor<T = unknown> = {
  readonly domElement: HTMLElement;
  name(label: string): unknown;
  info(text: string): unknown;
  show(): unknown;
  hide(): unknown;
  getValue(): T;
  setValue(value: T): unknown;
  addEventListener(
    type: "change",
    listener: (event: { value: T }) => void,
  ): void;
};

/** Checks whether `value` has the `parent` and `remove` shape of an Inspector item node. */
function isItemNode(value: unknown): value is ItemNode {
  if (!isRecord(value) || typeof value.remove !== "function") return false;

  const parent = value.parent;
  return (
    parent == null || (isRecord(parent) && typeof parent.remove === "function")
  );
}

/** Checks whether `value` has the `editor` and `subItem` shape of a group entry. */
function isGroupEntry(value: unknown): value is GroupEntry {
  return isRecord(value) && "editor" in value && "subItem" in value;
}

/** Checks whether `value` has the `groups` and `hide` shape of the Parameters tab. */
function isParametersTab(value: unknown): value is ParametersTab {
  return (
    isRecord(value) &&
    Array.isArray(value.groups) &&
    typeof value.hide === "function"
  );
}

/** @internal Thrown when Three.js no longer exposes an expected Inspector field. */
export class UnsupportedThreeError extends Error {
  constructor(detail: string) {
    super(
      `${PREFIX} Unsupported three r${REVISION}: ${detail}. This three.js version is not supported yet; please open an issue.`,
    );
    this.name = "UnsupportedThreeError";
  }
}

/** @internal Asserts that `group` exposes the internal fields needed for cleanup. */
export function assertRuntimeGroup(
  group: Group,
): asserts group is RuntimeGroup {
  const value: unknown = group;
  if (
    !isRecord(value) ||
    !Array.isArray(value.objects) ||
    !value.objects.every(isGroupEntry) ||
    !isItemNode(value.paramList) ||
    !isParametersTab(value.parameters)
  ) {
    throw new UnsupportedThreeError(
      "ParametersGroup no longer exposes `objects`, `paramList`, and `parameters`",
    );
  }
}

/** @internal Removes an editor from a group's DOM list and internal `objects` array. */
export function removeEditor(group: Group, editor: unknown): void {
  assertRuntimeGroup(group);

  const index = group.objects.findIndex((entry) => entry.editor === editor);
  const entry = group.objects[index];
  if (entry === undefined) return;

  group.paramList.remove(entry.subItem);
  group.objects.splice(index, 1);
}

/** @internal Detaches a subfolder's DOM list from its parent group. */
export function removeFolder(parent: Group, child: Group): void {
  assertRuntimeGroup(parent);
  assertRuntimeGroup(child);

  parent.paramList.remove(child.paramList);
}

/** @internal Removes a root group from the Parameters tab and hides the tab if empty. */
export function removeRoot(group: Group): void {
  assertRuntimeGroup(group);

  const { groups } = group.parameters;
  const index = groups.indexOf(group);
  if (index === -1) return;

  group.paramList.parent?.remove(group.paramList);
  groups.splice(index, 1);

  if (groups.length === 0) group.parameters.hide();
}

/** @internal Sets `min`, `max`, and `step` attributes on a ValueNumber's input element. */
export function applyNumberLimits(
  editor: unknown,
  limits: NumberOptions,
): void {
  const { min, max, step } = limits;
  if (min === undefined && max === undefined && step === undefined) return;

  const input = isRecord(editor) ? editor.input : undefined;
  if (
    typeof HTMLInputElement === "undefined" ||
    !(input instanceof HTMLInputElement)
  ) {
    throw new UnsupportedThreeError("ValueNumber no longer exposes `input`");
  }

  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  if (step !== undefined) input.step = String(step);
}
