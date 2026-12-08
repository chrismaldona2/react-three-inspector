import type { Dispatch, SetStateAction } from "react";
import { Color, Euler, Quaternion, Vector2, Vector3 } from "three/webgpu";
import { describe, expectTypeOf, it } from "vitest";
import {
  configureInspector,
  folder,
  isInspectorVisible,
  toggleInspector,
  useInspectorControls,
} from "../src/index";

describe("useInspectorControls type inference", () => {
  it("infers onChange types for targets, uniforms, direct values, refs, and controlled values", () => {
    const state = { speed: 1, active: true, label: "box" };
    const uniforms = { uTime: { value: 0 }, uColor: { value: new Color() } };
    const singleUniform = { value: 1.5 };
    const color = new Color();
    const rgb = { r: 1, g: 0.5, b: 0 };
    const vec2 = new Vector2();
    const vec3 = new Vector3();
    const euler = new Euler();
    const quat = new Quaternion();
    const ref: { current: { intensity: number } | null } = { current: null };
    const preset = "day" as "day" | "night";
    const setPreset: Dispatch<SetStateAction<"day" | "night">> = () => {};

    useInspectorControls("Box", {
      speed: {
        target: state,
        property: "speed",
        min: 0,
        max: 10,
        step: 0.1,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      active: {
        target: state,
        property: "active",
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<boolean>();
        },
      },
      label: {
        target: state,
        property: "label",
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<string>();
        },
      },
      uTime: {
        target: uniforms,
        property: "uTime",
        min: 0,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      uColor: {
        target: uniforms,
        property: "uColor",
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<Color>();
        },
      },
      directUniform: {
        target: singleUniform,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      directColor: {
        target: color,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<Color>();
        },
      },
      directVector: {
        target: vec3,
        min: -5,
        max: 5,
        labels: { x: "X", y: "Y", z: "Z" },
        collapsed: true,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<Vector3>();
        },
      },
      directVec2: {
        target: vec2,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<Vector2>();
        },
      },
      directEuler: {
        target: euler,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<Euler>();
        },
      },
      directRgb: {
        target: rgb,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<{ r: number; g: number; b: number }>();
        },
      },
      quaternionAxis: {
        target: quat,
        property: "w",
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      selectNumber: {
        value: 1,
        options: [1, 2, 3],
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      colorOverrideNum: {
        value: 0xff0000,
        color: true,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      colorOverrideStr: {
        value: "#ff0000",
        color: false,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<string>();
        },
      },
      refTarget: {
        target: ref,
        property: "intensity",
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      controlledNumber: {
        value: 42,
        min: 0,
        max: 100,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<number>();
        },
      },
      controlledBool: {
        value: false,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<boolean>();
        },
      },
      controlledUnion: {
        value: preset,
        options: ["day", "night"],
        onChange: setPreset,
      },
      controlledUnionCallback: {
        value: preset,
        options: ["day", "night"],
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<"day" | "night">();
        },
      },
      nested: folder(
        {
          reset: () => {},
          nestedSpeed: {
            target: state,
            property: "speed",
            onChange: (v) => {
              expectTypeOf(v).toEqualTypeOf<number>();
            },
          },
        },
        { collapsed: true },
      ),
    });
  });

  it("rejects invalid properties, unknown options, and mismatched control options", () => {
    const state = { speed: 1, active: true };
    const withFn = { speed: 1, fn: () => {} };
    const vec = new Vector3();
    const quat = new Quaternion();
    const preset = "day" as "day" | "night";

    useInspectorControls("Invalid", {
      badProperty: {
        target: state,
        // @ts-expect-error "missing" is not a key on state
        property: "missing",
      },
      // @ts-expect-error property is required for non-direct object targets
      missingProperty: {
        target: state,
      },
      typoOption: {
        value: 1,
        // @ts-expect-error unknown option key
        minn: 0,
      },
      minOnBoolean: {
        value: true,
        // @ts-expect-error min is not valid on boolean controls
        min: 0,
      },
      colorOnBoolean: {
        value: true,
        // @ts-expect-error color is not valid on boolean controls
        color: true,
      },
      bothTargetAndValue: {
        target: state,
        property: "speed",
        // @ts-expect-error cannot combine target and value
        value: 1,
      },
      badKeyKind: {
        target: withFn,
        // @ts-expect-error functions are not editable values
        property: "fn",
      },
      // @ts-expect-error control must provide target or value
      emptyControl: {},
      // @ts-expect-error Quaternion cannot be edited as a whole; property is required
      quaternionTarget: {
        target: quat,
      },
      mismatchedOptions: {
        value: 1,
        // @ts-expect-error string options are not valid for a number value
        options: ["a", "b"],
      },
      badUnionOption: {
        value: preset,
        // @ts-expect-error "dusk" is not assignable to "day" | "night"
        options: ["day", "dusk"],
      },
      labelsOnNumber: {
        value: 1,
        // @ts-expect-error labels only apply to vector values
        labels: { x: "X" },
      },
      optionsOnVector: {
        target: vec,
        // @ts-expect-error options only apply to string, number, or boolean values
        options: [1, 2],
      },
      minOnString: {
        value: "text",
        // @ts-expect-error min is not valid on string controls
        min: 0,
      },
    });
  });

  it("supports listen, per-node enabled, and ActionConfig while rejecting invalid options", () => {
    const state = { speed: 1, active: true };
    const vec = new Vector3();
    const singleUniform = { value: 1.5 };
    const preset = "day" as "day" | "night";

    useInspectorControls(
      "Live",
      {
        speed: {
          target: state,
          property: "speed",
          listen: true,
          enabled: true,
          onChange: (v) => {
            expectTypeOf(v).toEqualTypeOf<number>();
          },
        },
        throttled: {
          target: vec,
          listen: { fps: 15 },
          enabled: false,
          onChange: (v) => {
            expectTypeOf(v).toEqualTypeOf<Vector3>();
          },
        },
        optOut: {
          target: singleUniform,
          listen: false,
          onChange: (v) => {
            expectTypeOf(v).toEqualTypeOf<number>();
          },
        },
        controlledEnabled: {
          value: preset,
          options: ["day", "night"],
          enabled: true,
          onChange: (v) => {
            expectTypeOf(v).toEqualTypeOf<"day" | "night">();
          },
        },
        actionObj: {
          onClick: () => {},
          enabled: true,
          info: "Resets scene",
        },
        bareBtn: () => {},
        sub: folder(
          {
            inner: { target: state, property: "active" },
          },
          { collapsed: true, enabled: false, listen: { fps: 10 } },
        ),
      },
      { enabled: true, collapsed: false, listen: true, deps: [state] },
    );

    useInspectorControls("InvalidLive", {
      listenOnControlled: {
        value: 1,
        // @ts-expect-error listen is not valid on controlled controls
        listen: true,
      },
      bareNumberListen: {
        target: state,
        property: "speed",
        // @ts-expect-error bare numbers are not valid for listen; use { fps }
        listen: 15,
      },
      badFps: {
        target: state,
        property: "speed",
        // @ts-expect-error fps must be a number
        listen: { fps: "10" },
      },
      badActionOption: {
        onClick: () => {},
        // @ts-expect-error listen is not valid on action configs
        listen: true,
      },
      badActionMin: {
        onClick: () => {},
        // @ts-expect-error min is not valid on action configs
        min: 0,
      },
      badFolderDeps: folder(
        { inner: { target: state, property: "speed" } },
        // @ts-expect-error deps is only valid on hook options, not folder()
        { deps: [] },
      ),
      badControlEnabled: {
        target: state,
        property: "speed",
        // @ts-expect-error enabled must be a boolean
        enabled: "yes",
      },
      badActionEnabled: {
        onClick: () => {},
        // @ts-expect-error enabled must be a boolean
        enabled: "yes",
      },
      badFolderEnabled: folder(
        { inner: { target: state, property: "speed" } },
        // @ts-expect-error enabled must be a boolean
        { enabled: "yes" },
      ),
    });
  });
});

describe("global config and visibility types", () => {
  it("types configureInspector, toggleInspector, and isInspectorVisible", () => {
    configureInspector({ enabled: true, visible: false });
    configureInspector({ visible: true });

    expectTypeOf(toggleInspector()).toEqualTypeOf<boolean>();
    expectTypeOf(isInspectorVisible()).toEqualTypeOf<boolean>();

    configureInspector({
      // @ts-expect-error visible must be a boolean
      visible: "yes",
    });
  });
});
