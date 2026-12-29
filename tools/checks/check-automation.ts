import { earlyMigrations, privateFilesInImage, pullRequestSecrets } from "./automation.ts";
import type { Texts } from "./automation.ts";
import { textAt, textsAt } from "./repository.ts";

function found(pattern: string): Texts {
  const texts = textsAt(pattern);

  if (texts.size === 0) throw new Error(`${pattern} names no file, so nothing checks one`);

  return texts;
}

const workflows = found(".github/workflows/*.yml");
const problems = [
  ...pullRequestSecrets(workflows),
  ...earlyMigrations(
    new Map([...workflows, ...found("tools/**/*.sh"), ...found("{package.json,devenv.nix}")]),
  ),
  ...privateFilesInImage(
    textAt("Containerfile"),
    found("{.gitignore,extension/.gitignore}"),
    textAt(".dockerignore"),
  ),
];

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
