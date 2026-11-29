import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  splitting: true,
  clean: true,
  sourcemap: true,
  external: ["react", "@react-three/fiber", "three", /^three\//],
});
