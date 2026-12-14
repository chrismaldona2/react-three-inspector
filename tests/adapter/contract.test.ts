import { WebGPURenderer } from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { ensureInspector } from "../../src/adapter/inspector";
import {
  applyNumberLimits,
  assertInspectorEditor,
  assertRuntimeGroup,
  assertValueEditor,
  removeEditor,
  removeFolder,
  removeRoot,
  type ValueEditor,
} from "../../src/adapter/internals";
import type { InspectorGroup } from "../../src/internal-types";
import { isWebGPURenderer } from "../../src/utils/guards";
import { createRoot, query } from "../helpers";

type Fixture = ReturnType<typeof createFixture>;

type EditorMaker = {
  readonly kind: string;
  readonly make: (group: InspectorGroup, fixture: Fixture) => unknown;
  readonly isValue: boolean;
};

function withRoot(run: (root: InspectorGroup) => void): void {
  const root = createRoot();
  try {
    run(root);
  } finally {
    removeRoot(root);
  }
}

function createFixture() {
  return { n: 0.5, s: "a", c: 0xff0000, b: true, t: "x", f: () => {} };
}

function asValueEditor<T = unknown>(editor: unknown): ValueEditor<T> {
  assertValueEditor<T>(editor);
  return editor;
}

const editorMakers: readonly EditorMaker[] = [
  { kind: "number", make: (group, f) => group.add(f, "n"), isValue: true },
  {
    kind: "slider",
    make: (group, f) => group.add(f, "n", 0, 1, 0.1),
    isValue: true,
  },
  {
    kind: "select",
    make: (group, f) => group.add(f, "s", ["a", "b"]),
    isValue: true,
  },
  { kind: "color", make: (group, f) => group.addColor(f, "c"), isValue: true },
  { kind: "boolean", make: (group, f) => group.add(f, "b"), isValue: true },
  { kind: "text", make: (group, f) => group.add(f, "t"), isValue: true },
  { kind: "button", make: (group, f) => group.add(f, "f"), isValue: false },
];

describe("three.js runtime contract", () => {
  it("WebGPURenderer instances satisfy isWebGPURenderer", () => {
    const renderer = new WebGPURenderer({
      canvas: document.createElement("canvas"),
    });
    vi.spyOn(renderer, "init").mockReturnValue(new Promise(() => {}));
    try {
      expect(isWebGPURenderer(renderer)).toBe(true);
    } finally {
      renderer.dispose();
    }
  });

  it("ensureInspector upgrades a real renderer and creates valid runtime groups", () => {
    const renderer = new WebGPURenderer({
      canvas: document.createElement("canvas"),
    });
    vi.spyOn(renderer, "init").mockReturnValue(new Promise(() => {}));

    try {
      const inspector = ensureInspector(renderer);
      expect(renderer.inspector).toBe(inspector);

      const group = inspector.createParameters("Contract");
      try {
        expect(() => assertRuntimeGroup(group)).not.toThrow();
      } finally {
        removeRoot(group);
      }
    } finally {
      renderer.dispose();
    }
  });

  it("ValueNumber exposes an HTMLInputElement and accepts min/max/step limits", () => {
    withRoot((root) => {
      assertRuntimeGroup(root);
      const editor = root.add({ val: 5 }, "val");

      expect(() =>
        applyNumberLimits(editor, { min: 0, max: 10, step: 0.5 }),
      ).not.toThrow();

      const input = (editor as unknown as { input: HTMLInputElement }).input;
      expect(input).toBeInstanceOf(HTMLInputElement);
      expect(input.min).toBe("0");
      expect(input.max).toBe("10");
      expect(input.step).toBe("0.5");
    });
  });

  it("removeEditor removes an editor from ParametersGroup.objects", () => {
    withRoot((root) => {
      assertRuntimeGroup(root);
      const editor = root.add({ val: 5 }, "val");

      removeEditor(root, editor);
      expect(root.objects).toHaveLength(0);
    });
  });

  it("removeFolder detaches a subfolder from its parent group", () => {
    withRoot((root) => {
      const sub = root.addFolder("Sub");
      assertRuntimeGroup(sub);
      expect(() => removeFolder(root, sub)).not.toThrow();
    });
  });

  it("removeRoot removes the group and hides the Parameters tab when empty", () => {
    const root = createRoot();
    assertRuntimeGroup(root);
    const hideSpy = vi.spyOn(root.parameters, "hide");

    removeRoot(root);

    expect(root.parameters.groups).not.toContain(root);
    expect(hideSpy).toHaveBeenCalledTimes(1);
  });
});

describe("three.js editor behavior contract", () => {
  it.each(editorMakers)(
    "$kind editor satisfies runtime assertions and toggles visibility idempotently",
    ({ make, isValue }) => {
      withRoot((root) => {
        assertRuntimeGroup(root);

        const editor: unknown = make(root, createFixture());
        if (isValue) assertValueEditor(editor);
        else assertInspectorEditor(editor);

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
        editor.hide();
        expect(wrapper.style.display).toBe("none");

        editor.show();
        editor.show();
        expect(wrapper.style.display).toBe("");
      });
    },
  );

  it("ParametersGroup.hide()/show() toggles its paramList wrapper idempotently", () => {
    withRoot((root) => {
      const sub = root.addFolder("Sub");
      assertRuntimeGroup(sub);

      sub.hide();
      sub.hide();
      expect(sub.paramList.domElement.style.display).toBe("none");

      sub.show();
      sub.show();
      expect(sub.paramList.domElement.style.display).toBe("");
    });
  });

  it("editor.setValue() dispatches change synchronously", () => {
    withRoot((root) => {
      const editor = asValueEditor<number>(root.add(createFixture(), "n"));

      const seen: unknown[] = [];
      const target = editor as unknown as {
        addEventListener(
          type: "change",
          listener: (event: { value: unknown }) => void,
        ): void;
      };
      target.addEventListener("change", (e) => seen.push(e.value));

      editor.setValue(3);
      expect(seen).toEqual([3]);
    });
  });

  // Browsers snap range values to `step`, so `getValue()` can differ from what was set.
  // jsdom doesn't snap, so this pins that `getValue()` reads the range input.
  it("slider reads getValue() from its range input", () => {
    withRoot((root) => {
      const slider = asValueEditor<number>(
        root.add(createFixture(), "n", 0, 1, 0.1),
      );
      const range = query<HTMLInputElement>(
        slider.domElement,
        'input[type="range"]',
      );

      slider.setValue(0.4);
      expect(range.value).toBe("0.4");
      expect(slider.getValue()).toBe(0.4);
    });
  });

  it("select.setValue() with an unknown value yields undefined", () => {
    withRoot((root) => {
      const select = asValueEditor<string>(
        root.add(createFixture(), "s", ["a", "b"]),
      );

      select.setValue("zzz");
      expect(select.getValue()).toBeUndefined();
    });
  });

  it.each(
    editorMakers.filter(({ kind }) => kind === "text" || kind === "number"),
  )(
    "$kind editor renders an input[type=$kind] inside domElement",
    ({ kind, make }) => {
      withRoot((root) => {
        const editor = asValueEditor(make(root, createFixture()));
        const input = query<HTMLInputElement>(editor.domElement, "input");
        expect(input.type).toBe(kind);
      });
    },
  );
});
