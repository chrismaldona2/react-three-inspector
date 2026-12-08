import type {
  ActionConfig,
  ActionNode,
  ControlledNode,
  ControlNode,
  FolderNode,
  Schema,
  SchemaNode,
  TargetNode,
} from "../types";
import { isRecord } from "../utils/guards";

export function isActionConfig(node: unknown): node is ActionConfig {
  return isRecord(node) && typeof node.onClick === "function";
}

export function isActionNode(node: unknown): node is ActionNode {
  return typeof node === "function" || isActionConfig(node);
}

/** Returns the click callback for an action node. */
export function actionOf(node: ActionNode): () => void {
  return typeof node === "function" ? node : node.onClick;
}

export function isFolderNode(node: unknown): node is FolderNode {
  return isRecord(node) && node.isFolder === true;
}

export function isControlNode(node: unknown): node is ControlNode {
  return (
    isRecord(node) &&
    !isActionNode(node) &&
    !isFolderNode(node) &&
    ("target" in node || "value" in node)
  );
}

export function isTargetNode(node: ControlNode): node is TargetNode {
  return "target" in node;
}

export function isControlledNode(node: ControlNode): node is ControlledNode {
  return !isTargetNode(node);
}

/** Looks up the schema node at `path`. */
export function findNode(
  schema: Schema,
  path: readonly string[],
): SchemaNode | undefined {
  let node: SchemaNode | undefined;
  let children: Schema | undefined = schema;

  for (const key of path) {
    if (!children || !Object.hasOwn(children, key)) return undefined;
    node = children[key];
    children = isFolderNode(node) ? node.children : undefined;
  }

  return node;
}

/** Checks whether a schema node is enabled. */
export function isEnabled(node: unknown): boolean {
  if (isFolderNode(node)) return node.options?.enabled !== false;
  if (isActionNode(node))
    return typeof node === "function" || node.enabled !== false;
  return isControlNode(node) && node.enabled !== false;
}
