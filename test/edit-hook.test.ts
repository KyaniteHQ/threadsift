import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

const ROOT = join(import.meta.dirname, "..");
const PAST_ARGUMENT_LIMIT = 200 * 1024;

const SettingsSchema = z.object({
  hooks: z.object({
    PostToolUse: z.array(z.object({ hooks: z.array(z.object({ command: z.string() })) })),
  }),
});

const commands = SettingsSchema.parse(
  JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8")),
).hooks.PostToolUse.flatMap(({ hooks }) => hooks.map(({ command }) => command));

const git = (cwd: string, ...args: ReadonlyArray<string>) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd });

function withTools(checkout: string): void {
  const bin = join(checkout, "node_modules/.bin");

  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "oxlint"),
    "#!/bin/sh\necho 'bad.ts:1:1: error eslint(no-debugger): planted'\nexit 1\n",
    { mode: 0o755 },
  );
  writeFileSync(join(bin, "oxfmt"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
}

describe.each(commands)("the edit hook %s", (command) => {
  let folder = "";

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "threadsift-edit-hook-"));

    const main = join(folder, "main");

    mkdirSync(main);
    git(main, "init", "--quiet");
    writeFileSync(join(main, "bad.ts"), "debugger;\n");
    git(main, "add", "bad.ts");
    git(main, "commit", "--quiet", "--message", "start");
    git(main, "worktree", "add", "--quiet", join(folder, "linked"));
    cpSync(join(ROOT, ".claude"), join(main, ".claude"), { recursive: true });
    withTools(main);
    withTools(join(folder, "linked"));
  });

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it.each([
    ["the main checkout", "main", ""],
    ["a linked worktree", "linked", ""],
    ["a large edit", "main", "x".repeat(PAST_ARGUMENT_LIMIT)],
  ])("reports a finding in %s", (_name, checkout, content) => {
    const { status, stderr } = spawnSync("bash", ["-c", command], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: join(folder, "main") },
      input: JSON.stringify({
        tool_input: { file_path: join(folder, checkout, "bad.ts"), content },
      }),
      encoding: "utf8",
      timeout: 20_000,
    });

    assert.equal(status, 2, stderr);
    assert.match(stderr, /planted/u);
  });
});
