import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { argv } from "node:process";

/**
 * Converts GitHub alert blocks to standard markdown for npm, which does not
 * render alert callouts. Run on `prepack` so the GitHub repo keeps alerts.
 */

const README = "readme.md";
const BACKUP = ".readme.md.bak";

const ALERTS = {
  NOTE: "ℹ️ **Note**",
  TIP: "💡 **Tip**",
  IMPORTANT: "❗ **Important**",
  WARNING: "⚠️ **Warning**",
  CAUTION: "🛑 **Caution**",
};

const mode = argv[2];

if (mode === "transform") {
  const original = readFileSync(README, "utf8");
  writeFileSync(BACKUP, original);

  const transformed = original.replace(
    /^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/gim,
    (_, kind) => `> ${ALERTS[kind.toUpperCase()]}`,
  );
  writeFileSync(README, transformed);
} else if (mode === "restore") {
  try {
    writeFileSync(README, readFileSync(BACKUP, "utf8"));
    unlinkSync(BACKUP);
  } catch {
    // Nothing to restore
  }
}
