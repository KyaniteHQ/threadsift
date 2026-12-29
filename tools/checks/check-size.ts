import { repositoryFiles, textAt } from "../repository.ts";

const MOST_LINES = 10_000;

const counted = repositoryFiles().filter(
  (path) => path === "oxlint.config.ts" || path.startsWith("tools/checks/"),
);
const lines = counted
  .map((path) => textAt(path).replace(/\n$/u, ""))
  .reduce((sum, text) => sum + (text === "" ? 0 : text.split("\n").length), 0);

console.log(`The home-made checks have ${String(lines)} of ${String(MOST_LINES)} lines`);

if (lines > MOST_LINES) {
  console.error(
    "tools/checks and oxlint.config.ts are over their limit. Remove or simplify a check, or ask the owner. Never raise the number yourself.",
  );
  process.exitCode = 1;
}
