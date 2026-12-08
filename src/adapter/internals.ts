import { REVISION } from "three/webgpu";
import type { InspectorGroup } from "../internal-types";
import type { NumberOptions } from "../types";
import { isRecord, type UnknownRecord } from "../utils/guards";
import { InspectorError } from "../utils/log";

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

type RuntimeGroup = InspectorGroup & {
  readonly objects: GroupEntry[];
  readonly paramList: ItemNode;
  readonly parameters: ParametersTab;
};

/** @internal Base runtime shape of a Three.js Inspector editor (fills gaps in `@types/three`). */
export type InspectorEditor = {
  readonly domElement: HTMLElement;
  name(label: string): unknown;
  info(text: string): unknown;
  show(): unknown;
  hide(): unknown;
};

/** @internal Runtime shape of a Three.js Inspector value editor. */
export type ValueEditor<T = unknown> = InspectorEditor & {
  getValue(): T;
  setValue(value: T): unknown;
};

function hasMethod<K extends string>(
  value: unknown,
  key: K,
): value is UnknownRecord & Record<K, (...args: never[]) => unknown> {
  return isRecord(value) && typeof value[key] === "function";
}

function isElement(value: unknown): value is HTMLElement {
  return (
    isRecord(value) &&
    typeof value.tagName === "string" &&
    isRecord(value.ownerDocument) &&
    hasMethod(value, "addEventListener") &&
    hasMethod(value, "removeEventListener") &&
    hasMethod(value, "contains")
  );
}

function isItemNode(value: unknown): value is ItemNode {
  return (
    hasMethod(value, "remove") &&
    (value.parent == null || hasMethod(value.parent, "remove"))
  );
}

function isInputElement(value: unknown): value is HTMLInputElement {
  return isElement(value) && value.tagName === "INPUT";
}

function isGroupEntry(value: unknown): value is GroupEntry {
  return isRecord(value) && "editor" in value && "subItem" in value;
}

function isParametersTab(value: unknown): value is ParametersTab {
  return (
    isRecord(value) && Array.isArray(value.groups) && hasMethod(value, "hide")
  );
}

/** @internal Thrown when Three.js no longer exposes an expected Inspector field. */
export class UnsupportedThreeError extends InspectorError {
  constructor(detail: string) {
    super(
      `Unsupported three r${REVISION}: ${detail}. This three.js version is not supported yet; please open an issue.`,
    );
    this.name = "UnsupportedThreeError";
  }
}

/** @internal Asserts that `group` exposes the internal fields needed for cleanup. */
export function assertRuntimeGroup(
  group: InspectorGroup,
): asserts group is RuntimeGroup {
  const value: unknown = group;
  if (
    !isRecord(value) ||
    !Array.isArray(value.objects) ||
    !value.objects.every(isGroupEntry) ||
    !isItemNode(value.paramList) ||
    !isParametersTab(value.parameters)
  )
    throw new UnsupportedThreeError(
      "ParametersGroup no longer exposes `objects`, `paramList`, and `parameters`",
    );
}

/** @internal Asserts that `value` exposes the base Inspector editor methods. */
export function assertInspectorEditor(
  value: unknown,
): asserts value is InspectorEditor {
  if (
    !isRecord(value) ||
    !isElement(value.domElement) ||
    !hasMethod(value, "name") ||
    !hasMethod(value, "info") ||
    !hasMethod(value, "show") ||
    !hasMethod(value, "hide")
  )
    throw new UnsupportedThreeError(
      "Inspector editor no longer exposes `domElement`, `name`, `info`, `show`, and `hide`",
    );
}

/** @internal Asserts that `value` exposes `getValue` and `setValue`. */
export function assertValueEditor<T>(
  value: unknown,
): asserts value is ValueEditor<T> {
  assertInspectorEditor(value);
  if (!hasMethod(value, "getValue") || !hasMethod(value, "setValue")) {
    throw new UnsupportedThreeError(
      "Inspector value editor no longer exposes `getValue` and `setValue`",
    );
  }
}

/** @internal Removes an editor from a group's DOM list and internal `objects` array. */
export function removeEditor(group: InspectorGroup, editor: unknown): void {
  assertRuntimeGroup(group);

  const index = group.objects.findIndex((entry) => entry.editor === editor);
  const entry = group.objects[index];
  if (!entry) return;

  group.paramList.remove(entry.subItem);
  group.objects.splice(index, 1);
}

/** @internal Detaches a subfolder's DOM list from its parent group. */
export function removeFolder(
  parent: InspectorGroup,
  child: InspectorGroup,
): void {
  assertRuntimeGroup(parent);
  assertRuntimeGroup(child);

  parent.paramList.remove(child.paramList);
}

/** @internal Removes a root group from the Parameters tab and hides the tab if empty. */
export function removeRoot(group: InspectorGroup): void {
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
  if (!isInputElement(input)) {
    throw new UnsupportedThreeError("ValueNumber no longer exposes `input`");
  }

  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  if (step !== undefined) input.step = String(step);
}
