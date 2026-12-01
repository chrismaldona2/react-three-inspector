import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { configureInspector } from "../src/config";
import { resetWarnings } from "../src/utils/log";

afterEach(() => {
  cleanup();
  configureInspector({ enabled: true });
  resetWarnings();
});
