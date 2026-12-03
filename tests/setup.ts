import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { configureInspector } from "../src/config";
import { resetWarnings } from "../src/utils/log";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  configureInspector({ enabled: true });
  resetWarnings();
});
