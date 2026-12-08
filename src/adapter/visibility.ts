import type { Inspector } from "three/examples/jsm/inspector/Inspector.js";
import { isInspectorShown, subscribeInspectorShown } from "../config";
import { errorMessage, warnOnce } from "../utils/log";
import type { Dispose } from "../internal-types";

let tracked = new WeakSet<Inspector>();

// Dead refs are pruned on the next visibility notification
const refs = new Set<WeakRef<Inspector>>();
let unsubscribe: Dispose | null = null;

function safeSetVisible(inspector: Inspector, shown: boolean): void {
  try {
    if (inspector.getVisible() !== shown) inspector.setVisible(shown);
  } catch (error) {
    warnOnce(
      `Could not update inspector visibility: ${errorMessage(error)}`,
      "visibility:failed",
    );
  }
}

function applyAll(): void {
  const shown = isInspectorShown();
  for (const ref of refs) {
    const inspector = ref.deref();
    if (inspector) safeSetVisible(inspector, shown);
    else refs.delete(ref);
  }
}

/** @internal Binds an `Inspector` instance to global `enabled && visible` state. */
export function bindInspectorVisibility(inspector: Inspector): void {
  if (!tracked.has(inspector)) {
    tracked.add(inspector);
    refs.add(new WeakRef(inspector));
  }

  // Lazily subscribed so `sideEffects: false` stays truthful
  unsubscribe ??= subscribeInspectorShown(applyAll);

  // Only touch the DOM on initial bind if currently hidden
  if (!isInspectorShown()) safeSetVisible(inspector, false);
}

/** @internal Drops all bindings and the store subscription. Used for test cleanup. */
export function resetInspectorVisibility(): void {
  unsubscribe?.();
  unsubscribe = null;
  tracked = new WeakSet();
  refs.clear();
}
