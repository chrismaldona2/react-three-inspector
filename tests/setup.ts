import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { configureInspector } from "../src/config";
import { resetFrameLoop } from "../src/utils/frame-loop";
import { resetWarnings } from "../src/utils/log";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  resetFrameLoop();
  vi.useRealTimers();
  configureInspector({ enabled: true });
  resetWarnings();
});
