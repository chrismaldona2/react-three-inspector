# react-three-inspector

[![Version](https://img.shields.io/npm/v/react-three-inspector?style=flat&colorA=000000&colorB=000000)](https://www.npmjs.com/package/react-three-inspector)
[![License](https://img.shields.io/npm/l/react-three-inspector?style=flat&colorA=000000&colorB=000000)](./LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/chrismaldona2/react-three-inspector/ci.yml?style=flat&colorA=000000&colorB=000000&label=ci)](https://github.com/chrismaldona2/react-three-inspector/actions)

Declarative, type-safe debug controls for [React Three Fiber](https://r3f.docs.pmnd.rs/), powered by Three.js's built-in WebGPU `Inspector`.

```bash
npm install react-three-inspector
```

> [!IMPORTANT]
> Requires `react >=19.0.0`, `@react-three/fiber ^9.0.0` (or `10.x` alpha, experimental), `three >=0.187.0`, and a `WebGPURenderer`. Three.js's built-in `Inspector` only attaches to `WebGPURenderer` (which supports both WebGPU and WebGL 2 backends). All hooks must be called inside `<Canvas>`.

---

#### Does it trigger React re-renders?

No. Target-bound controls mutate Three.js objects, refs, and TSL uniforms directly without touching React state. Use controlled mode (`value` / `onChange`) only when a control needs to drive React rendering.

#### Is there overhead in production?

When disabled, the inspector and mounting modules are never dynamically imported or executed. Call `configureInspector({ enabled: import.meta.env.DEV })` at module scope before rendering `<Canvas>`.

#### Do I need to call `useInspector()`?

No. `useInspectorControls` attaches the inspector automatically on demand. `useInspector()` is only needed if you want the Inspector UI visible without registering any controls.

---

## Usage

### `useInspectorControls`

Schema keys are used directly as the **labels** shown in the inspector UI. Property names, control options, and `onChange` types are inferred automatically from your targets.

```tsx
import { useRef } from "react";
import type { Mesh } from "three/webgpu";
import { folder, useInspectorControls } from "react-three-inspector";

function Box() {
  const mesh = useRef<Mesh>(null);

  useInspectorControls("Box", {
    Position: {
      target: mesh,
      property: "position",
      min: -5,
      max: 5,
      step: 0.1,
    },
    "Reset Position": () => mesh.current?.position.set(0, 0, 0),
    Visible: { target: mesh, property: "visible" },
    Transform: folder(
      {
        Scale: {
          target: mesh,
          property: "scale",
          min: 0.1,
          max: 3,
          labels: { x: "X", y: "Y", z: "Z" },
        },
      },
      { collapsed: true },
    ),
  });

  return (
    <mesh ref={mesh}>
      <boxGeometry />
      <meshStandardMaterial />
    </mesh>
  );
}
```

### Binding TSL uniforms

Any `{ value }` wrapper (such as a Three Shading Language `uniform()`) is unwrapped automatically, so `property` can be omitted:

```tsx
import { useMemo } from "react";
import { Color } from "three/webgpu";
import { uniform } from "three/tsl";
import { useInspectorControls } from "react-three-inspector";

function ShaderPlane() {
  const uniforms = useMemo(
    () => ({
      tint: uniform(new Color("#ff6600")),
      intensity: uniform(1.5),
    }),
    [],
  );

  useInspectorControls("Shader", {
    Tint: { target: uniforms.tint },
    Intensity: { target: uniforms.intensity, min: 0, max: 5, step: 0.05 },
  });

  return (
    <mesh>
      <planeGeometry />
      <meshBasicNodeMaterial
        colorNode={uniforms.tint.mul(uniforms.intensity)}
      />
    </mesh>
  );
}
```

### Controlled mode (React state)

When a control needs to drive React rendering, pass `value` and `onChange`. External React state updates sync back into the inspector automatically. Dropdown `options` accept either a `{ label: value }` map or an array:

```tsx
import { useState } from "react";
import { useInspectorControls } from "react-three-inspector";

function Scene() {
  const [preset, setPreset] = useState<"day" | "night">("day");
  const [shape, setShape] = useState<"box" | "sphere">("box");

  useInspectorControls("Scene", {
    Preset: {
      value: preset,
      options: { Day: "day", Night: "night" },
      onChange: setPreset,
    },
    Shape: {
      value: shape,
      options: ["box", "sphere"],
      onChange: setShape,
    },
  });

  return (
    <>
      <color
        attach="background"
        args={[preset === "day" ? "#87ceeb" : "#0b1026"]}
      />
      <mesh>
        {shape === "box" ? <boxGeometry /> : <sphereGeometry />}
        <meshStandardMaterial />
      </mesh>
    </>
  );
}
```

### Conditional mounting (`options.enabled`)

Pass `enabled` to mount the controls defined in the schema only when needed. While `enabled` is `false`, those controls are not created and their binding and syncing logic never runs, so your scene stays untouched with virtually no overhead:

```tsx
import { useRef } from "react";
import type { Group, Mesh } from "three/webgpu";
import { useInspectorControls } from "react-three-inspector";

function Scene({ debug }: { debug: boolean }) {
  const group = useRef<Group>(null);
  const box = useRef<Mesh>(null);

  useInspectorControls(
    "Scene",
    {
      "Group Position": {
        target: group,
        property: "position",
        min: -5,
        max: 5,
      },
      "Box Scale": { target: box, property: "scale", min: 0.1, max: 3 },
    },
    { enabled: debug },
  );

  return (
    <group ref={group}>
      <mesh ref={box} position={[-1.5, 0, 0]}>
        <boxGeometry />
        <meshStandardMaterial />
      </mesh>
      <mesh position={[1.5, 0, 0]}>
        <sphereGeometry />
        <meshStandardMaterial />
      </mesh>
    </group>
  );
}
```

### Rebuilding controls (`options.deps`)

Use `deps` when a hook's controls need to rebuild — for example, when switching which object they inspect, when a ref that was `null` on mount becomes available, or when dynamic schema keys or bounds change. Changing a dependency disposes the previous controls and mounts them again:

```tsx
import { useRef } from "react";
import type { Mesh } from "three/webgpu";
import { useInspectorControls } from "react-three-inspector";

function SelectedObjectControls({ selected }: { selected: "box" | "sphere" }) {
  const box = useRef<Mesh>(null);
  const sphere = useRef<Mesh>(null);
  const active = selected === "box" ? box : sphere;

  useInspectorControls(
    "Selected",
    {
      Position: { target: active, property: "position", min: -5, max: 5 },
      Scale: { target: active, property: "scale", min: 0.1, max: 3 },
    },
    { deps: [selected] },
  );

  return (
    <>
      <mesh ref={box} position={[-2, 0, 0]}>
        <boxGeometry />
        <meshStandardMaterial />
      </mesh>
      <mesh ref={sphere} position={[2, 0, 0]}>
        <sphereGeometry />
        <meshStandardMaterial />
      </mesh>
    </>
  );
}
```

### `useInspector` (optional)

Attach the Three.js Inspector UI without registering any controls:

```tsx
import { useInspector } from "react-three-inspector";

function Scene() {
  useInspector();
  return <mesh />;
}
```

### `configureInspector`

Globally enable or disable the inspector and all controls. Call it before rendering `<Canvas>`:

```tsx
import { configureInspector } from "react-three-inspector";

configureInspector({ enabled: import.meta.env.DEV });
```

---

## Options

### Hook options (`useInspectorControls(name, schema, options?)`)

Options apply only to the controls registered by that specific hook call:

| Option      | Type                 | Default     | Description                                                                  |
| ----------- | -------------------- | ----------- | ---------------------------------------------------------------------------- |
| `enabled`   | `boolean`            | `true`      | Mounts or unmounts the controls defined in this hook call.                   |
| `collapsed` | `boolean`            | `false`     | Starts this hook's panel collapsed (applied on first creation).              |
| `deps`      | `readonly unknown[]` | `undefined` | Rebuilds the controls defined in this hook call when any dependency changes. |

### Control options

| Option               | Applies to                    | Description                                                                                                                    |
| -------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `min`, `max`, `step` | `number`, vectors             | Numeric bounds. Setting both `min` and `max` renders a slider; otherwise renders a number input.                               |
| `options`            | `string`, `number`, `boolean` | Array or `{ label: value }` map rendered as a dropdown.                                                                        |
| `labels`             | vectors                       | Custom axis labels (`{ x?, y?, z?, w? }`).                                                                                     |
| `collapsed`          | vectors                       | Starts the vector's subfolder collapsed.                                                                                       |
| `color`              | `number`, `string`            | Forces or disables the color picker (useful for numeric hex like `0xff0000` or disabling auto-detection on `#rrggbb` strings). |
| `info`               | any control                   | Tooltip text shown on the control.                                                                                             |
| `debounce`           | any control                   | Delay in milliseconds before invoking `onChange`.                                                                              |
| `onChange`           | any control                   | Called when the user edits the control.                                                                                        |

## Good to know

- **Pass refs, not `ref.current`:** Always bind `{ target: meshRef }` so the hook reads the live reference.
- **Rebuilding controls:** Control structure, initial target values, and editor options (`min`, `max`, `step`, `options`, `labels`, `info`, `collapsed`) are read on mount — pass `options.deps` to rebuild when they change (or when swapping targets). Controlled `value` updates, `onChange`, and button callbacks always stay up to date automatically.
- **One-way target binding:** Target-bound controls mutate targets directly and do not observe external mutations (such as values animated in `useFrame`).
- **Shared panels:** Calling `useInspectorControls` with the same panel name (or `folder()` with the same folder name) across multiple components merges their controls into the same panel or folder. Each hook cleans up its own controls on unmount, and the panel or folder is removed once no hooks are using it.

## License

[MIT](./LICENSE)
