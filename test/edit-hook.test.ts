import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

const ROOT = join(import.meta.dirname, "..");
const PAST_ARGUMENT_LIMIT = 200 * 1024;
const CLEAN = "export const found = 1;\n";
const FAULTY = 'export const found = eval("1");\n';

const SettingsSchema = z.object({
  hooks: z.object({
    PostToolUse: z.array(
      z.object({
        matcher: z.string().default(".*"),
        hooks: z.array(z.object({ command: z.string() })),
      }),
    ),
  }),
});

const entries = SettingsSchema.parse(
  JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8")),
).hooks.PostToolUse;

const commandsAfter = (tool: string): ReadonlyArray<string> =>
  entries
    .filter(({ matcher }) => new RegExp(`^(?:${matcher})$`, "u").test(tool))
    .flatMap(({ hooks }) => hooks.map(({ command }) => command));

const git = (cwd: string, ...args: ReadonlyArray<string>) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd });

describe("the edit hook", () => {
  let folder = "";

  const answerTo = (
    tool: string,
    checkout: string,
    file: string,
    content = "",
    project = "main",
  ) => {
    const results = commandsAfter(tool).map((command) =>
      spawnSync("bash", ["-c", command], {
        env: { ...process.env, CLAUDE_PROJECT_DIR: join(folder, project) },
        input: JSON.stringify({
          tool_name: tool,
          tool_input: { file_path: join(folder, checkout, file), content },
        }),
        encoding: "utf8",
        timeout: 20_000,
      }),
    );

    return {
      statuses: results.map(({ status }) => status),
      said: results.map(({ stderr }) => stderr).join("\n"),
    };
  };

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "threadsift-edit-hook-"));

    for (const [name, linkedName, withModules] of [
      ["main", "linked", ["main", "linked"]],
      ["bare", "bare-linked", ["bare-linked"]],
    ] as const) {
      const main = join(folder, name);
      const linked = join(folder, linkedName);

      mkdirSync(main);
      git(main, "init", "--quiet");
      writeFileSync(join(main, ".oxlintrc.json"), '{ "rules": { "no-eval": "error" } }\n');
      writeFileSync(join(main, "one.ts"), FAULTY);
      writeFileSync(join(main, "two.ts"), CLEAN);
      git(main, "add", ".oxlintrc.json", "one.ts", "two.ts");
      git(main, "commit", "--quiet", "--message", "start");
      git(main, "worktree", "add", "--quiet", linked);
      writeFileSync(join(linked, "one.ts"), CLEAN);
      writeFileSync(join(linked, "two.ts"), FAULTY);
      cpSync(join(ROOT, ".claude"), join(main, ".claude"), { recursive: true });
      for (const checkout of withModules) {
        symlinkSync(join(ROOT, "node_modules"), join(folder, checkout, "node_modules"));
      }
    }
  });

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it.each([
    ["Edit", "main", "one.ts", "", "main"],
    ["Write", "main", "one.ts", "x".repeat(PAST_ARGUMENT_LIMIT), "main"],
    ["Write", "linked", "two.ts", "", "main"],
    ["Edit", "bare-linked", "two.ts", "", "bare"],
  ])("reports what %s left in the %s checkout, in %s", (tool, checkout, file, content, project) => {
    const { statuses, said } = answerTo(tool, checkout, file, content, project);

    assert.ok(statuses.includes(2), `${String(statuses)} ${said}`);
    assert.match(said, new RegExp(`${file}.*no-eval`, "u"));
  });

  it.each([
    ["Edit", "main", "two.ts"],
    ["Write", "linked", "one.ts"],
  ])("lets a clean %s in the %s checkout pass", (tool, checkout, file) => {
    const { statuses, said } = answerTo(tool, checkout, file);

    assert.ok(statuses.length > 0 && statuses.every((status) => status === 0), said);
  });
});
