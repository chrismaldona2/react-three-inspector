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
import type { Group } from "../../src/internal-types";
import { isWebGPURenderer } from "../../src/utils/guards";

// @types/three currently omits domElement, getValue, setValue, and the "change" event on base Value
type RuntimeEditor = {
  domElement: HTMLElement;
  show(): unknown;
  hide(): unknown;
  getValue(): unknown;
  setValue(value: unknown): unknown;
  addEventListener(
    type: "change",
    listener: (event: { value: unknown }) => void,
  ): void;
};

type Proxy = ReturnType<typeof createProxy>;
type EditorMaker = readonly [string, (group: Group, proxy: Proxy) => unknown];

function createRoot(): Group {
  return new Parameters({} as string).createGroup("ContractRoot");
}

function createProxy() {
  return { n: 0.5, s: "a", c: 0xff0000, b: true, t: "x", f: () => {} };
}

function asEditor(editor: unknown): RuntimeEditor {
  return editor as RuntimeEditor;
}

const editorMakers: readonly EditorMaker[] = [
  ["number", (g, p) => g.add(p, "n")],
  ["slider", (g, p) => g.add(p, "n", 0, 1, 0.1)],
  ["select", (g, p) => g.add(p, "s", ["a", "b"])],
  ["color", (g, p) => g.addColor(p, "c")],
  ["boolean", (g, p) => g.add(p, "b")],
  ["text", (g, p) => g.add(p, "t")],
  ["button", (g, p) => g.add(p, "f")],
];

describe("three.js runtime contract", () => {
  it("WebGPURenderer instances satisfy isWebGPURenderer", () => {
    const renderer = new WebGPURenderer({
      canvas: document.createElement("canvas"),
    });
    expect(isWebGPURenderer(renderer)).toBe(true);
    renderer.dispose();
  });

  it("ParametersGroup exposes objects, paramList, and parameters and supports removal", () => {
    const root = createRoot();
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

describe("three.js editor & group visibility / listen contract", () => {
  it.each(editorMakers)(
    "%s editor exposes domElement and toggles visibility via show/hide",
    (_kind, make) => {
      const root = createRoot();
      assertRuntimeGroup(root);

      const editor = asEditor(make(root, createProxy()));
      expect(editor.domElement).toBeInstanceOf(HTMLElement);

      const entry = root.objects.find((o) => o.editor === editor);
      const wrapper = (
        entry?.subItem as { domElement?: HTMLElement } | undefined
      )?.domElement;
      if (!(wrapper instanceof HTMLElement))
        throw new Error(
          "Expected editor subItem.domElement to be an HTMLElement",
        );

      editor.hide();
      expect(wrapper.style.display).toBe("none");

      editor.show();
      expect(wrapper.style.display).toBe("");
    },
  );

  it("ParametersGroup.hide()/show() toggles its paramList wrapper", () => {
    const root = createRoot();
    const sub = root.addFolder("Sub");
    assertRuntimeGroup(sub);

    sub.hide();
    expect(sub.paramList.domElement.style.display).toBe("none");

    sub.show();
    expect(sub.paramList.domElement.style.display).toBe("");
  });

  it("editor.setValue() dispatches change synchronously", () => {
    const root = createRoot();
    const editor = asEditor(root.add(createProxy(), "n"));

    const seen: unknown[] = [];
    editor.addEventListener("change", (e) => seen.push(e.value));

    editor.setValue(3);
    expect(seen).toEqual([3]);
  });

  it("slider reads getValue() from its range input", () => {
    const root = createRoot();
    const slider = asEditor(root.add(createProxy(), "n", 0, 1, 0.1));

    const range = slider.domElement.querySelector('input[type="range"]');
    if (!(range instanceof HTMLInputElement))
      throw new Error("Expected slider range input");

    slider.setValue(0.4);
    expect(range.value).toBe("0.4");
    expect(slider.getValue()).toBe(0.4);
  });

  it("select.setValue() with an unknown value yields undefined", () => {
    const root = createRoot();
    const select = asEditor(root.add(createProxy(), "s", ["a", "b"]));

    select.setValue("zzz");
    expect(select.getValue()).toBeUndefined();
  });

  it("editor.domElement.contains(document.activeElement) detects focus", () => {
    const root = createRoot();
    const editor = asEditor(root.add(createProxy(), "t"));

    document.body.append(editor.domElement);
    try {
      const input = editor.domElement.querySelector("input");
      if (!(input instanceof HTMLInputElement))
        throw new Error("Expected text input");

      input.focus();
      expect(editor.domElement.contains(document.activeElement)).toBe(true);
    } finally {
      editor.domElement.remove();
    }
  });
});
