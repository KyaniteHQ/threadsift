import { textAt, textsAt } from "./repository.ts";

const MOST_LINES = 10_000;

const texts = [...textsAt("tools/checks/**/*.{ts,json}").values(), textAt("oxlint.config.ts")];
const lines = texts.reduce((sum, text) => sum + text.split("\n").length - 1, 0);

console.log(`The home-made checks have ${String(lines)} of ${String(MOST_LINES)} lines`);

if (lines > MOST_LINES) {
  console.error(
    "tools/checks and oxlint.config.ts are over their limit. Remove or simplify a check, or ask the owner. Never raise the number yourself.",
  );
  process.exitCode = 1;
}
