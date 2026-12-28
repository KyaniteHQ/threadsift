import { globSync, readFileSync } from "node:fs";

import { cssProblems } from "./css-rules.ts";

const PARTS = ["design/system", "web", "extension"];
const BUILT = new Set(["node_modules", ".output", ".wxt", "dist"]);

const root = new URL("../", import.meta.url);

const sourcesOf = (pattern: string) =>
  PARTS.map((part) => `${part}/${pattern}`).flatMap((wanted) =>
    globSync(wanted, { cwd: root, exclude: (path) => BUILT.has(path.split("/").at(-1) ?? "") })
      .toSorted()
      .map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") })),
  );

const sheets = sourcesOf("**/*.css");
const code = sourcesOf("**/*.{ts,tsx}");
const problems = [
  ...cssProblems(sheets, code),
  ...PARTS.flatMap((part) =>
    sheets.some(({ path }) => path.startsWith(`${part}/`))
      ? []
      : [`${part} holds no stylesheet, so this check looks in the wrong place`],
  ),
];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `CSS: the clipping, scrolling, fading, forced colours and overrides of ${String(sheets.length)} stylesheets hold\n`,
);
