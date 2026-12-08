import type { Inspector } from "three/addons/inspector/Inspector.js";
import { Parameters as ThreeParameters } from "three/addons/inspector/tabs/Parameters.js";
import { assertRuntimeGroup } from "../src/adapter/internals";
import type { InspectorGroup } from "../src/internal-types";

function createParametersTab() {
  // @ts-expect-error @types/three types the parameter as string, but runtime expects an options object (defaulting to {})
  return new ThreeParameters({});
}

/** Creates a standalone `ParametersGroup` backed by a fresh `Parameters` tab. */
export function createRoot(name = "ContractRoot"): InspectorGroup {
  return createParametersTab().createGroup(name);
}

/** Creates a fake `Inspector` backed by a real `Parameters` tab. */
export function createFakeInspector() {
  const tab = createParametersTab();
  const domElement = document.createElement("div");
  let created: InspectorGroup | undefined;

  const inspector = {
    createParameters: (name: string) => {
      created = tab.createGroup(name);
      return created;
    },
    domElement,
    getVisible() {
      return domElement.style.display !== "none";
    },
    setVisible(value: boolean) {
      domElement.style.display = value ? "" : "none";
      return this;
    },
  } as Inspector;

  return {
    inspector,
    getGroup() {
      if (!created) throw new Error("no root group was created");
      assertRuntimeGroup(created);
      return created;
    },
  };
}

/** Queries a required element inside `root`, throwing if absent. */
export function query<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Expected "${selector}" to exist`);
  return el;
}
