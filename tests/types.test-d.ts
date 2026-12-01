import { Color, Vector3 } from "three";
import { describe, expectTypeOf, it } from "vitest";
import { folder, useInspectorControls } from "../src/index";

describe("useInspectorControls type inference", () => {
  it("infers onChange types for targets, uniforms, direct values, refs, and controlled values", () => {
    const state = { speed: 1, active: true, label: "box" };
    const uniforms = { uTime: { value: 0 }, uColor: { value: new Color() } };
    const singleUniform = { value: 1.5 };
    const color = new Color();
    const vec = new Vector3();
    const ref: { current: { intensity: number } | null } = { current: null };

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
        target: vec,
        min: -5,
        max: 5,
        labels: { x: "X", y: "Y", z: "Z" },
        collapsed: true,
        onChange: (v) => {
          expectTypeOf(v).toEqualTypeOf<Vector3>();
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
      // @ts-expect-error control must provide target or value
      emptyControl: {},
    });
  });
});
