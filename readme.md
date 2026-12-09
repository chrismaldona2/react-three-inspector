# react-three-inspector

[![Version](https://img.shields.io/npm/v/react-three-inspector?style=flat&colorA=000000&colorB=000000)](https://www.npmjs.com/package/react-three-inspector)
[![License](https://img.shields.io/npm/l/react-three-inspector?style=flat&colorA=000000&colorB=000000)](./LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/chrismaldona2/react-three-inspector/ci.yml?style=flat&colorA=000000&colorB=000000&label=ci)](https://github.com/chrismaldona2/react-three-inspector/actions)

<a href="https://www.npmjs.com/package/react-three-inspector"><img src="https://raw.githubusercontent.com/chrismaldona2/react-three-inspector/main/assets/banner.jpg" alt="react-three-inspector" /></a>

Add sliders, checkboxes, color pickers, dropdowns, and buttons to your [React Three Fiber](https://r3f.docs.pmnd.rs/) scene to tweak values live.

Three.js includes a built-in debug panel called the `Inspector` for its `WebGPURenderer`. `react-three-inspector` lets any component inside `<Canvas>` register controls in that panel alongside Three.js's built-in stats and profiling tabs.

[Quick start](#quick-start) · [Controls](#controls) · [Advanced](#advanced) · [API reference](#api-reference)

## Installation

```bash
npm install react-three-inspector
```

> [!IMPORTANT]
> Requires:
>
> - `@react-three/fiber ^9.0.0` (or `10.x` alpha, experimental)
> - `three >=0.187.0`
> - Three.js's `WebGPURenderer` (supports both WebGPU and WebGL 2 backends)

## Quick start

Call `useInspectorControls` from any component inside `<Canvas>`. The first argument is the panel name, and the second defines the controls inside it:

```tsx
import { useRef } from "react";
import type { Mesh } from "three/webgpu";
import { useInspectorControls } from "react-three-inspector";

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
    "Visible": { target: mesh, property: "visible" },
    "Reset Position": () => mesh.current?.position.set(0, 0, 0),
  });

  return (
    <mesh ref={mesh}>
      <boxGeometry />
      <meshStandardMaterial />
    </mesh>
  );
}
```

The library initializes a single Three.js `Inspector` for your R3F renderer automatically — no provider or manual setup needed — and adds a **Box** panel with:

- **Position:** x, y, and z sliders from `-5` to `5`.
- **Visible:** a checkbox.
- **Reset Position:** a button.

Controls are registered when the component mounts, removed when it unmounts, and mutate the Three.js object directly without triggering React re-renders.

---

## Controls

The second argument of `useInspectorControls` is the **schema**: an object that describes your panel. Each key becomes a label, and its value says what kind of control to create:

```tsx
useInspectorControls("Box", {
  // Edit a property of an object
  "Position": { target: mesh, property: "position" },

  // Edit a value that lives in React state
  "Color": { value: color, onChange: setColor },

  // Run a function
  "Reset": () => mesh.current?.position.set(0, 0, 0),

  // Group other controls
  "Advanced": folder({
    "Scale": { target: mesh, property: "scale" },
  }),
});
```

A button is just a function. Use `{ onClick, info, enabled }` instead if it needs a tooltip or conditional visibility.

### Object properties

Most controls edit a property of an object you already have. Set `target` to the object and `property` to the name of the field:

```tsx
useInspectorControls("Material", {
  "Roughness": { target: material, property: "roughness", min: 0, max: 1 },
  "Color": { target: material, property: "color" },
});
```

`target` can be any object, or a ref to one. When using a ref, pass the ref itself (`target: mesh`), not `mesh.current` — the hook reads the ref when the control is created, after the component has mounted. If you use TypeScript, `property` is checked against the target, so a typo is a compile error.

When the target is already the value you want to edit (a TSL `uniform()`, a vector, a color), there is no property to name, so leave `property` out:

```tsx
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
```

### React state

Use `value` and `onChange` when a control needs to drive React rendering. External state updates sync back into the panel automatically:

```tsx
const [shape, setShape] = useState<"box" | "sphere">("box");

useInspectorControls("Scene", {
  "Shape": {
    value: shape,
    options: ["box", "sphere"],
    onChange: setShape,
  },
});

return (
  <mesh>
    {shape === "box" ? <boxGeometry /> : <sphereGeometry />}
    <meshStandardMaterial />
  </mesh>
);
```

### Folders

Group related controls with `folder()`; pass `{ collapsed: true }` to start it closed:

```tsx
import { folder, useInspectorControls } from "react-three-inspector";

useInspectorControls("Box", {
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
```

---

## Advanced

### External changes

Object property controls are one-way by default: changing a value in the panel updates the target, but changes made elsewhere (from `useFrame`, physics, or application logic) aren't reflected in the panel. Add `listen` to sync external changes back into the panel:

```tsx
useFrame((_, delta) => {
  if (mesh.current) mesh.current.rotation.y += delta;
});

useInspectorControls("Box", {
  "Rotation": {
    target: mesh,
    property: "rotation",
    listen: { fps: 15 }, // or `true` to update every frame
  },
});
```

Set `listen` on a `folder()` or in the hook's third argument to apply it to every object property control inside, and opt out per control with `listen: false`. All listeners share a single `requestAnimationFrame` loop and pause while you edit a control, while a control is hidden, or while the panel is hidden.

### Conditional controls

Pass `enabled` on any control, folder, or button to show or hide it reactively without rebuilding the controls or passing `deps`. Hidden items keep their position in the panel:

```tsx
const [mode, setMode] = useState<"basic" | "advanced">("basic");

useInspectorControls("Box", {
  "Mode": {
    value: mode,
    options: ["basic", "advanced"],
    onChange: setMode,
  },
  "Advanced Settings": folder(
    { "Scale": { target: mesh, property: "scale", min: 0.1, max: 3 } },
    { enabled: mode === "advanced" },
  ),
  "Reset": {
    onClick: () => mesh.current?.scale.setScalar(1),
    enabled: mode === "advanced",
    info: "Reset scale to 1",
  },
});
```

To mount or unmount an entire hook call, or rebuild controls when targets or mount-time options change, use `enabled` and `deps` in the third argument:

```tsx
// Mount or unmount the entire group
useInspectorControls("Scene", {/* ... */}, { enabled: debug });

// Rebuild when the selected target changes
const active = selected === "box" ? box : sphere;
useInspectorControls(
  "Selected",
  { "Position": { target: active, property: "position", min: -5, max: 5 } },
  { deps: [selected] },
);
```

### Global configuration

`configureInspector` controls two independent global settings:

- `enabled` turns the library on or off (for example, disabling it in production).
- `visible` shows or hides the panel UI at runtime without unmounting controls.

```tsx
import {
  configureInspector,
  isInspectorVisible,
  toggleInspector,
} from "react-three-inspector";

// Call before rendering <Canvas>
configureInspector({ enabled: import.meta.env.DEV });

// Start hidden, then toggle with "h"
configureInspector({ visible: false });
window.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "h" || event.repeat) return;
    if (event.target instanceof HTMLInputElement) return;
    toggleInspector();
  },
  { capture: true }, // Inspector stops key events from bubbling
);

isInspectorVisible(); // current `visible` preference
```

|                | `enabled: false`         | `visible: false`                        |
| -------------- | ------------------------ | --------------------------------------- |
| Panel UI       | Not created              | Hidden                                  |
| Controls       | Not registered           | Kept registered (instant toggle)        |
| Inspector code | Not dynamically imported | Loaded; Three.js profiling stays active |

When the library is disabled, the panel stays hidden regardless of `visible`, and your `visible` setting is kept for when you re-enable it. Setting `enabled` to `false` at runtime unmounts all controls and hides the panel, though modules that were already loaded stay loaded. The lightweight hooks and helpers from this package remain in your bundle either way.

### Built-in inspector without controls

If you only want Three.js's built-in stats and profiling tabs without registering custom controls, call `useInspector()` inside `<Canvas>`:

```tsx
import { useInspector } from "react-three-inspector";

function Scene() {
  useInspector();

  return <group>{/* ... */}</group>;
}
```

---

## API reference

### `configureInspector(config)`

| Option    | Type      | Default | Description                                                                                               |
| --------- | --------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `enabled` | `boolean` | `true`  | Enables or disables the library globally. Disabling at runtime unmounts all controls and hides the panel. |
| `visible` | `boolean` | `true`  | Shows or hides the panel UI without unmounting controls or triggering React re-renders.                   |

### Helpers

- `toggleInspector(): boolean` — Flips `visible` and returns the new value. Safe to call before `<Canvas>` mounts or while disabled.
- `isInspectorVisible(): boolean` — Returns the current `visible` setting. It isn't affected by `enabled`.
- `useInspector(): void` — Attaches the Three.js `Inspector` without registering controls. Must be used inside `<Canvas>`.

### `useInspectorControls(name, schema, options?)`

| Option      | Type                          | Default     | Description                                                         |
| ----------- | ----------------------------- | ----------- | ------------------------------------------------------------------- |
| `enabled`   | `boolean`                     | `true`      | Mounts or unmounts all controls in this hook call.                  |
| `collapsed` | `boolean`                     | `false`     | Starts the panel collapsed.                                         |
| `listen`    | `boolean \| { fps?: number }` | `false`     | Default `listen` setting for object property controls in this call. |
| `deps`      | `readonly unknown[]`          | `undefined` | Rebuilds controls when any dependency changes.                      |

### `folder(controls, options?)`

| Option      | Type                          | Default | Description                                                               |
| ----------- | ----------------------------- | ------- | ------------------------------------------------------------------------- |
| `collapsed` | `boolean`                     | `false` | Starts the folder collapsed.                                              |
| `enabled`   | `boolean`                     | `true`  | Shows or hides the folder reactively.                                     |
| `listen`    | `boolean \| { fps?: number }` | inherit | Default `listen` setting for object property controls inside this folder. |

### Control options

| Option               | Applies to                 | Description                                                                                            |
| -------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `min`, `max`, `step` | numbers, vectors           | Numeric bounds. Setting both `min` and `max` renders a slider; otherwise a number input.               |
| `options`            | strings, numbers, booleans | Array (`["a", "b"]`) or `{ label: value }` map rendered as a dropdown.                                 |
| `labels`             | vectors                    | Custom axis labels (`{ x?, y?, z?, w? }`).                                                             |
| `collapsed`          | vectors                    | Starts the vector's inputs collapsed.                                                                  |
| `color`              | numbers, strings           | `true` forces a color picker on hex numbers (`0xff0000`); `false` disables `#rrggbb` auto-detection.   |
| `listen`             | object properties          | Syncs external changes back to the panel (`true` = every frame, `{ fps }` = throttled, `false` = off). |
| `enabled`            | any control                | Shows or hides the control reactively.                                                                 |
| `info`               | any control                | Tooltip text.                                                                                          |
| `debounce`           | any control                | Delay in milliseconds before calling `onChange`.                                                       |
| `onChange`           | any control                | Called when the user edits the control.                                                                |

### Button options

Pass a bare `() => void` callback, or an object when you need `enabled` or `info`:

| Option    | Type         | Default | Description                           |
| --------- | ------------ | ------- | ------------------------------------- |
| `onClick` | `() => void` | —       | Called when the button is clicked.    |
| `enabled` | `boolean`    | `true`  | Shows or hides the button reactively. |
| `info`    | `string`     | —       | Tooltip text.                         |

### Input types

Input types are inferred from the value being edited:

| Value                                                      | Input                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------- |
| Number                                                     | Number input, or slider when both `min` and `max` are set |
| Boolean                                                    | Checkbox                                                  |
| String                                                     | Text input                                                |
| Vector (`position`, `scale`, `rotation`...)                | One input per axis                                        |
| `Color`, `"#rrggbb"` string, or hex number (`color: true`) | Color picker                                              |
| String, number, or boolean with `options`                  | Dropdown                                                  |

Quaternions aren't supported because they can't be edited as independent axes — use an `Euler` angles instead.

---

## Behavior and lifecycle

- **Mount-time vs. reactive options:** Control structure, initial target values, `min`, `max`, `step`, `options`, `labels`, `info`, `collapsed`, and `listen` are read when controls are created, so pass `deps` to rebuild when they change. Controlled `value` updates, `enabled`, `onChange`, `debounce`, and button callbacks stay up to date automatically.
- **Shared panels and folders:** Calling `useInspectorControls` with the same panel name (or `folder()` with the same name) across multiple components merges their controls. A shared folder remains visible while at least one hook has it enabled.

## License

[MIT](./LICENSE)
