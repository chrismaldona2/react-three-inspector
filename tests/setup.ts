import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { configureInspector } from "../src/config";
import { resetFrameLoop } from "../src/utils/frame-loop";
import { resetWarnings } from "../src/utils/log";
import { resetInspectorVisibility } from "../src/adapter/visibility";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  resetFrameLoop();
  vi.useRealTimers();
  resetInspectorVisibility();
  configureInspector({ enabled: true, visible: true });
  resetWarnings();
});
