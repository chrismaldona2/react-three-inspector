# react-three-inspector

[![Version](https://img.shields.io/npm/v/react-three-inspector?style=flat&colorA=000000&colorB=000000)](https://www.npmjs.com/package/react-three-inspector)
[![License](https://img.shields.io/npm/l/react-three-inspector?style=flat&colorA=000000&colorB=000000)](./LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/chrismaldona2/react-three-inspector/ci.yml?style=flat&colorA=000000&colorB=000000&label=ci)](https://github.com/chrismaldona2/react-three-inspector/actions)

![react-three-inspector](https://raw.githubusercontent.com/chrismaldona2/react-three-inspector/main/assets/banner.jpg)

Declarative, type-safe debug controls for [React Three Fiber](https://r3f.docs.pmnd.rs/), powered by Three.js's built-in WebGPU `Inspector`.

```bash
npm install react-three-inspector
```

> [!IMPORTANT]
> Requires:
>
> - `@react-three/fiber ^9.0.0` (or `10.x` alpha, experimental)
> - `three >=0.187.0`
> - Three.js's `WebGPURenderer` (supports both WebGPU and WebGL 2 backends)

---

#### Does it trigger React re-renders?

No. Target-bound controls mutate Three.js objects, refs, and TSL uniforms directly without touching React state — even when `listen` is enabled. Use controlled mode (`value` / `onChange`) only when a control needs to drive React rendering.

#### Is there overhead in production?

When disabled, the inspector and mounting modules are never dynamically imported or executed. Call `configureInspector({ enabled: import.meta.env.DEV })` (or `process.env.NODE_ENV !== "production"`) at module scope before rendering `<Canvas>`.

#### Do I need to call `useInspector()`?

No. `useInspectorControls` attaches the inspector automatically on demand. Call `useInspector()` inside `<Canvas>` only if you want the built-in Inspector tabs without registering any controls.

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
    "Position": {
      target: mesh,
      property: "position",
      min: -5,
      max: 5,
      step: 0.1,
    },
    "Reset Position": () => mesh.current?.position.set(0, 0, 0),
    "Visible": {
      target: mesh,
      property: "visible",
    },
    "Transform": folder(
      {
        "Scale": {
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

Any `{ value }` wrapper (such as a TSL `uniform()`) is unwrapped automatically, so `property` can be omitted:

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
    "Tint": { target: uniforms.tint },
    "Intensity": { target: uniforms.intensity, min: 0, max: 5, step: 0.05 },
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

When a control needs to drive React rendering, pass `value` and `onChange`. External React state updates sync back into the inspector automatically:

```tsx
import { useState } from "react";
import { useInspectorControls } from "react-three-inspector";

function Scene() {
  const [preset, setPreset] = useState<"day" | "night">("day");
  const [shape, setShape] = useState<"box" | "sphere">("box");

  useInspectorControls("Scene", {
    "Preset": {
      value: preset,
      options: { Day: "day", Night: "night" },
      onChange: setPreset,
    },
    "Shape": {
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

### Live target sync (`listen`)

By default, target-bound controls are one-way (inspector → target). Pass `listen: true` or `listen: { fps: 15 }` to reflect external mutations (such as values animated in `useFrame`) back into the inspector without triggering React re-renders:

```tsx
useFrame((_, delta) => {
  if (mesh.current) mesh.current.rotation.y += delta;
});

useInspectorControls("Box", {
  "Rotation": {
    target: mesh,
    property: "rotation",
    listen: { fps: 15 },
  },
});
```

`listen` can also be set on `folder(..., { listen })` or hook options (`useInspectorControls(name, schema, { listen: true })`) to apply to all target-bound controls underneath, and overridden or disabled per node with `listen: false`. Polling pauses automatically while you are editing a control, while a node is hidden via `enabled: false`, or while the inspector is globally hidden.

### Showing and hiding individual nodes (`enabled`)

Pass `enabled` on any control, folder, or action object (`{ onClick, enabled, info }`) to show or hide it reactively **without unmounting or passing `deps`**. Hidden nodes keep their position in the panel and pause `listen` polling (controlled values continue syncing so they stay up to date when shown again):

```tsx
const [mode, setMode] = useState<"basic" | "advanced">("basic");

useInspectorControls("Box", {
  "Mode": {
    value: mode,
    options: ["basic", "advanced"],
    onChange: setMode,
  },
  "Advanced Settings": folder(
    {
      "Scale": { target: mesh, property: "scale", min: 0.1, max: 3 },
    },
    { enabled: mode === "advanced" },
  ),
  "Reset": {
    onClick: () => mesh.current?.scale.setScalar(1),
    enabled: mode === "advanced",
    info: "Reset scale to 1",
  },
});
```

### Conditional mounting & rebuilding (`options.enabled`, `options.deps`)

Pass `enabled` in the hook's third argument to mount or unmount an entire hook's controls, or `deps` to rebuild them when the inspected object, bounds, or schema structure changes:

```tsx
// Mount or unmount the entire group
useInspectorControls(
  "Scene",
  {
    "Position": { target: group, property: "position", min: -5, max: 5 },
    "Scale": { target: box, property: "scale", min: 0.1, max: 3 },
  },
  { enabled: debug },
);

// Rebuild controls when the selected target changes
const active = selected === "box" ? box : sphere;

useInspectorControls(
  "Selected",
  {
    "Position": { target: active, property: "position", min: -5, max: 5 },
    "Scale": { target: active, property: "scale", min: 0.1, max: 3 },
  },
  { deps: [selected] },
);
```

### Global config & visibility

Control whether the library is active, and independently show or hide the inspector UI at runtime without unmounting controls or triggering React re-renders:

```tsx
import {
  configureInspector,
  isInspectorVisible,
  toggleInspector,
} from "react-three-inspector";

// Disable completely in production (before rendering <Canvas>)
configureInspector({ enabled: import.meta.env.DEV });

// Start hidden, then toggle with a keyboard shortcut
configureInspector({ visible: false });

window.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "h" || event.repeat) return;
    if (event.target instanceof HTMLInputElement) return;
    toggleInspector();
  },
  { capture: true },
);

// Read the current visibility preference
isInspectorVisible();
```

Use `{ capture: true }` for `keydown` shortcuts — Three.js's `Inspector` stops keyboard events from bubbling out of its panel, so a bubble-phase listener stops firing once focus is inside it.

| Switch                                                  | Scope         | Effect                                                                       |
| ------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------- |
| `configureInspector({ enabled })`                       | Whole library | Nothing loads when `false`; unmounts all controls and hides the attached UI. |
| `configureInspector({ visible })` / `toggleInspector()` | Whole UI      | Hides or shows the UI without unmounting controls; pauses `listen` polling.  |
| `useInspectorControls(..., { enabled })`                | Single hook   | Mounts or unmounts that hook's controls.                                     |
| `enabled` on a control, folder, or action               | Single node   | Hides or shows reactively without remounting.                                |

`enabled` takes precedence over `visible` while preserving your `visible` preference if re-enabled later. Hiding via `visible: false` pauses `listen` polling, while Three.js's built-in profiling stays active — use `enabled: false` for zero overhead.

---

## Options

### Global config & helpers

#### `configureInspector(config)`

| Option    | Type      | Default | Description                                                                                                                                                                      |
| --------- | --------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled` | `boolean` | `true`  | Enables or disables the inspector and all controls globally. Disabling at runtime unmounts all controls and hides any attached inspector UI. Takes precedence over `visible`.    |
| `visible` | `boolean` | `true`  | Shows or hides the inspector UI without unmounting controls or triggering React re-renders. Pauses `listen` polling while hidden; applies to inspectors managed by this library. |

#### Helpers

- `toggleInspector(): boolean` — Flips the global `visible` state and returns the new value. Safe to call before `<Canvas>` mounts or while disabled.
- `isInspectorVisible(): boolean` — Returns the stored global `visible` preference (independent of `enabled`).

### Hook options (`useInspectorControls(name, schema, options?)`)

Options apply only to the controls registered by that specific hook call:

| Option      | Type                          | Default     | Description                                                                               |
| ----------- | ----------------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| `enabled`   | `boolean`                     | `true`      | Mounts or unmounts the controls defined in this hook call.                                |
| `collapsed` | `boolean`                     | `false`     | Starts this hook's panel collapsed (applied on first creation).                           |
| `listen`    | `boolean \| { fps?: number }` | `false`     | Default `listen` setting inherited by target-bound controls in this hook (read at mount). |
| `deps`      | `readonly unknown[]`          | `undefined` | Rebuilds the controls defined in this hook call when any dependency changes.              |

### Folder options (`folder(children, options?)`)

| Option      | Type                          | Default | Description                                                                                     |
| ----------- | ----------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| `collapsed` | `boolean`                     | `false` | Starts the folder collapsed (applied on first creation).                                        |
| `enabled`   | `boolean`                     | `true`  | Shows or hides the folder without unmounting it, and pauses `listen` while hidden. Reactive.    |
| `listen`    | `boolean \| { fps?: number }` | inherit | Default `listen` setting inherited by target-bound controls inside this folder (read at mount). |

### Control options

| Option               | Applies to                    | Description                                                                                                                     |
| -------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `min`, `max`, `step` | `number`, vectors             | Numeric bounds. Setting both `min` and `max` renders a slider; otherwise renders a number input.                                |
| `options`            | `string`, `number`, `boolean` | Array (`[value, value]`) or `{ label: value }` map rendered as a dropdown.                                                      |
| `labels`             | vectors                       | Custom axis labels (`{ x?, y?, z?, w? }`).                                                                                      |
| `collapsed`          | vectors                       | Starts the vector's subfolder collapsed.                                                                                        |
| `color`              | `number`, `string`            | `true` forces a color picker on numeric hex (e.g. `0xff0000`); `false` disables automatic color detection on `#rrggbb` strings. |
| `listen`             | target-bound controls         | Syncs external target mutations back to the inspector (`true` for every frame, `{ fps }` to throttle, `false` to opt out).      |
| `enabled`            | any control                   | Shows or hides the control without unmounting it, and pauses `listen` while hidden. Reactive without `deps`.                    |
| `info`               | any control                   | Tooltip text shown on the control.                                                                                              |
| `debounce`           | any control                   | Delay in milliseconds before invoking `onChange`.                                                                               |
| `onChange`           | any control                   | Called when the user edits the control.                                                                                         |

### Action options

Pass a bare `() => void` callback, or an object when you need reactive visibility or a tooltip:

| Option    | Type         | Default | Description                                                |
| --------- | ------------ | ------- | ---------------------------------------------------------- |
| `onClick` | `() => void` | —       | Callback invoked when the button is clicked.               |
| `enabled` | `boolean`    | `true`  | Shows or hides the button without unmounting it. Reactive. |
| `info`    | `string`     | —       | Tooltip text shown on the button.                          |

---

## Good to know

- **Pass refs, not `ref.current`:** Always bind `{ target: meshRef }` so the hook reads the live reference.
- **Mount-time vs. reactive options:** Control structure, initial target values, `listen`, and editor options (`min`, `max`, `step`, `options`, `labels`, `info`, `collapsed`) are read on mount — pass `options.deps` to rebuild when they change. Controlled `value` updates, per-node `enabled`, `onChange`, `debounce`, and button callbacks stay up to date automatically without remounting.
- **Single animation-frame loop:** All `listen` controls share one `requestAnimationFrame` loop and pause updates while you are interacting with an input.
- **Shared panels and folders:** Calling `useInspectorControls` with the same panel name (or `folder()` with the same folder name) across multiple components merges their controls into the same panel or folder. A shared folder remains visible as long as at least one hook has it enabled, and is removed once no hooks are using it.

## License

[MIT](./LICENSE)
