import { describe, expect, it } from "vitest";
import { Parameters } from "three/addons/inspector/tabs/Parameters.js";
import { WebGPURenderer } from "three/webgpu";
import {
  applyNumberLimits,
  assertRuntimeGroup,
  removeEditor,
  removeFolder,
  removeRoot,
} from "../../src/adapter/internals";
import { isWebGPURenderer } from "../../src/utils/guards";

describe("three.js runtime contract", () => {
  it("WebGPURenderer instances satisfy isWebGPURenderer", () => {
    const renderer = new WebGPURenderer({
      canvas: document.createElement("canvas"),
    });
    expect(isWebGPURenderer(renderer)).toBe(true);
    renderer.dispose();
  });

  it("ParametersGroup exposes objects, paramList, and parameters and supports removal", () => {
    const tab = new Parameters({} as string);
    const root = tab.createGroup("ContractRoot");
    assertRuntimeGroup(root);

    // Number editor exposes HTMLInputElement and accepts min/max/step
    const proxy = { val: 5 };
    const editor = root.add(proxy, "val");
    expect(() =>
      applyNumberLimits(editor, { min: 0, max: 10, step: 0.5 }),
    ).not.toThrow();

    const input = (editor as unknown as { input: HTMLInputElement }).input;
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input.min).toBe("0");
    expect(input.max).toBe("10");
    expect(input.step).toBe("0.5");

    // Editor removal
    removeEditor(root, editor);
    expect(root.objects).toHaveLength(0);

    // Subfolder creation and removal
    const sub = root.addFolder("Sub");
    assertRuntimeGroup(sub);
    expect(() => removeFolder(root, sub)).not.toThrow();

    // Root removal
    expect(() => removeRoot(root)).not.toThrow();
    expect(root.parameters.groups).not.toContain(root);
  });
});
